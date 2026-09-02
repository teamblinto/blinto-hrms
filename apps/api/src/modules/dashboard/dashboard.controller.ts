import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { EmployeeDashboard, TeamDashboard } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { AttendanceService } from '../attendance/attendance.service';
import { LeaveService } from '../leave/leave.service';
import { Permission } from '../rbac/permission';
import { roleHasPermission } from '../rbac/role-permissions';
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
  async employee(@CurrentUser() user: RequestUser): Promise<EmployeeDashboard> {
    /*
     * Today's late arrivals are for whoever may read other people's attendance.
     *
     * That is `ATTENDANCE_READ_ANY`, held by HR and administrators -- the same capability
     * that guards the monthly late report, because this is the same information about the
     * same people for one day instead of thirty. `ATTENDANCE_BOARD`, which every employee
     * holds, deliberately does not carry it: the board says who is in right now, which is
     * how you find a colleague, while this names them and says how far past their threshold
     * each one arrived.
     *
     * Decided here rather than in the client, so the names never leave the server for
     * somebody who may not see them. A panel hidden by the interface alone is still a panel
     * anybody can read out of the response.
     */
    const seesLateArrivals = roleHasPermission(user.role, Permission.ATTENDANCE_READ_ANY);

    // Independent reads, so they run together rather than in sequence.
    const [today, balances, lastWorkingDays, workforce, lateToday] = await Promise.all([
      this.attendance.today(user.id),
      this.leave.balancesFor(user.id),
      this.attendance.recentWorkingDays(user.id),
      this.attendance.workforceStatus(),
      seesLateArrivals ? this.attendance.lateArrivalsToday() : null,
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
        this.users.countWorkforce(),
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
