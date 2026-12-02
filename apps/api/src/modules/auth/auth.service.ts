import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { SessionResponse, SessionUser } from '@repo/types';
import { Repository } from 'typeorm';

import type { UserPrincipal } from '../../common/types/request-user';
import type { Environment } from '../../config/environment';
import { AuditLogEntity, UserEntity } from '../../database/entities';
import { AuditService } from '../audit/audit.service';
import { DirectoryService, personRef } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { AuthErrorCode } from './auth.constants';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { LoginDto } from './dto/login.dto';
import { GoogleAuthService } from './google-auth.service';
import { PasswordService } from './password.service';
import type { IssuedTokens, SessionContext } from './token.service';
import { TokenService } from './token.service';

export interface AuthResult {
  session: SessionResponse;
  tokens: IssuedTokens;
}

/** Credential flows and the session payload (SPEC §5.3). */
@Injectable()
export class AuthService {
  private readonly maxFailedAttempts: number;
  private readonly lockoutMinutes: number;

  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly google: GoogleAuthService,
    private readonly directory: DirectoryService,
    private readonly settings: OrganizationSettingsService,
    private readonly audit: AuditService,
    config: ConfigService<Environment, true>,
  ) {
    this.maxFailedAttempts = config.get('AUTH_MAX_FAILED_ATTEMPTS', { infer: true });
    this.lockoutMinutes = config.get('AUTH_LOCKOUT_MINUTES', { infer: true });
  }

  /**
   * Lockout is checked before the password is verified, without counting the attempt. Unknown
   * email, wrong password, Google-only and non-ACTIVE accounts all get the same 401.
   */
  async login(dto: LoginDto, context: SessionContext): Promise<AuthResult> {
    const user = await this.findByEmail(dto.email);

    if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000));
      throw new UnauthorizedException({
        code: AuthErrorCode.ACCOUNT_LOCKED,
        message: `Too many failed sign-in attempts. Try again in ${String(minutes)} minutes.`,
      });
    }

    const valid = user?.passwordHash
      ? await this.passwords.verify(user.passwordHash, dto.password)
      : await this.passwords.verifyDecoy(dto.password);

    if (!user || !valid || user.status !== 'ACTIVE') {
      if (user && !valid && user.passwordHash) {
        await this.registerFailedAttempt(user.id);
      }
      await this.audit.record({
        actorUserId: user?.id ?? null,
        action: 'LOGIN_FAILED',
        entityType: 'user',
        entityId: user?.id ?? null,
      });
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Email or password is incorrect.',
      });
    }

    const passwordHash =
      user.passwordHash && this.passwords.needsRehash(user.passwordHash)
        ? await this.passwords.hash(dto.password)
        : undefined;

    return this.signIn(user, context, passwordHash);
  }

  /** D16: existing ACTIVE members only; `google_sub` is stored on first use. */
  async googleSignIn(credential: string, context: SessionContext): Promise<AuthResult> {
    const identity = await this.google.verify(credential);
    const user =
      (await this.users.findOne({ where: { googleSub: identity.sub } })) ??
      (await this.findByEmail(identity.email));

    if (user?.status !== 'ACTIVE' || (user.googleSub !== null && user.googleSub !== identity.sub)) {
      throw new ForbiddenException({
        code: AuthErrorCode.NOT_A_MEMBER,
        message: 'This Google account is not a Blinto team member.',
      });
    }

    if (user.googleSub === null) {
      // ENGINEERING H1: an address someone else set since the last sign-in proves nothing
      // about who owns the account, so it never links an identity by itself.
      if (await this.emailChangedByOthers(user)) {
        throw new ForbiddenException({
          code: AuthErrorCode.NOT_A_MEMBER,
          message:
            'Your email was changed. Sign in with your email and password once, then Google sign-in works.',
        });
      }
      await this.users.update({ id: user.id }, { googleSub: identity.sub });
    }

    return this.signIn(user, context);
  }

  /**
   * A MEMBER_UPDATED email change by another person since the member last signed in. An
   * account nobody has signed in to yet is still being set up by HR (who could equally have
   * created it with that address), so it links as before (D16).
   */
  private async emailChangedByOthers(user: UserEntity): Promise<boolean> {
    if (!user.lastLoginAt) return false;

    return this.users.manager
      .getRepository(AuditLogEntity)
      .createQueryBuilder('a')
      .where("a.entityType = 'user' AND a.entityId = :id", { id: user.id })
      .andWhere("a.action = 'MEMBER_UPDATED' AND a.newValues ? 'email'")
      .andWhere('a.actorUserId IS DISTINCT FROM a.entityId')
      .andWhere('a.createdAt > :since', { since: user.lastLoginAt })
      .getExists();
  }

  async refresh(rawRefreshToken: string | undefined, context: SessionContext): Promise<AuthResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_REFRESH_TOKEN,
        message: 'No refresh token was provided.',
      });
    }

    const { tokens, user } = await this.tokens.rotate(rawRefreshToken, context);

    return { session: await this.sessionFor(user.id), tokens };
  }

  /** Idempotent: an absent or unrecognised token revokes nothing. */
  async logout(rawRefreshToken: string | undefined): Promise<void> {
    await this.tokens.revokeByRefreshToken(rawRefreshToken);
  }

  /** Verifies the current password (D6), clears the forced change and ends other sessions. */
  async changePassword(principal: UserPrincipal, dto: ChangePasswordDto): Promise<void> {
    const user = await this.users.findOneByOrFail({ id: principal.id });

    if (user.passwordHash === null) {
      throw new BadRequestException({
        code: AuthErrorCode.NO_PASSWORD,
        message: 'You sign in with Google, so there is no password to change.',
      });
    }

    if (!(await this.passwords.verify(user.passwordHash, dto.currentPassword))) {
      throw new BadRequestException({
        code: AuthErrorCode.INVALID_CURRENT_PASSWORD,
        message: 'The current password is incorrect.',
        details: { currentPassword: ['The current password is incorrect.'] },
      });
    }

    await this.users.update(
      { id: user.id },
      { passwordHash: await this.passwords.hash(dto.newPassword), mustChangePassword: false },
    );
    await this.tokens.revokeOthers(user.id, principal.sessionId);
    await this.audit.record({
      actorUserId: user.id,
      action: 'PASSWORD_CHANGED',
      entityType: 'user',
      entityId: user.id,
    });
  }

  /** `SessionResponse` for a user id (`/auth/me` and every sign-in). */
  async sessionFor(userId: string): Promise<SessionResponse> {
    const user = await this.users.findOneOrFail({
      where: { id: userId },
      relations: { department: true },
    });
    const led = await this.directory.departmentLedBy(user.id);
    const sessionUser: SessionUser = {
      ...personRef(user),
      email: user.email,
      phone: user.phone,
      employmentTypeSince: user.employmentTypeSince,
      leadsDepartmentId: led?.id ?? null,
      leadsDepartmentName: led?.name ?? null,
      hasPassword: user.passwordHash !== null,
      mustChangePassword: user.mustChangePassword,
      isSystemAccount: user.isSystemAccount,
    };

    return {
      user: sessionUser,
      orgTimezone: await this.settings.timezone(),
      today: await this.settings.today(),
      serverNow: new Date().toISOString(),
    };
  }

  private async signIn(
    user: UserEntity,
    context: SessionContext,
    passwordHash?: string,
  ): Promise<AuthResult> {
    await this.users.update(
      { id: user.id },
      {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        ...(passwordHash ? { passwordHash } : {}),
      },
    );
    await this.audit.record({
      actorUserId: user.id,
      action: 'LOGIN_SUCCEEDED',
      entityType: 'user',
      entityId: user.id,
    });

    return {
      session: await this.sessionFor(user.id),
      tokens: await this.tokens.issueForUser(user, context),
    };
  }

  private findByEmail(email: string): Promise<UserEntity | null> {
    return this.users
      .createQueryBuilder('user')
      .where('lower(user.email) = lower(:email)', { email })
      .getOne();
  }

  /** Counted in SQL so concurrent failures cannot under-count; locks at the threshold. */
  private async registerFailedAttempt(userId: string): Promise<void> {
    await this.users.query(
      `UPDATE users
          SET failed_login_attempts = CASE WHEN failed_login_attempts + 1 >= $2 THEN 0
                                           ELSE failed_login_attempts + 1 END,
              locked_until = CASE WHEN failed_login_attempts + 1 >= $2
                                  THEN now() + make_interval(mins => $3) ELSE locked_until END
        WHERE id = $1`,
      [userId, this.maxFailedAttempts, this.lockoutMinutes],
    );
  }
}
