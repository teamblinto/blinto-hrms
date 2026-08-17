import { ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '@repo/types';

import type { Environment } from '../../config/environment';
import { Role, UserStatus } from '../../generated/prisma/enums';
import type { User } from '../../generated/prisma/client';
import { toAuthenticatedUser } from '../users/user.mapper';
import { UsersService } from '../users/users.service';
import { AuthErrorCode } from './auth.constants';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import { PasswordService } from './password.service';
import type { IssuedTokens, SessionContext } from './token.service';
import { TokenService } from './token.service';

export interface AuthResult {
  user: AuthenticatedUser;
  tokens: IssuedTokens;
}

/**
 * Orchestrates the credential flows. Deliberately thin: password mechanics belong to
 * `PasswordService`, session mechanics to `TokenService`, and persistence to
 * `UsersService`. What lives here is policy -- what counts as a valid sign-in and what
 * happens when one fails.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly maxFailedAttempts: number;
  private readonly lockoutMinutes: number;

  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    config: ConfigService<Environment, true>,
  ) {
    this.maxFailedAttempts = config.get('AUTH_MAX_FAILED_ATTEMPTS', { infer: true });
    this.lockoutMinutes = config.get('AUTH_LOCKOUT_MINUTES', { infer: true });
  }

  /** Public registration. The role is fixed at EMPLOYEE and is not caller-controllable. */
  async register(dto: RegisterDto, context: SessionContext): Promise<AuthResult> {
    const passwordHash = await this.passwords.hash(dto.password);
    const user = await this.users.create({
      email: dto.email,
      passwordHash,
      firstName: dto.firstName,
      lastName: dto.lastName,
      role: Role.EMPLOYEE,
    });

    this.logger.log(`Registered user ${user.id}`);

    return {
      user: toAuthenticatedUser(user),
      tokens: await this.tokens.issueForUser(user, context),
    };
  }

  async login(dto: LoginDto, context: SessionContext): Promise<AuthResult> {
    const user = await this.users.findByEmail(dto.email);

    if (!user) {
      // Spend comparable time so response latency does not reveal whether the
      // address is registered.
      await this.passwords.verifyDecoy(dto.password);
      throw this.invalidCredentials();
    }

    const passwordValid = await this.passwords.verify(user.passwordHash, dto.password);

    if (!passwordValid) {
      await this.registerFailedAttempt(user);
      throw this.invalidCredentials();
    }

    // Only reached with the correct password, so reporting the specific reason below
    // cannot help an attacker enumerate accounts or probe lockout state.
    this.assertNotLocked(user);
    this.assertActive(user);

    const rehashed = this.passwords.needsRehash(user.passwordHash)
      ? await this.passwords.hash(dto.password)
      : undefined;
    const updated = await this.users.recordSuccessfulLogin(user.id, rehashed);

    return {
      user: toAuthenticatedUser(updated),
      tokens: await this.tokens.issueForUser(updated, context),
    };
  }

  async refresh(rawRefreshToken: string | undefined, context: SessionContext): Promise<AuthResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_REFRESH_TOKEN,
        message: 'No refresh token was provided.',
      });
    }

    const { tokens, user } = await this.tokens.rotate(rawRefreshToken, context);

    return { user: toAuthenticatedUser(user), tokens };
  }

  /** Idempotent: an absent or unrecognised token simply revokes nothing. */
  logout(rawRefreshToken: string | undefined): Promise<number> {
    return this.tokens.revokeByRefreshToken(rawRefreshToken);
  }

  logoutAll(userId: string): Promise<number> {
    return this.tokens.revokeAllForUser(userId);
  }

  private async registerFailedAttempt(user: User): Promise<void> {
    if (this.isLocked(user)) {
      // Already locked; counting further attempts would only extend the lock.
      return;
    }

    const updated = await this.users.recordFailedLogin(
      user.id,
      this.maxFailedAttempts,
      this.lockoutMinutes,
    );

    if (updated.lockedUntil) {
      this.logger.warn(`Account ${user.id} locked until ${updated.lockedUntil.toISOString()}`);
    }
  }

  private isLocked(user: User): boolean {
    return user.lockedUntil !== null && user.lockedUntil.getTime() > Date.now();
  }

  private assertNotLocked(user: User): void {
    if (this.isLocked(user)) {
      throw new UnauthorizedException({
        code: AuthErrorCode.ACCOUNT_LOCKED,
        message: 'Too many failed sign-in attempts. Please try again later.',
        lockedUntil: user.lockedUntil?.toISOString(),
      });
    }
  }

  private assertActive(user: User): void {
    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        code: AuthErrorCode.ACCOUNT_SUSPENDED,
        message: 'This account has been suspended.',
      });
    }
  }

  private invalidCredentials(): UnauthorizedException {
    return new UnauthorizedException({
      code: AuthErrorCode.INVALID_CREDENTIALS,
      message: 'Invalid email or password.',
    });
  }
}
