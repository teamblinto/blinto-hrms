import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { EmployeeDashboard, TeamDashboard } from '@repo/types';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import type { RequestUser } from '../../common/types/request-user';
import { AttendanceService } from '../attendance/attendance.service';
import { LeaveService } from '../leave/leave.service';
import { hasPermission, Permission } from '../rbac/permission';
import { UsersService } from '../users/users.service';
import { QuotesService } from './quotes.service';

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
    private readonly quotes: QuotesService,
  ) {}

  @Get('me')
  @Permissions(Permission.ATTENDANCE_SELF)
  @ApiOperation({ summary: 'Everything the employee dashboard renders' })
  @ApiOkResponse({ description: "Today's status, balances, recent days, and the workforce board." })
  async employee(@CurrentUser() user: RequestUser): Promise<EmployeeDashboard> {
    /*
     * Today's late arrivals are for whoever holds the late report.
     *
     * `ATTENDANCE_LATE_REPORT` is the same capability that guards the monthly report, because
     * this is the same information about the same people for one day instead of thirty.
     * `ATTENDANCE_BOARD`, which every employee holds, deliberately does not carry it: the
     * board says who is in right now, which is how you find a colleague, while this names
     * them and says how far past their threshold each one arrived.
     *
     * Decided here rather than in the client, so the names never leave the server for
     * somebody who may not see them. A panel hidden by the interface alone is still a panel
     * anybody can read out of the response.
     */
    const seesLateArrivals = hasPermission(user, Permission.ATTENDANCE_LATE_REPORT);

    // Independent reads, so they run together rather than in sequence.
    const [today, balances, lastWorkingDays, workforce, lateToday, quote] = await Promise.all([
      this.attendance.today(user.id),
      this.leave.balancesFor(user.id),
      this.attendance.recentWorkingDays(user.id),
      this.attendance.workforceStatus(),
      seesLateArrivals ? this.attendance.lateArrivalsToday() : null,
      this.quotes.today(),
    ]);

    return { today, balances, lastWorkingDays, workforce, lateToday, quote };
  }

  @Get('team')
  @Permissions(Permission.LEAVE_APPROVE_REPORTS)
  @ApiOperation({ summary: 'The Team Operations overview, for whoever decides on leave' })
  async team(@CurrentUser() user: RequestUser): Promise<TeamDashboard> {
    const [workforce, pendingLeaveRequests, headCount, pendingLeaves, lateToday] =
      await Promise.all([
        this.attendance.workforceStatus(),
        // Both scoped to the viewer, so the queue and the metric above it agree: a team lead
        // is counted and shown their own team, HR the whole organisation, and neither is
        // offered a decision on their own request that the server would refuse.
        this.leave.pending(user),
        this.users.countWorkforce(),
        this.leave.countPending(user),
        // Deciding on leave and seeing who was late are two switches, and somebody can hold
        // the first without the second. Same rule as the employee dashboard above.
        hasPermission(user, Permission.ATTENDANCE_LATE_REPORT)
          ? this.attendance.lateArrivalsToday()
          : null,
      ]);

    return {
      metrics: { headCount, presentToday: workforce.presentCount, pendingLeaves },
      pendingLeaveRequests,
      workforce,
      lateToday,
    };
  }
}
