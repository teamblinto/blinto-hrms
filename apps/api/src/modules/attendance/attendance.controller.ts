import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AttendanceMonth,
  ClockRow,
  LateFollowUp,
  RosterResponse,
  WhereaboutsRow,
} from '@repo/types';

import { actorOf } from '../../common/actor';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { UserPrincipal } from '../../common/types/request-user';
import { MonthQueryDto, RosterQueryDto } from './dto/attendance.dto';
import { MonthService } from './month.service';
import { TeamService } from './team.service';

@ApiTags('attendance')
@Controller({ path: 'attendance', version: '1' })
export class AttendanceController {
  constructor(
    private readonly months: MonthService,
    private readonly team: TeamService,
  ) {}

  @Get('users/:userId/month')
  @ApiOperation({ summary: "A person's attendance month (`me` allowed)" })
  month(
    @Param('userId') userId: string,
    @Query() query: MonthQueryDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<AttendanceMonth> {
    return this.months.month(actorOf(user), userId, query.month);
  }

  @Get('roster')
  @ApiOperation({ summary: 'Daily roster for Team attendance' })
  roster(
    @Query() query: RosterQueryDto,
    @CurrentUser() user: UserPrincipal,
  ): Promise<RosterResponse> {
    return this.team.roster(actorOf(user), query);
  }

  @Get('workforce')
  @ApiOperation({ summary: 'Workforce Status: whereabouts of colleagues, no times' })
  workforce(@CurrentUser() user: UserPrincipal): Promise<WhereaboutsRow[]> {
    return this.team.workforce(actorOf(user));
  }

  @Get('workforce/clock')
  @ApiOperation({ summary: 'Workforce clock in today (HR, Admin, Owner)' })
  workforceClock(@CurrentUser() user: UserPrincipal): Promise<ClockRow[]> {
    return this.team.workforceClock(actorOf(user));
  }

  @Get('late-follow-ups')
  @ApiOperation({ summary: 'People past the monthly late allowance' })
  lateFollowUps(@CurrentUser() user: UserPrincipal): Promise<LateFollowUp[]> {
    return this.team.lateFollowUps(actorOf(user));
  }
}
