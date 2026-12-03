import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MAX_FILE_BYTES } from '@repo/types';
import { OAuth2Client } from 'google-auth-library';

import type { Environment } from '../../config/environment';
import { AuthErrorCode } from './auth.constants';

const GOOGLE_PHOTO_PX = 512;
/** Sign-in waits for the download, so a slow image host must not hold it up for long. */
const GOOGLE_PHOTO_TIMEOUT_MS = 3000;

/** The claims this application needs from a Google identity token. */
export interface GoogleIdentity {
  /** Google's stable per-account identifier. Never reused, never changed by a rename. */
  sub: string;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
}

/**
 * Verifies the identity token produced by the Google sign-in button.
 *
 * The token is a JWT signed by Google, so verification is local: the library fetches and
 * caches Google's public keys and checks the signature, the expiry, the issuer, and that
 * the token was minted for *this* client. That last check is the one that matters --
 * without it a token issued to any other application would be accepted here, which is the
 * classic way this integration is broken.
 *
 * The OAuth client *secret* is deliberately unused. This is the identity-token flow: the
 * browser obtains a signed assertion and posts it here, so there is no authorization code
 * to exchange and no secret that would have to live on the server.
 */
@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);
  private readonly clientId: string | undefined;
  private readonly allowedDomains: string[];
  private readonly client: OAuth2Client;

  constructor(config: ConfigService<Environment, true>) {
    this.clientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
    this.allowedDomains = config.get('GOOGLE_ALLOWED_DOMAINS', { infer: true }) ?? [];
    this.client = new OAuth2Client(this.clientId);

    // Announced at boot because the one way this integration can still fail silently is a
    // client id that disagrees with the one compiled into the web bundle, and nothing used
    // to say which one the server was holding. Safe to log: a client id is public, and it
    // is already in the JavaScript every visitor downloads.
    this.logger.log(`Verifying Google tokens for client ${this.clientId ?? '(none)'}`);
  }

  /**
   * False when no client ID is configured, which turns the sign-in button off.
   *
   * Configuration now falls back to the project's own client id, so this is true in every
   * ordinary deployment. It is kept because it reads the same state as the guard in
   * `verify`, and that guard is the one that must not be removed.
   */
  get isConfigured(): boolean {
    return Boolean(this.clientId);
  }

  async verify(idToken: string): Promise<GoogleIdentity> {
    if (!this.clientId) {
      throw new ServiceUnavailableException({
        code: AuthErrorCode.GOOGLE_NOT_CONFIGURED,
        message: 'Google sign-in is not configured on this server.',
      });
    }

    let payload;

    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: this.clientId });
      payload = ticket.getPayload();
    } catch (error) {
      // Logged rather than returned: the caller learns the token was rejected, not which
      // of the several checks rejected it. The audience this server demands goes in the
      // line because the likeliest cause is a token minted for a different client id than
      // this one, and the library's message names only the id it saw.
      this.logger.warn(
        `Rejected a Google token (expected audience ${this.clientId}): ${(error as Error).message}`,
      );
      throw this.invalid();
    }

    if (!payload?.sub || !payload.email) {
      throw this.invalid();
    }

    // Google will mint a token for an unverified address on a consumer account. Accepting
    // one would let somebody claim an address they do not own -- and since sign-in links a
    // matching address to an existing account, that would be a way in to it.
    if (!payload.email_verified) {
      throw new UnauthorizedException({
        code: AuthErrorCode.GOOGLE_EMAIL_UNVERIFIED,
        message: 'This Google account has not verified its email address.',
      });
    }

    const email = payload.email.trim().toLowerCase();

    // With an allowlist, only company Workspace accounts: Google sets `hd` for those, and the
    // verified address must be on that same domain (ENGINEERING H1).
    if (this.allowedDomains.length) {
      const hd = payload.hd?.toLowerCase();
      if (!hd || !this.allowedDomains.includes(hd) || email.split('@')[1] !== hd) {
        throw new ForbiddenException({
          code: AuthErrorCode.NOT_A_MEMBER,
          message: 'This Google account is not a Blinto team member.',
        });
      }
    }

    const { first, last } = splitName(payload);

    return {
      sub: payload.sub,
      email,
      firstName: first,
      lastName: last,
      avatarUrl: payload.picture ?? null,
    };
  }

  /**
   * Downloads the account photo from a verified token's `picture` claim; null when it cannot be
   * had. Only Google's image host is contacted, over https, without redirects, so a claim can
   * never point this server somewhere else.
   */
  async fetchPhoto(url: string): Promise<Buffer | null> {
    let target: URL;

    try {
      target = new URL(url);
    } catch {
      return null;
    }

    if (target.protocol !== 'https:' || !target.hostname.endsWith('.googleusercontent.com')) {
      return null;
    }

    // The `=s96-c` suffix sets the served size; ask for one that passes the avatar minimum.
    target.pathname = `${target.pathname.replace(/=[^/]*$/, '')}=s${GOOGLE_PHOTO_PX}-c`;

    try {
      const response = await fetch(target, {
        redirect: 'error',
        signal: AbortSignal.timeout(GOOGLE_PHOTO_TIMEOUT_MS),
      });

      if (!response.ok || Number(response.headers.get('content-length')) > MAX_FILE_BYTES) {
        return null;
      }

      const buffer = Buffer.from(await response.arrayBuffer());

      return buffer.length > 0 && buffer.length <= MAX_FILE_BYTES ? buffer : null;
    } catch (error) {
      this.logger.warn(`Could not download a Google photo: ${(error as Error).message}`);

      return null;
    }
  }

  private invalid(): UnauthorizedException {
    return new UnauthorizedException({
      code: AuthErrorCode.INVALID_GOOGLE_TOKEN,
      message: 'Google sign-in could not be verified. Please try again.',
    });
  }
}

/**
 * Google sends `given_name`/`family_name` for most accounts but only `name` for some.
 *
 * Both columns are NOT NULL, so a surname always has to be *something*: a single-word name
 * yields an empty last name, which reads better in the interface than repeating the first.
 */
function splitName(payload: {
  given_name?: string;
  family_name?: string;
  name?: string;
  email?: string;
}): { first: string; last: string } {
  if (payload.given_name) {
    return { first: payload.given_name, last: payload.family_name ?? '' };
  }

  const parts = (payload.name ?? payload.email?.split('@')[0] ?? 'Unknown').trim().split(/\s+/);

  return { first: parts[0] ?? 'Unknown', last: parts.slice(1).join(' ') };
}
