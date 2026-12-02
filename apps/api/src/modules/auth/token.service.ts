import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { Role } from '@repo/types';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { IsNull, LessThan, MoreThan, Not, Repository } from 'typeorm';

import type { Environment } from '../../config/environment';
import { SessionEntity } from '../../database/entities';
import type { User } from '../../database/entities';
import { AuthErrorCode } from './auth.constants';

/** Claims carried by the access token. */
export interface AccessTokenClaims {
  /** User id. */
  sub: string;
  email: string;
  role: Role;
  /** Session id, so an access token can be traced back to the session that issued it. */
  sid: string;
  /**
   * Session family id.
   *
   * Authorization validates against the family rather than the individual session so
   * that rotating a refresh token does not invalidate access tokens already in flight,
   * while logout -- which revokes the whole family -- still takes effect immediately.
   */
  fid: string;
  jti: string;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  /** Access token lifetime in seconds, for clients scheduling a pre-emptive refresh. */
  expiresIn: number;
}

/** Request metadata recorded against a session to aid audits. */
export interface SessionContext {
  userAgent?: string | undefined;
  ipAddress?: string | undefined;
}

const REFRESH_SECRET_BYTES = 32;
const TOKEN_SEPARATOR = '.';

/**
 * Issues, rotates, and revokes sessions.
 *
 * The access token is a stateless JWT; the refresh token is an opaque random secret
 * whose SHA-256 digest is the only thing persisted. Splitting the two means a database
 * leak cannot yield usable refresh tokens, while normal request authorization still
 * costs no database round trip beyond loading the user.
 *
 * This is the only class that knows the format of a refresh token.
 */
