import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AttendanceDay, LeaveScore } from '@repo/types';
import { SCORE_CRITERIA } from '@repo/types';
import { Between, In, Repository } from 'typeorm';

import { businessDate } from '../../common/time/business-date';
import { LeaveRequestEntity } from '../../database/entities';
import { LeavePolicyVerdict, LeaveRequestStatus } from '../../database/enums';
import { monthOf, monthRange } from '../attendance/attendance-score';
import { AttendanceService } from '../attendance/attendance.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { toPersonSummary } from '../users/user.mapper';
import { UsersService } from '../users/users.service';
import { ScoreAdjustmentLookup } from '../score-adjustments/score-adjustment-lookup.service';
import {
  applyAdjustments,
  countOf,
  type DeductionOverrides,
  NO_OVERRIDES,
} from '../score-adjustments/score-breakdown';
import {
  countLeaveMonth,
  leaveCriteria,
  MINIMUM_SCORE,
  type ScorableLeave,
  STARTING_SCORE,
} from './leave-score';
import { hasDistinctManager } from './handover-state';

/**
 * The leave score: how a month's leave was asked for and handed over, out of 100.
 *
 * Derived on every request rather than stored, like the attendance score and for the same
 * reasons. A manager confirming a handover a week late changes the figure the moment they
 * do, and nothing has to run at the turn of the month: the score is a question about a
 * month, so asking about the next one is the whole of the reset.
 *
 * A leave belongs to the month its first day falls in. One month, not every month it
 * touches -- a week spanning the 28th to the 2nd is one leave, filed once and handed over
 * once, and charging its late filing to both September and October would count one act
 * twice.
 */
@Injectable()
export class LeaveScoreService {
  constructor(
    @InjectRepository(LeaveRequestEntity)
    private readonly requests: Repository<LeaveRequestEntity>,
    private readonly attendance: AttendanceService,
    private readonly users: UsersService,
    private readonly settings: OrganizationSettingsService,
    private readonly adjustments: ScoreAdjustmentLookup,
  ) {}

  async scoreFor(userId: string, month?: string): Promise<LeaveScore> {
    const target = month ?? monthOf(businessDate(await this.settings.timezone()));
    const [user, byUser, overrides] = await Promise.all([
      this.users.getById(userId),
      this.leavesStarting(target, [userId]),
      this.adjustments.overridesForOne('LEAVE', target, userId),
    ]);

    return this.score(toPersonSummary(user), target, byUser.get(userId) ?? [], overrides);
  }

  /**
   * Everybody's, worst first, for the same reason the attendance list is: a list of scores is
   * read to find the people who need a conversation.
   */
  async scoresFor(month?: string): Promise<LeaveScore[]> {
    const target = month ?? monthOf(businessDate(await this.settings.timezone()));
    const employees = await this.users.findWorkforce();
    const ids = employees.map((employee) => employee.id);
    const [byUser, overrides] = await Promise.all([
      this.leavesStarting(target, ids),
      this.adjustments.overridesFor('LEAVE', target, ids),
    ]);

    const scores = await Promise.all(
      employees.map((employee) =>
        this.score(
          toPersonSummary(employee),
          target,
          byUser.get(employee.id) ?? [],
          overrides.get(employee.id) ?? NO_OVERRIDES,
        ),
      ),
    );

    return scores.sort(
      (left, right) =>
        left.score - right.score || left.employee.fullName.localeCompare(right.employee.fullName),
    );
  }

