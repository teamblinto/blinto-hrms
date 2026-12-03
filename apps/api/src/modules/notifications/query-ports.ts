import type { Actor } from '@repo/domain';
import type {
  AttendanceDay,
  CorrectionRow,
  EmploymentType,
  IsoDate,
  LeaveRequestItem,
  LeaveRuleChange,
  Minutes,
  OfficeTime,
  PersonRef,
} from '@repo/types';

/**
 * The §5.2 read services Notifications depends on, as DI tokens. WP3's `AttendanceQueryService`
 * and WP4's `LeaveQueryService` satisfy them; `notifications.module.ts` binds them.
 */
export abstract class AttendanceQueries {
  abstract todayFor(userId: string): Promise<AttendanceDay>;
  abstract clockEventsToday(): Promise<
    { person: PersonRef; inAt: Minutes | null; outAt: Minutes | null }[]
  >;
  abstract correctionsReviewableBy(actor: Actor): Promise<CorrectionRow[]>;
  abstract myDecidedCorrections(
    userId: string,
    sinceDays: number,
  ): Promise<{ id: string; date: IsoDate; status: 'APPROVED' | 'REJECTED'; appliedOn: IsoDate }[]>;
  abstract latestOfficeTimeChange(
    sinceDays: number,
  ): Promise<{ changeId: string; version: OfficeTime; startsOn: IsoDate; on: IsoDate } | null>;
  abstract officeTimeOn(date: IsoDate): Promise<OfficeTime>;
}

export abstract class LeaveQueries {
  abstract decidableBy(actor: Actor): Promise<LeaveRequestItem[]>;
  abstract reviewRequestsFor(actor: Actor): Promise<LeaveRequestItem[]>;
  abstract autoSickVisibleTo(actor: Actor, today: IsoDate): Promise<LeaveRequestItem[]>;
  abstract myRecentRequests(userId: string, sinceDays: number): Promise<LeaveRequestItem[]>;
  abstract recentRuleChanges(sinceDays: number): Promise<
    {
      version: number;
      on: IsoDate;
      lines: LeaveRuleChange[];
      employmentTypes: (EmploymentType | null)[];
    }[]
  >;
}
