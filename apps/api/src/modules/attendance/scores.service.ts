import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { integrationCounts, officeTimeOn } from '@repo/domain';
import type { AttendanceScore, MonthKey, PersonSummary } from '@repo/types';
import { LessThanOrEqual, Repository } from 'typeorm';

import { UserEntity } from '../../database/entities';
import { legalNameOf } from '../core/directory.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { monthBounds } from './awards.service';
import { DayRecordsService } from './day-records.service';
import { OfficeTimeService } from './office-time.service';

const summaryOf = (u: UserEntity): PersonSummary => ({
  id: u.id,
  employeeId: u.employeeId,
  employeeCode: u.employeeCode,
  firstName: u.firstName,
  lastName: u.lastName,
  fullName: legalNameOf(u),
  designation: u.jobTitle,
  department: u.department?.name ?? null,
  avatarUrl: null,
});

/** The frozen `GET /attendance/scores` integration with V2 values (SPEC §4.10). */
@Injectable()
export class ScoresService {
  constructor(
    @InjectRepository(UserEntity) private readonly users: Repository<UserEntity>,
    private readonly settings: OrganizationSettingsService,
    private readonly dayRecords: DayRecordsService,
    private readonly officeTime: OfficeTimeService,
  ) {}

  async scores(requested?: MonthKey): Promise<AttendanceScore[]> {
    const today = await this.settings.today();
    const month = requested ?? today.slice(0, 7);
    const { first, last } = monthBounds(month);
    const until = last < today ? last : today;
    const people = await this.users.find({
      where: { status: 'ACTIVE', isSystemAccount: false, joinedOn: LessThanOrEqual(last) },
      relations: { department: true },
    });
    const load = until >= first ? await this.dayRecords.load(people, first, until, null) : null;
    const versions = load?.versions ?? (await this.officeTime.versions());
    const fallback = officeTimeOn(versions, until).monthlyLateLimit;

    return people
      .map((u): AttendanceScore => {
        const countedFrom = u.joinedOn > first ? u.joinedOn : first;
        const days = (load?.people.get(u.id)?.records ?? []).filter(
          (r) => r.working && r.date >= countedFrom && r.date <= until,
        );
        // The limit of the office time on the last counted day.
        const free = days.at(-1)?.officeTime.monthlyLateLimit ?? fallback;
        const c = integrationCounts(days, today, free);
        const line = <C extends 'EXCESS_LATE' | 'UNAUTHORIZED_ABSENCE'>(
          criterion: C,
          count: number,
        ) => ({
          criterion,
          calculatedDeduction: 0,
          deduction: 0,
          calculatedCount: count,
          count,
          pointsEach: 0,
          adjusted: false,
        });

        return {
          employee: summaryOf(u),
          month,
          score: c.score,
          calculatedScore: c.score,
          adjusted: false,
          criteria: [
            line('EXCESS_LATE', c.excessLateCount),
            line('UNAUTHORIZED_ABSENCE', c.unauthorizedAbsenceCount),
          ],
          lateCount: c.lateCount,
          excessLateCount: c.excessLateCount,
          unauthorizedAbsenceCount: c.unauthorizedAbsenceCount,
          freeLateAllowance: free,
          countedFrom,
        };
      })
      .sort((a, b) => a.score - b.score || a.employee.fullName.localeCompare(b.employee.fullName));
  }
}
