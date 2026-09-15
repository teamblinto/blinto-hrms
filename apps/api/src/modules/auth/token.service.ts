import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { IsNull, LessThan, MoreThan, Repository } from 'typeorm';

import type { Environment } from '../../config/environment';
import { SessionEntity } from '../../database/entities';
import type { User } from '../../database/entities';
import type { Role } from '../../database/enums';
import { UserStatus } from '../../database/enums';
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
    return this.createSession(user, familyId, context);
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
      // The token was already exchanged. Either it leaked, or a legitimate client is
      // retrying; both are resolved safely by ending every session in the family.
      const revoked = await this.revokeFamily(session.familyId);
      this.logger.warn(
        `Refresh token reuse detected for user ${session.userId}; revoked ${String(revoked)} session(s)`,
      );
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_REUSED,
        message: 'Session ended for security reasons. Please sign in again.',
      });
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.revokeSession(session.id);
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_REFRESH_TOKEN,
        message: 'Session has expired. Please sign in again.',
      });
    }

    if (session.user.status !== UserStatus.ACTIVE) {
      await this.revokeAllForUser(session.userId);
      throw new UnauthorizedException({
        code: AuthErrorCode.ACCOUNT_SUSPENDED,
        message: 'This account is suspended.',
      });
    }

    const tokens = await this.createSession(session.user, session.familyId, context, session.id);

    return { tokens, user: session.user };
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
      // The department and designation names appear beside the user on nearly every
      // screen, so they are loaded with the principal rather than fetched per request. The
      // permission overrides are what the guard resolves access from, and there are only
      // ever a handful per person, so they ride along too -- as does the team they lead, if
      // any, because leading one confers the capability to decide that team's leave.
      relations: {
        user: {
          department: true,
          designation: true,
          permissionOverrides: true,
          ledTeams: true,
          team: true,
        },
      },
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

  /** Deletes revoked and expired rows. Intended for a scheduled cleanup job. */
  async pruneExpiredSessions(): Promise<number> {
    const result = await this.sessions.delete({ expiresAt: LessThan(new Date()) });

    return result.affected ?? 0;
  }

  /**
   * Writes a session row and returns the token pair. When `replacesSessionId` is given,
   * the predecessor is revoked and linked to its successor in the same transaction, so
   * rotation can never leave two live sessions or lose the audit chain.
   */
  private async createSession(
    user: Pick<User, 'id' | 'email' | 'role'>,
    familyId: string,
    context: SessionContext,
    replacesSessionId?: string,
  ): Promise<IssuedTokens> {
    const secret = randomBytes(REFRESH_SECRET_BYTES).toString('base64url');
    const expiresAt = new Date(Date.now() + this.refreshTtlSeconds * 1000);

    const session = await this.sessions.manager.transaction(async (manager) => {
      const repository = manager.getRepository(SessionEntity);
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
        await repository.update(
          { id: replacesSessionId },
          { revokedAt: new Date(), replacedById: created.id },
        );
      }

      return created;
    });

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