@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);
  private readonly accessTtlSeconds: number;
  private readonly refreshTtlSeconds: number;

  constructor(
    @InjectRepository(SessionEntity)
    private readonly sessions: Repository<SessionEntity>,
    private readonly jwt: JwtService,
    config: ConfigService<Environment, true>,
  ) {
    this.accessTtlSeconds = config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
    this.refreshTtlSeconds = config.get('REFRESH_TTL_SECONDS', { infer: true });
  }

  /** Starts a brand-new session family. Used by register and login. */
  async issueForUser(
    user: Pick<User, 'id' | 'email' | 'role'>,
    context: SessionContext,
  ): Promise<IssuedTokens> {
    const familyId = randomUUID();
    const tokens = await this.createSession(user, familyId, context);

    // Only a replacement can lose the claim; a new family always gets its session.
    if (!tokens) throw new Error('session was not created');

    return tokens;
  }

  /**
   * Exchanges a refresh token for a fresh pair.
   *
   * Detects replay of an already-rotated token and, when it happens, revokes every
   * session descended from the same login so a stolen token is usable at most once.
   */
  async rotate(
    rawRefreshToken: string,
    context: SessionContext,
  ): Promise<{ tokens: IssuedTokens; user: User }> {
    const parsed = this.parseRefreshToken(rawRefreshToken);
    const session = await this.sessions.findOne({
      where: { id: parsed.sessionId },
      relations: { user: true },
    });

    if (!session || !this.secretMatches(parsed.secret, session.refreshTokenHash)) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_REFRESH_TOKEN,
        message: 'Refresh token is invalid.',
      });
    }

    if (session.revokedAt) {
      return this.reuseDetected(session);
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.revokeSession(session.id);
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_REFRESH_TOKEN,
        message: 'Session has expired. Please sign in again.',
      });
    }

    if (session.user.status !== 'ACTIVE') {
      await this.revokeAllForUser(session.userId);
      throw new UnauthorizedException({
        code: AuthErrorCode.ACCOUNT_SUSPENDED,
        message: 'This account is suspended.',
      });
    }

    const tokens = await this.createSession(session.user, session.familyId, context, session.id);

    // A concurrent refresh with the same token claimed the session first.
    if (!tokens) {
      return this.reuseDetected(session);
    }

    return { tokens, user: session.user };
  }

  /**
   * The token was already exchanged. Either it leaked, or a legitimate client is retrying;
   * both are resolved safely by ending every session in the family.
   */
  private async reuseDetected(session: SessionEntity): Promise<never> {
    const revoked = await this.revokeFamily(session.familyId);
    this.logger.warn(
      `Refresh token reuse detected for user ${session.userId}; revoked ${String(revoked)} session(s)`,
    );
    throw new UnauthorizedException({
      code: AuthErrorCode.REFRESH_TOKEN_REUSED,
      message: 'Session ended for security reasons. Please sign in again.',
    });
  }

  /** Revokes the session a refresh token belongs to. Never throws on a bad token. */
  async revokeByRefreshToken(rawRefreshToken: string | undefined): Promise<number> {
    if (!rawRefreshToken) {
      return 0;
    }

    let parsed: { sessionId: string; secret: string };
    try {
      parsed = this.parseRefreshToken(rawRefreshToken);
    } catch {
      return 0;
    }

    const session = await this.sessions.findOne({ where: { id: parsed.sessionId } });

    if (!session || !this.secretMatches(parsed.secret, session.refreshTokenHash)) {
      return 0;
    }

    return this.revokeFamily(session.familyId);
  }

  revokeSession(sessionId: string): Promise<number> {
    return this.revokeWhere({ id: sessionId });
  }

  revokeAllForUser(userId: string): Promise<number> {
    return this.revokeWhere({ userId });
  }

  /** Revokes every live session of a user except the family of `keepSessionId`. */
  async revokeOthers(userId: string, keepSessionId: string): Promise<number> {
    const keep = await this.sessions.findOne({ where: { id: keepSessionId, userId } });
    const result = await this.sessions.update(
      { userId, revokedAt: IsNull(), ...(keep ? { familyId: Not(keep.familyId) } : {}) },
      { revokedAt: new Date() },
    );

    return result.affected ?? 0;
  }

  /**
   * Loads the live session for an access token's family together with its user, in a
   * single indexed query.
   *
   * Returning `null` means the family was revoked (logout) or has expired, so the
   * presented access token must be refused even though its signature is still valid.
   */
  loadLiveSessionForFamily(familyId: string): Promise<SessionEntity | null> {
    return this.sessions.findOne({
      where: { familyId, revokedAt: IsNull(), expiresAt: MoreThan(new Date()) },
      order: { createdAt: 'DESC' },
      relations: { user: true },
    });
  }

  async verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    try {
      return await this.jwt.verifyAsync<AccessTokenClaims>(token);
    } catch {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_ACCESS_TOKEN,
        message: 'Access token is invalid or has expired.',
      });
    }
  }

  /**
   * Deletes expired rows (revoked ones included, once expired), daily. An expired token is
   * refused whether or not its row exists, and the delete is idempotent, so replicas may overlap.
   */
  @Cron('45 3 * * *', { name: 'sessions-prune', timeZone: 'Asia/Dhaka' })
  async pruneExpiredSessions(): Promise<number> {
    try {
      const result = await this.sessions.delete({ expiresAt: LessThan(new Date()) });
      return result.affected ?? 0;
    } catch (error) {
      this.logger.error('sessions-prune failed', error as Error);
      return 0;
    }
  }

  /**
   * Writes a session row and returns the token pair. When `replacesSessionId` is given,
   * the predecessor is first claimed with a conditional revoke (`WHERE revoked_at IS NULL`)
   * and then linked to its successor, all in one transaction. Two concurrent refreshes of
   * the same token therefore cannot both succeed: the second one's update waits on the
   * row lock, then matches nothing, and `null` is returned so the caller treats it as reuse.
   */
  private async createSession(
    user: Pick<User, 'id' | 'email' | 'role'>,
    familyId: string,
    context: SessionContext,
    replacesSessionId?: string,
  ): Promise<IssuedTokens | null> {
    const secret = randomBytes(REFRESH_SECRET_BYTES).toString('base64url');
    const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000);

    const session = await this.sessions.manager.transaction(async (manager) => {
      const repository = manager.getRepository(SessionEntity);

      if (replacesSessionId) {
        const claimed = await repository.update(
          { id: replacesSessionId, revokedAt: IsNull() },
          { revokedAt: new Date() },
        );
        if (!claimed.affected) return null;
      }

      const created = await repository.save(
        repository.create({
          userId: user.id,
          familyId,
          refreshTokenHash: this.hashSecret(secret),
          expiresAt,
          userAgent: context.userAgent?.slice(0, 512) ?? null,
          ipAddress: context.ipAddress?.slice(0, 64) ?? null,
        }),
      );

      if (replacesSessionId) {
        await repository.update({ id: replacesSessionId }, { replacedById: created.id });
      }

      return created;
    });

    if (!session) return null;

    const claims: AccessTokenClaims = {
      sub: user.id,
      email: user.email,
      role: user.role,
      sid: session.id,
      fid: familyId,
      jti: randomUUID(),
    };

    return {
      accessToken: await this.jwt.signAsync(claims),
      refreshToken: `${session.id}${TOKEN_SEPARATOR}${secret}`,
      expiresIn: this.accessTtlSeconds,
    };
  }

  private revokeFamily(familyId: string): Promise<number> {
    return this.revokeWhere({ familyId });
  }

  /**
   * Revokes every live session matching the criteria and reports how many changed.
   * The `revokedAt: IsNull()` term makes revocation idempotent: re-running it reports
   * zero rather than re-stamping sessions that were already ended.
   */
  private async revokeWhere(
    criteria: Partial<Pick<SessionEntity, 'id' | 'userId' | 'familyId'>>,
  ): Promise<number> {
    const result = await this.sessions.update(
      { ...criteria, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );

    return result.affected ?? 0;
  }

  private parseRefreshToken(raw: string): { sessionId: string; secret: string } {
    const separatorIndex = raw.indexOf(TOKEN_SEPARATOR);
    const sessionId = separatorIndex === -1 ? '' : raw.slice(0, separatorIndex);
    const secret = separatorIndex === -1 ? '' : raw.slice(separatorIndex + 1);

    // The session id reaches a `where` clause, so reject anything that is not a UUID
    // before it gets there.
    if (!UUID_PATTERN.test(sessionId) || secret.length === 0) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_REFRESH_TOKEN,
        message: 'Refresh token is invalid.',
      });
    }

    return { sessionId, secret };
  }

  private hashSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  private secretMatches(secret: string, storedHash: string): boolean {
    const candidate = Buffer.from(this.hashSecret(secret), 'hex');
    const stored = Buffer.from(storedHash, 'hex');

    return candidate.length === stored.length && timingSafeEqual(candidate, stored);
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
