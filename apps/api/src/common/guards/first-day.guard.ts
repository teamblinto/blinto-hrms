import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { ALLOW_FIRST_DAY_KEY } from '../decorators/allow-first-day.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Keeps the HRMS closed for a new employee until they saved their information and finished their
 * first day items (`gateFor`, sop.js). The web shows only those two pages; this makes the API
 * refuse the rest as well. Runs after `JwtAuthGuard`.
 */
@Injectable()
export class FirstDayGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, targets)) return true;
    const user = context.switchToHttp().getRequest<Request>().user;
    if (user?.kind !== 'user' || !user.firstDayLock) return true;
    if (this.reflector.getAllAndOverride<boolean | undefined>(ALLOW_FIRST_DAY_KEY, targets))
      return true;

    throw new ForbiddenException({
      code: 'FIRST_DAY_LOCK',
      message: 'Finish your first day items before using the other pages.',
    });
  }
}
