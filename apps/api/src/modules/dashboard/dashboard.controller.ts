import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { EmployeeDashboard, TeamDashboard } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { AttendanceService } from '../attendance/attendance.service';
import { LeaveService } from '../leave/leave.service';
import { Permission } from '../rbac/permission';
import { UsersService } from '../users/users.service';

/**
 * Read models assembled server-side.
 *
 * The dashboard and Team Operations screens each show four or five cards drawn from
 * different tables. Composing them here means one request paints a screen, and the
 * client never has to know which pieces make it up or how to combine them.
 *
 * Nothing is cached or stored: every number is computed from the underlying rows, which
 * is why there is no counter anywhere in the schema.
 */
@ApiTags('dashboard')
@Controller({ path: 'dashboard', version: '1' })
export class DashboardController {
  constructor(
    private readonly attendance: AttendanceService,
    private readonly leave: LeaveService,
    private readonly users: UsersService,
  ) {}

  @Get('me')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiOperation({ summary: 'Everything the employee dashboard renders' })
  @ApiOkResponse({ description: "Today's status, balances, recent days, and the workforce board." })
  async employee(@CurrentUser('id') userId: string): Promise<EmployeeDashboard> {
    // Independent reads, so they run together rather than in sequence.
    const [today, balances, lastWorkingDays, workforce, lateToday] = await Promise.all([
      this.attendance.today(userId),
      this.leave.balancesFor(userId),
      this.attendance.recentWorkingDays(userId),
      this.attendance.workforceStatus(),
      this.attendance.lateArrivalsToday(),
    ]);

    return { today, balances, lastWorkingDays, workforce, lateToday };
  }

  @Get('team')
  @Permissions(Permission.LEAVE_APPROVE)
  @ApiOperation({ summary: 'The Team Operations overview (HR and Admin)' })
  async team(@CurrentUser('id') reviewerUserId: string): Promise<TeamDashboard> {
    const [workforce, pendingLeaveRequests, headCount, pendingLeaves, lateToday] =
      await Promise.all([
        this.attendance.workforceStatus(),
        // Both scoped to the viewer, so the queue and the metric above it agree, and neither
        // offers a decision on the viewer's own request that the server would refuse.
        this.leave.pending(reviewerUserId),
        this.users.countActive(),
        this.leave.countPending(reviewerUserId),
        this.attendance.lateArrivalsToday(),
      ]);

    return {
      metrics: { headCount, presentToday: workforce.presentCount, pendingLeaves },
      pendingLeaveRequests,
      workforce,
      lateToday,
    };
  }
}
