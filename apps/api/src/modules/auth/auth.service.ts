import { ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { AuthenticatedUser, PendingApprovalResponse, SessionUser } from '@repo/types';

import type { Environment } from '../../config/environment';
import { UserStatus } from '../../database/enums';
import type { User } from '../../database/entities';
import { NotificationEvent } from '../notifications/notification-events';
import { effectivePermissionsFor } from '../rbac/role-permissions';
import { toAuthenticatedUser, toSessionUser } from '../users/user.mapper';
import { UsersService } from '../users/users.service';
import { AuthErrorCode } from './auth.constants';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { LoginDto } from './dto/login.dto';
import type { SetPasswordDto } from './dto/set-password.dto';
import type { GoogleIdentity } from './google-auth.service';
import { GoogleAuthService } from './google-auth.service';
import { PasswordService } from './password.service';
import type { IssuedTokens, SessionContext } from './token.service';
import { TokenService } from './token.service';

export interface AuthResult {
  user: SessionUser;
  tokens: IssuedTokens;
}

/** Google sign-in either seats the caller or reports that nobody has approved them yet. */
export type GoogleSignInResult = AuthResult | PendingApprovalResponse;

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
    private readonly google: GoogleAuthService,
    private readonly bus: EventEmitter2,
    config: ConfigService<Environment, true>,
  ) {
    this.maxFailedAttempts = config.get('AUTH_MAX_FAILED_ATTEMPTS', { infer: true });
    this.lockoutMinutes = config.get('AUTH_LOCKOUT_MINUTES', { infer: true });
  }

  async login(dto: LoginDto, context: SessionContext): Promise<AuthResult> {
    const user = await this.users.findByEmail(dto.email);

    if (!user) {
      // Spend comparable time so response latency does not reveal whether the
      // address is registered.
      await this.passwords.verifyDecoy(dto.password);
      throw this.invalidCredentials();
    }

    // An account that has only ever used Google has no hash to compare against. It is
    // answered exactly like a wrong password, so the response cannot be used to discover
    // which accounts are Google-only -- and the decoy keeps the timing alike too.
    if (user.passwordHash === null) {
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
      user: await this.describe(updated),
      tokens: await this.tokens.issueForUser(updated, context),
    };
  }

  /**
   * Signs in, or registers, through Google.
   *
   * Registration and sign-in are the same call because the browser cannot tell them apart:
   * the button returns an identity, and what happens next depends on whether that identity
   * is already known here. Three cases, in order of preference:
   *
   * 1. The Google account is already linked -- sign in.
   * 2. The address matches an existing account with no Google link -- link and sign in.
   *    Google asserts the address is verified, which is what makes this safe, and it is
   *    what lets accounts predating this flow start using the button.
   * 3. Nobody matches -- create a pending row and hand back a "wait for approval".
   *
   * A pending account is issued no tokens at all. Refusing the session at the door means
   * every guard, query, and page behind it can assume its caller was approved, rather than
   * each having to remember to check.
   *
   * A fourth case sits before all of them: the identity belongs to somebody who has been
   * offboarded. It is checked explicitly because it would otherwise fall through to case 3
   * and fail on a unique constraint -- the removed row still owns the address.
   */
  async googleSignIn(idToken: string, context: SessionContext): Promise<GoogleSignInResult> {
    const identity = await this.google.verify(idToken);

    const linked = await this.users.findByGoogleSub(identity.sub);

    if (!linked) {
      await this.assertNotRemoved(identity);
    }

    const matched = linked ?? (await this.linkOrRegister(identity));

    // Every sign-in, not only the first: the photo captured at signup goes stale, and Google's
    // avatar URLs expire. Refreshing here is what stops an account being stuck with a broken
    // image or none at all.
    const user = await this.users.syncGoogleAvatar(matched, identity.avatarUrl);

    if (user.status === UserStatus.PENDING) {
      return {
        status: 'PENDING_APPROVAL',
        email: user.email,
        fullName: `${user.firstName} ${user.lastName}`.trim(),
      };
    }

    this.assertActive(user);

    const updated = await this.users.recordSuccessfulLogin(user.id);

    return {
      user: await this.describe(updated),
      tokens: await this.tokens.issueForUser(updated, context),
    };
  }

  /**
   * Sets a first password on an account that has only used Google.
   *
   * Separate from {@link changePassword} because there is no current password to prove, and
   * the proof is the live session instead. Existing sessions are deliberately *not* revoked:
   * nothing has been replaced, so there is no compromised credential to cut off, and logging
   * somebody out for adding a sign-in method would be a strange reward.
   */
  async setPassword(userId: string, dto: SetPasswordDto): Promise<AuthenticatedUser> {
    const user = await this.users.getById(userId);

    if (user.passwordHash !== null) {
      throw new ForbiddenException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'This account already has a password. Change it instead.',
      });
    }

    const updated = await this.users.setPassword(
      userId,
      await this.passwords.hash(dto.newPassword),
      false,
    );

    return toAuthenticatedUser(updated, { shiftStartTime: await this.shiftStartFor(updated) });
  }

  /**
   * Replaces the caller's own password.
   *
   * Every existing session is revoked and a fresh one issued, so a change made because
   * a password may have leaked actually ends the sessions that leak could have created.
   * This is also what clears `mustChangePassword` for an administrator-provisioned
   * account.
   */
  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
    context: SessionContext,
  ): Promise<AuthResult> {
    const user = await this.users.getById(userId);

    if (user.passwordHash === null) {
      throw new ForbiddenException({
        code: AuthErrorCode.PASSWORD_NOT_SET,
        message: 'This account has no password yet. Set one instead of changing it.',
      });
    }

    if (!(await this.passwords.verify(user.passwordHash, dto.currentPassword))) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'The current password is incorrect.',
      });
    }

    const updated = await this.users.setPassword(
      userId,
      await this.passwords.hash(dto.newPassword),
      false,
    );

    await this.tokens.revokeAllForUser(userId);

    return {
      user: await this.describe(updated),
      tokens: await this.tokens.issueForUser(updated, context),
    };
  }

  /**
   * The person as a sign-in response describes them: profile, shift, and permissions.
   *
   * Sign-in paths load the user without their overrides -- the row is fetched to check a
   * password, not to decide access -- so the overrides are read here, once, for the
   * response. After this the guard resolves them on every request from the session's own
   * load, and this list is only ever what the client starts from.
   */
  private async describe(user: User): Promise<SessionUser> {
    const permissionOverrides = await this.users.permissionOverridesFor(user.id);

    return toSessionUser(user, effectivePermissionsFor({ role: user.role, permissionOverrides }), {
      shiftStartTime: await this.shiftStartFor(user),
    });
  }

  /** Shift start from the attendance policy in force for a user today. */
  async shiftStartFor(user: Pick<User, 'attendancePolicyId'>): Promise<string | null> {
    const today = new Date().toISOString().slice(0, 10);
    const version = await this.users.resolvePolicyVersion(user, today);

    return version?.workStartTime ?? null;
  }

  async refresh(rawRefreshToken: string | undefined, context: SessionContext): Promise<AuthResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_REFRESH_TOKEN,
        message: 'No refresh token was provided.',
      });
    }

    const { tokens, user } = await this.tokens.rotate(rawRefreshToken, context);

    return {
      user: await this.describe(user),
      tokens,
    };
  }

  /** Idempotent: an absent or unrecognised token simply revokes nothing. */
  logout(rawRefreshToken: string | undefined): Promise<number> {
    return this.tokens.revokeByRefreshToken(rawRefreshToken);
  }

  logoutAll(userId: string): Promise<number> {
    return this.tokens.revokeAllForUser(userId);
  }

  /**
   * Refuses an offboarded identity, rather than trying to register it again.
   *
   * Told plainly, and only here: the caller has just proved ownership of this Google
   * account, so naming its state reveals nothing they do not already know. Password
   * sign-in stays deliberately vague for the same address, because there the caller has
   * proved nothing and a specific answer would confirm the account exists.
   *
   * Restoring is an approver's decision, not a side effect of signing in. Resurrecting the
   * account here would hand back every historical record attached to it on the strength of
   * a Google login.
   */
  private async assertNotRemoved(identity: GoogleIdentity): Promise<void> {
    const removed = await this.users.findRemovedByIdentity(identity.email, identity.sub);

    if (!removed) {
      return;
    }

    throw new ForbiddenException({
      code: AuthErrorCode.ACCOUNT_REMOVED,
      message:
        'This account has been removed. Ask an administrator or HR to restore it if that is a mistake.',
    });
  }

  /** Cases 2 and 3 of {@link googleSignIn}: an unlinked match, or somebody new. */
  private async linkOrRegister(identity: GoogleIdentity): Promise<User> {
    const byEmail = await this.users.findByEmail(identity.email);

    if (byEmail) {
      return this.users.linkGoogle(
        byEmail.id,
        identity.sub,
        byEmail.avatarUrl ?? identity.avatarUrl,
      );
    }

    const created = await this.users.createPendingFromGoogle({
      googleSub: identity.sub,
      email: identity.email,
      firstName: identity.firstName,
      lastName: identity.lastName,
      avatarUrl: identity.avatarUrl,
    });

    // Emitted rather than published directly, so the approvals queue lights up for HR and
    // administrators the moment somebody signs up. Nobody else is told: a signup is not
    // news until it has been approved.
    this.bus.emit(NotificationEvent.SIGNUP_REQUESTED, {
      userId: created.id,
      fullName: `${created.firstName} ${created.lastName}`.trim(),
      email: created.email,
    });

    return created;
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
