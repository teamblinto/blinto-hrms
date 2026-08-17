import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';

import type { Environment } from '../../config/environment';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from './auth.constants';
import type { IssuedTokens } from './token.service';

/**
 * Centralises auth cookie policy.
 *
 * Every attribute that matters for security -- `httpOnly`, `secure`, `sameSite`, and the
 * refresh cookie's narrow path -- is decided here and nowhere else, so a controller
 * cannot accidentally weaken it.
 */
@Injectable()
export class CookieService {
  private readonly baseOptions: CookieOptions;
  private readonly refreshPath: string;
  private readonly accessMaxAgeMs: number;
  private readonly refreshMaxAgeMs: number;

  constructor(config: ConfigService<Environment, true>) {
    const prefix = config.get('API_PREFIX', { infer: true });
    const version = config.get('API_VERSION', { infer: true });

    this.baseOptions = {
      httpOnly: true,
      secure: config.get('COOKIE_SECURE', { infer: true }),
      sameSite: config.get('COOKIE_SAME_SITE', { infer: true }),
      domain: config.get('COOKIE_DOMAIN', { infer: true }),
    };
    this.refreshPath = `/${prefix}/v${version}/auth`;
    this.accessMaxAgeMs = config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }) * 1000;
    this.refreshMaxAgeMs = config.get('REFRESH_TTL_SECONDS', { infer: true }) * 1000;
  }

  setAuthCookies(response: Response, tokens: IssuedTokens): void {
    response.cookie(ACCESS_TOKEN_COOKIE, tokens.accessToken, {
      ...this.baseOptions,
      path: '/',
      maxAge: this.accessMaxAgeMs,
    });
    response.cookie(REFRESH_TOKEN_COOKIE, tokens.refreshToken, {
      ...this.baseOptions,
      path: this.refreshPath,
      maxAge: this.refreshMaxAgeMs,
    });
  }

  clearAuthCookies(response: Response): void {
    // `clearCookie` only matches when name, path, and domain are identical to the
    // originals, so the same values are reused rather than re-derived.
    response.clearCookie(ACCESS_TOKEN_COOKIE, { ...this.baseOptions, path: '/' });
    response.clearCookie(REFRESH_TOKEN_COOKIE, { ...this.baseOptions, path: this.refreshPath });
  }
}
