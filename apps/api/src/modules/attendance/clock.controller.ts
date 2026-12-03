import { Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { TodayStatus } from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { ClockService } from './clock.service';

@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class ClockController {
  constructor(private readonly clock: ClockService) {}

  @Post('clock-in')
  @ApiOperation({ summary: 'Clock in now (server time)' })
  clockIn(@CurrentUser() user: UserPrincipal): Promise<TodayStatus> {
    return this.clock.clockIn(actorOf(user));
  }

  @Post('clock-out')
  @ApiOperation({ summary: 'Clock out now (server time)' })
  clockOut(@CurrentUser() user: UserPrincipal): Promise<TodayStatus> {
    return this.clock.clockOut(actorOf(user));
  }

  @Get('today')
  @ApiOperation({ summary: "The caller's status today" })
  today(@CurrentUser() user: UserPrincipal): Promise<TodayStatus> {
    return this.clock.today(actorOf(user));
  }
}
