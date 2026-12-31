import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { addDays, canManage, isOff } from '@repo/domain';
import type { IsoDate, NavCounts, NotificationsResponse } from '@repo/types';
import { Repository } from 'typeorm';

import { businessDate } from '../../common/time/business-date';
import type { UserPrincipal } from '../../common/types/request-user';
import {
  DepartmentEntity,
  DepartmentLeadChangeEntity,
  EmploymentTypeChangeEntity,
} from '../../database/entities';
import { AnnouncementsService } from '../announcements/announcements.service';
import { LateService } from '../attendance/late.service';
import { OnboardingService } from '../onboarding/onboarding.service';
import { CalendarService } from '../calendar/calendar.service';
import { ApprovedLeaveReader } from '../core/approved-leave.reader';
import { DirectoryService, fullNameOf, personRef } from '../core/directory.service';
import { HolidaysService } from '../core/holidays.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { buildNotifications, type NotificationInput } from './notification-items';
import { AttendanceQueries, LeaveQueries } from './query-ports';
import { ReadsService } from './reads.service';

const RECENT_DAYS = 60;
const OLD_DAYS = 14;
const EVERYONE = '9999-12-31'; // activeStaff(EVERYONE) = all active staff, whatever the joining date

/** Notifications derived per caller on every request (SPEC §7.14) and nav badge counts. */
@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(DepartmentLeadChangeEntity)
    private readonly leadChanges: Repository<DepartmentLeadChangeEntity>,
    @InjectRepository(EmploymentTypeChangeEntity)
    private readonly employmentChanges: Repository<EmploymentTypeChangeEntity>,
    @InjectRepository(DepartmentEntity) private readonly departments: Repository<DepartmentEntity>,
    private readonly directory: DirectoryService,
    private readonly holidays: HolidaysService,
    private readonly approvedLeave: ApprovedLeaveReader,
    private readonly calendar: CalendarService,
    private readonly settings: OrganizationSettingsService,
    private readonly reads: ReadsService,
    private readonly late: LateService,
    private readonly announcements: AnnouncementsService,
    private readonly onboarding: OnboardingService,
    // Bound to WP3/WP4's §5.2 services in notifications.module.ts.
    @Inject(AttendanceQueries) private readonly attendance: AttendanceQueries,
    @Inject(LeaveQueries) private readonly leave: LeaveQueries,
  ) {}

  async feed(me: UserPrincipal): Promise<NotificationsResponse> {
    const items = buildNotifications(await this.load(me));
    const chosen = await this.reads.states(
      me.id,
      items.map((item) => item.key),
    );
    const old = Date.parse(addDays(await this.settings.today(), -OLD_DAYS));

    // Older information starts as read, so a new Inbox is not full of it (inbox.js `isRead`).
    for (const item of items)
      item.read = chosen.get(item.key) ?? (item.kind === 'info' && Date.parse(item.when) < old);

    return {
      items,
      unread: items.filter((item) => !item.read).length,
      actionCount: items.filter((item) => item.kind === 'action').length,
    };
  }

  /** Marks the caller's current items read or unread; keys that are not current are ignored. */
  async mark(me: UserPrincipal, keys: string[], read: boolean): Promise<void> {
    const current = new Set(buildNotifications(await this.load(me)).map((item) => item.key));
    await this.reads.mark(
      me.id,
      [...new Set(keys)].filter((key) => current.has(key)),
      read,
    );
  }

  /** app.js:31 badge counts (§7.14). */
  async navCounts(me: UserPrincipal): Promise<NavCounts> {
    const manage = canManage(me);
    const [decidable, reviews, corrections, warnings, onboarding] = await Promise.all([
      this.leave.decidableBy(me),
      manage ? this.leave.reviewRequestsFor(me) : [],
      manage ? this.attendance.correctionsReviewableBy(me) : [],
      this.late.toDecide(me),
      this.onboarding.navCount(me),
    ]);

    return {
      onboarding,
      team: decidable.length + reviews.length,
      teamattendance: corrections.length + warnings.length,
    };
  }

  private async load(me: UserPrincipal): Promise<NotificationInput> {
    const today = await this.settings.today();
    const timezone = await this.settings.timezone();
    const since = addDays(today, -RECENT_DAYS);
    const recent = (at: Date) => businessDate(timezone, at) >= since;
    const a = this.attendance;
    const l = this.leave;

    const [staff, clockInBy, events, leadChange, employmentChange] = await Promise.all([
      this.directory.activeStaff(EVERYONE),
      this.clockInBy(me, today),
      this.calendar.eventsStartingSoon(me, today),
      this.leadChange(me.id, recent),
      this.employmentChange(me.id, recent),
    ]);
    const [decidable, reviews, corrections, myRequests, ruleChanges, leave] = await Promise.all([
      l.decidableBy(me),
      l.reviewRequestsFor(me),
      a.correctionsReviewableBy(me),
      l.myRecentRequests(me.id, RECENT_DAYS),
      l.recentRuleChanges(RECENT_DAYS),
      l.inbox(me, RECENT_DAYS),
    ]);
    const [myCorrections, officeTimeChange, late, announcements, onboarding] = await Promise.all([
      a.myDecidedCorrections(me.id, RECENT_DAYS),
      a.latestOfficeTimeChange(RECENT_DAYS),
      this.late.inbox(me),
      this.announcements.visibleTo(me, RECENT_DAYS),
      this.onboarding.inbox(me),
    ]);

    return {
      me,
      today,
      activeIds: new Set(staff.map((user) => user.id)),
      clockInBy,
      decidable,
      reviews,
      corrections,
      trials: staff
        .filter((user) => user.employmentType !== 'FULL_TIME' && user.joinedOn <= today)
        .map(personRef),
      myRequests,
      myCorrections,
      ruleChanges,
      leave,
      late,
      announcements,
      onboarding,
      officeTimeChange,
      leadChange,
      employmentChange,
      events,
    };
  }

  /** Office start when today is a working day, I have not clocked in and I am not off this morning. */
  private async clockInBy(me: UserPrincipal, today: IsoDate): Promise<number | null> {
    if (me.isSystemAccount) return null;
    if (isOff(today, await this.holidays.lookup(today, today))) return null;

    const self = await this.directory.findActive(me.id);
    if (!self || self.joinedOn > today) return null;

    const onLeave = (await this.approvedLeave.approvedLeaveBetween(today, today)).some(
      (leave) => leave.userId === me.id && leave.half !== 'PM',
    );
    if (onLeave || (await this.attendance.todayFor(me.id)).clockIn !== null) return null;

    return (await this.attendance.officeTimeOn(today)).start;
  }

  /** "You now lead …": my latest recent assignment to a department I still lead. */
  private async leadChange(userId: string, recent: (at: Date) => boolean) {
    const change = await this.leadChanges.findOne({
      where: { newLeadId: userId },
      order: { changedAt: 'DESC' },
    });
    if (!change || !recent(change.changedAt)) return null;

    const department = await this.departments.findOne({
      where: { id: change.departmentId, leadUserId: userId, isActive: true },
    });
    if (!department) return null;

    return {
      changeId: change.id,
      departmentName: department.name,
      byName: await this.nameOf(change.changedById),
      on: businessDate(await this.settings.timezone(), change.changedAt),
    };
  }

  /** "You are now …": my latest recent employment type change. */
  private async employmentChange(userId: string, recent: (at: Date) => boolean) {
    const change = await this.employmentChanges.findOne({
      where: { userId },
      order: { changedAt: 'DESC' },
    });
    if (!change || !recent(change.changedAt)) return null;

    return {
      changeId: change.id,
      toType: change.toType,
      byName: await this.nameOf(change.changedById),
      on: businessDate(await this.settings.timezone(), change.changedAt),
    };
  }

  private async nameOf(userId: string | null): Promise<string | null> {
    if (!userId) return null;
    const user = (await this.directory.usersById([userId])).get(userId);
    return user ? fullNameOf(user) : null;
  }
}
