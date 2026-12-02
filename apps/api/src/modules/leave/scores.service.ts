import { Injectable } from '@nestjs/common';
import { daysInside, policyBreaks, scoredRequests } from '@repo/domain';
import {
  type LeaveScore,
  type ScoreCriterionLine,
  SCORE_CRITERIA,
  type LeaveScoreCriterion,
} from '@repo/types';

import type { UserEntity } from '../../database/entities';
import { fullNameOf } from '../core/directory.service';
import { isActiveUser, WorldService } from './world.service';

const line = (
  criterion: LeaveScoreCriterion,
  count: number,
): ScoreCriterionLine<LeaveScoreCriterion> => ({
  criterion,
  calculatedDeduction: 0,
  deduction: 0,
  calculatedCount: count,
  count,
  pointsEach: 0,
  adjusted: false,
});

/** `GET /leave/scores` (frozen V1 shape, V2 values; SPEC §4.10). */
@Injectable()
export class ScoresService {
  constructor(private readonly worlds: WorldService) {}

  async scores(month?: string): Promise<LeaveScore[]> {
    const world = await this.worlds.load();
    const m = month ?? world.today.slice(0, 7);
    const first = `${m}-01`;
    const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0))
      .toISOString()
      .slice(0, 10);
    const people = [...world.users.values()].filter((u) => isActiveUser(u) && u.joinedOn <= last);

    return people
      .map((u) => this.score(world, u, m, first, last))
      .sort((a, b) => a.score - b.score || a.employee.fullName.localeCompare(b.employee.fullName));
  }

  private score(
    world: Awaited<ReturnType<WorldService['load']>>,
    u: UserEntity,
    month: string,
    first: string,
    last: string,
  ): LeaveScore {
    const requests = scoredRequests(world, u.id, `${month.slice(0, 4)}-01-01`, last);
    const broken = requests.filter((r) => !r.excused && policyBreaks(world, r).length > 0).length;
    const score = requests.length
      ? Math.round((100 * (requests.length - broken)) / requests.length)
      : 100;
    const [outOfPolicy, handover, unapproved] = SCORE_CRITERIA.LEAVE;

    return {
      employee: {
        id: u.id,
        employeeId: u.employeeId,
        employeeCode: u.employeeCode,
        firstName: u.firstName,
        lastName: u.lastName,
        fullName: fullNameOf(u),
        designation: u.jobTitle,
        department: u.department?.name ?? null,
        avatarUrl: null,
      },
      month,
      score,
      calculatedScore: score,
      adjusted: false,
      criteria: [line(outOfPolicy, broken), line(handover, 0), line(unapproved, 0)],
      outOfPolicyRequestCount: broken,
      missingHandoverCount: 0,
      unapprovedLeaveCount: 0,
      approvedDays: world.requests
        .filter((r) => r.userId === u.id && r.status === 'APPROVED')
        .reduce((n, r) => n + daysInside(r, first, last, world.holidays), 0),
    };
  }
}