  /** One person's leaves for the month, reduced to what the arithmetic needs. */
  private async score(
    employee: LeaveScore['employee'],
    month: string,
    leaves: LeaveRequestEntity[],
    overrides: DeductionOverrides,
  ): Promise<LeaveScore> {
    const taken = await this.takenWithoutApproval(employee.id, leaves);

    const scorable: ScorableLeave[] = leaves.map((leave) => ({
      outOfPolicy: leave.policyVerdict === LeavePolicyVerdict.OUT_OF_POLICY,
      // The same rule the request itself publishes: no question, and so no deduction, for
      // a type that needs no handover, leave never approved, or somebody with no manager.
      handoverDone:
        leave.status === LeaveRequestStatus.APPROVED &&
        leave.leaveType.requiresHandover &&
        hasDistinctManager(leave)
          ? leave.handoverDone
          : null,
      takenWithoutApproval: taken.has(leave.id),
    }));

    const counts = countLeaveMonth(scorable);
    // `score` after any administrator override; `calculatedScore` the calculation alone.
    const breakdown = applyAdjustments(SCORE_CRITERIA.LEAVE, leaveCriteria(counts), overrides, {
      starting: STARTING_SCORE,
      minimum: MINIMUM_SCORE,
    });

    return {
      employee,
      month,
      ...breakdown,
      // The counts are after any correction too, so the card agrees with the score.
      outOfPolicyRequestCount: countOf(breakdown, 'OUT_OF_POLICY_REQUEST'),
      missingHandoverCount: countOf(breakdown, 'MISSING_HANDOVER'),
      unapprovedLeaveCount: countOf(breakdown, 'UNAPPROVED_LEAVE'),
      approvedDays: leaves
        .filter((leave) => leave.status === LeaveRequestStatus.APPROVED)
        .reduce((total, leave) => total + Number(leave.requestedDays), 0),
    };
  }

  /**
   * Every submitted request whose first day is in the month, grouped by employee.
   *
   * Drafts are left out because they were never filed: a draft has no verdict and no
   * approval, so there is nothing on it to score. One query for the whole workforce rather
   * than one per person, which is what keeps the everyone-view to two round trips.
   */
  private async leavesStarting(
    month: string,
    userIds: string[],
  ): Promise<Map<string, LeaveRequestEntity[]>> {
    const { from, to } = monthRange(month);
    const byUser = new Map<string, LeaveRequestEntity[]>();

    if (userIds.length === 0) {
      return byUser;
    }

    const rows = await this.requests.find({
      where: {
        userId: In(userIds),
        startDate: Between(from, to),
        status: In([
          LeaveRequestStatus.PENDING,
          LeaveRequestStatus.APPROVED,
          LeaveRequestStatus.REJECTED,
          LeaveRequestStatus.CANCELLED,
        ]),
      },
      relations: { leaveType: true, days: true, user: true },
    });

    for (const row of rows) {
      // A cancelled draft was never filed, and the verdict says so; a cancelled request that
      // had been filed late was still filed late. Leave filed before the policy existed is
      // outside the score altogether: nobody was told the rules it would be scored on.
      if (row.appliedAt === null || row.policyExempt) {
        continue;
      }

      byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), row]);
    }

    return byUser;
  }

  /**
   * Which of these leaves were refused and taken anyway.
   *
   * Read from the attendance series rather than from the request, because the request only
   * says what was asked for. "Taken anyway" is a fact about the days: a refused leave whose
   * working days show as unexcused absences in the attendance record is one the employee
   * took without approval. A refusal they respected by turning up costs nothing.
   *
   * One series for the span of all the refused leaves rather than one per leave, and none
   * at all when nothing was refused, which is nearly every month.
   */
  private async takenWithoutApproval(
    userId: string,
    leaves: LeaveRequestEntity[],
  ): Promise<Set<string>> {
    const refused = leaves.filter((leave) => leave.status === LeaveRequestStatus.REJECTED);

    if (refused.length === 0) {
      return new Set();
    }

    const from = refused.map((leave) => leave.startDate).sort()[0] ?? '';
    const to =
      refused
        .map((leave) => leave.endDate)
        .sort()
        .at(-1) ?? '';
    const absences = new Set(
      (await this.attendance.history(userId, from, to))
        .filter((day: AttendanceDay) => day.attendanceStatus === 'ABSENT')
        .map((day) => day.attendanceDate),
    );

    return new Set(
      refused
        .filter((leave) =>
          leave.days.some((day) => Number(day.dayFraction) > 0 && absences.has(day.leaveDate)),
        )
        .map((leave) => leave.id),
    );
  }
}
