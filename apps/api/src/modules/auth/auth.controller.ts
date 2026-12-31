import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { OkResponse, SessionResponse } from '@repo/types';
import type { Request, Response } from 'express';

import { AllowFirstDay } from '../../common/decorators/allow-first-day.decorator';
import { AllowPasswordChange } from '../../common/decorators/allow-password-change.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import {
  GOOGLE_RATE_LIMIT,
  LOGIN_RATE_LIMIT,
  REFRESH_RATE_LIMIT,
  REFRESH_TOKEN_COOKIE,
} from './auth.constants';
import { AuthService, type AuthResult } from './auth.service';
import { CookieService } from './cookie.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { GoogleSignInDto } from './dto/google-sign-in.dto';
import { LoginDto } from './dto/login.dto';
import type { SessionContext } from './token.service';

/** Tokens travel only in httpOnly cookies; bodies carry the `SessionResponse`. */
@ApiTags('auth')
@AllowFirstDay()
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
  @ApiOperation({ summary: 'Sign in with email and password' })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    return this.respond(await this.auth.login(dto, sessionContext(request)), response);
  }

  @Post('google')
  @Public()
  @Throttle({ default: GOOGLE_RATE_LIMIT })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with a Google identity token (existing members only)' })
  async google(
    @Body() dto: GoogleSignInDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    return this.respond(
      await this.auth.googleSignIn(dto.credential, sessionContext(request)),
      response,
    );
  }

  @AllowPasswordChange()
  @Post('refresh')
  @Public()
  @Throttle({ default: REFRESH_RATE_LIMIT })
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth(REFRESH_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Rotate the session using the refresh cookie' })
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    try {
      return this.respond(
        await this.auth.refresh(refreshToken(request), sessionContext(request)),
        response,
      );
    } catch (error) {
      this.cookies.clearAuthCookies(response);
      throw error;
    }
  }

  @AllowPasswordChange()
  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke the current session' })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<OkResponse> {
    await this.auth.logout(refreshToken(request));
    this.cookies.clearAuthCookies(response);

    return { ok: true };
  }

  @AllowPasswordChange()
  @Get('me')
  @ApiOperation({ summary: 'The signed-in session' })
  me(@CurrentUser('id') userId: string): Promise<SessionResponse> {
    return this.auth.sessionFor(userId);
  }

  @AllowPasswordChange()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change your own password; other sessions are signed out' })
  async changePassword(
    @Body() dto: ChangePasswordDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<OkResponse> {
    await this.auth.changePassword(user, dto);

    return { ok: true };
  }

  private respond(result: AuthResult, response: Response): SessionResponse {
    this.cookies.setAuthCookies(response, result.tokens);

    return result.session;
  }
}

function refreshToken(request: Request): string | undefined {
  const cookies = request.cookies as Record<string, string | undefined> | undefined;

  return cookies?.[REFRESH_TOKEN_COOKIE];
}

function sessionContext(request: Request): SessionContext {
  return { userAgent: request.headers['user-agent'], ipAddress: request.ip };
}
