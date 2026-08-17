import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthenticatedUser, AuthSessionResponse, LogoutResponse } from '@repo/types';
import type { Request, Response } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { toAuthenticatedUser } from '../users/user.mapper';
import {
  LOGIN_RATE_LIMIT,
  REFRESH_RATE_LIMIT,
  REFRESH_TOKEN_COOKIE,
  REGISTER_RATE_LIMIT,
} from './auth.constants';
import { AuthService, type AuthResult } from './auth.service';
import { CookieService } from './cookie.service';
import {
  AuthenticatedUserDto,
  AuthSessionResponseDto,
  LogoutResponseDto,
} from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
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

  @Post('register')
  @Public()
  @Throttle({ default: REGISTER_RATE_LIMIT })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create an employee account and start a session' })
  @ApiCreatedResponse({ type: AuthSessionResponseDto })
  @ApiBadRequestResponse({ description: 'Validation failed.' })
  @ApiConflictResponse({ description: 'Email already registered.' })
  async register(
    @Body() dto: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionResponse> {
    return this.respondWithSession(
      await this.auth.register(dto, this.sessionContext(request)),
      response,
    );
  }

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

  @Get('me')
  @ApiOperation({ summary: 'Return the authenticated user' })
  @ApiOkResponse({ type: AuthenticatedUserDto })
  @ApiUnauthorizedResponse({ description: 'Not authenticated.' })
  me(@CurrentUser() user: RequestUser): AuthenticatedUser {
    return toAuthenticatedUser(user);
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
