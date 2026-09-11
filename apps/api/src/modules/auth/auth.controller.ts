import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type {
  AuthenticatedUser,
  AuthSessionResponse,
  GoogleSignInResponse,
  LogoutResponse,
  SessionUser,
} from '@repo/types';
import type { Request, Response } from 'express';

import { AllowPasswordChange } from '../../common/decorators/allow-password-change.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { toSessionUser } from '../users/user.mapper';
import {
  GOOGLE_RATE_LIMIT,
  LOGIN_RATE_LIMIT,
  REFRESH_RATE_LIMIT,
  REFRESH_TOKEN_COOKIE,
} from './auth.constants';
import { AuthService, type AuthResult } from './auth.service';
import { CookieService } from './cookie.service';
import {
  AuthenticatedUserDto,
  AuthSessionResponseDto,
  SessionUserDto,
  LogoutResponseDto,
} from './dto/auth-response.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { GoogleSignInDto } from './dto/google-sign-in.dto';
import { LoginDto } from './dto/login.dto';
import { SetPasswordDto } from './dto/set-password.dto';
import type { SessionContext } from './token.service';

/**
 * Tokens are written to `httpOnly` cookies and never appear in a response body, so every
 * handler here takes `@Res({ passthrough: true })` purely to set them and otherwise
 * returns a normal serialisable value.
 */
@ApiTags('auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: CookieService,
  ) {}

  @Post('login')
  @Public()
  @Throttle({ default: LOGIN_RATE_LIMIT })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Exchange credentials for a session' })
  @ApiOkResponse({ type: AuthSessionResponseDto })
  @ApiUnauthorizedResponse({ description: 'Invalid credentials or locked account.' })
  @ApiTooManyRequestsResponse({ description: 'Too many attempts.' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionResponse> {
    return this.respondWithSession(
      await this.auth.login(dto, this.sessionContext(request)),
      response,
    );
  }

  @Post('google')
  @Public()
  @Throttle({ default: GOOGLE_RATE_LIMIT })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in or sign up with a Google identity token',
    description:
      'Public because a new employee has no account yet. Returns a session when the account is approved, and a `PENDING_APPROVAL` body -- with no cookies -- when it is not.',
  })
  @ApiOkResponse({ type: AuthSessionResponseDto })
  @ApiUnauthorizedResponse({ description: 'The Google token could not be verified.' })
  async google(
    @Body() dto: GoogleSignInDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GoogleSignInResponse> {
    const result = await this.auth.googleSignIn(dto.idToken, this.sessionContext(request));

    // A pending account gets no cookies. Nothing here decides that -- the service refuses
    // to issue tokens for one -- and the narrowing below simply reflects it.
    if ('status' in result) {
      return result;
    }

    return this.respondWithSession(result, response);
  }

  @AllowPasswordChange()
  @Post('refresh')
  @Public()
  @Throttle({ default: REFRESH_RATE_LIMIT })
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth(REFRESH_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Rotate the session using the refresh cookie' })
  @ApiOkResponse({ type: AuthSessionResponseDto })
  @ApiUnauthorizedResponse({ description: 'Refresh token missing, expired, or replayed.' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionResponse> {
    try {
      return this.respondWithSession(
        await this.auth.refresh(this.refreshToken(request), this.sessionContext(request)),
        response,
      );
    } catch (error) {
      // The session is gone; make sure the browser stops presenting dead cookies.
      this.cookies.clearAuthCookies(response);
      throw error;
    }
  }

  @AllowPasswordChange()
  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth(REFRESH_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Revoke the current session' })
  @ApiOkResponse({ type: LogoutResponseDto })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogoutResponse> {
    // Public and idempotent by design: signing out must succeed even when the access
    // token has already expired, and must never report whether a session existed.
    const revokedSessions = await this.auth.logout(this.refreshToken(request));
    this.cookies.clearAuthCookies(response);

    return { success: true, revokedSessions };
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke every session belonging to the current user' })
  @ApiOkResponse({ type: LogoutResponseDto })
  async logoutAll(
    @CurrentUser('id') userId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LogoutResponse> {
    const revokedSessions = await this.auth.logoutAll(userId);
    this.cookies.clearAuthCookies(response);

    return { success: true, revokedSessions };
  }

  @AllowPasswordChange()
  @Get('me')
  @ApiOperation({ summary: 'Return the authenticated user' })
  @ApiOkResponse({ type: SessionUserDto })
  @ApiUnauthorizedResponse({ description: 'Not authenticated.' })
  async me(@CurrentUser() user: RequestUser): Promise<SessionUser> {
    // The principal already carries its resolved permissions, so this is the one session
    // response that needs no second read for them.
    return toSessionUser(user, user.permissions, {
      shiftStartTime: await this.auth.shiftStartFor(user),
    });
  }

  @AllowPasswordChange()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Replace your password and clear any forced-change flag',
    description:
      'Every other session is revoked, so a password change also signs out anywhere else the account was used.',
  })
  @ApiOkResponse({ type: AuthSessionResponseDto })
  @ApiUnauthorizedResponse({ description: 'The current password is wrong.' })
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionResponse> {
    return this.respondWithSession(
      await this.auth.changePassword(user.id, dto, this.sessionContext(request)),
      response,
    );
  }

  @Post('set-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Add a first password to a Google-only account',
    description:
      'Optional: an account can stay Google-only forever. Refused if a password already exists, so this cannot overwrite one without knowing it. Sessions are left alone -- nothing was replaced.',
  })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  setPassword(
    @Body() dto: SetPasswordDto,
    @CurrentUser('id') userId: string,
  ): Promise<AuthenticatedUser> {
    return this.auth.setPassword(userId, dto);
  }

  private respondWithSession(result: AuthResult, response: Response): AuthSessionResponse {
    this.cookies.setAuthCookies(response, result.tokens);

    return { user: result.user, expiresIn: result.tokens.expiresIn };
  }

  private refreshToken(request: Request): string | undefined {
    const cookies = request.cookies as Record<string, string | undefined> | undefined;

    return cookies?.[REFRESH_TOKEN_COOKIE];
  }

  private sessionContext(request: Request): SessionContext {
    return {
      userAgent: request.headers['user-agent'],
      ipAddress: request.ip,
    };
  }
}
