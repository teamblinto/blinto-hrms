import type { Actor } from '@repo/domain';
import type {
  AttendanceDay,
  CorrectionRow,
  IsoDate,
  LeaveRequestItem,
  OfficeTime,
} from '@repo/types';

import type { LeaveInbox, RuleChangeNews } from '../leave/leave-query.service';

/**
 * The §5.2 read services Notifications depends on, as DI tokens. WP3's `AttendanceQueryService`
 * and WP4's `LeaveQueryService` satisfy them; `notifications.module.ts` binds them.
 */
export abstract class AttendanceQueries {
  abstract todayFor(userId: string): Promise<AttendanceDay>;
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
  abstract myRecentRequests(userId: string, sinceDays: number): Promise<LeaveRequestItem[]>;
  abstract recentRuleChanges(sinceDays: number): Promise<RuleChangeNews[]>;
  abstract inbox(actor: Actor, sinceDays: number): Promise<LeaveInbox>;
}
