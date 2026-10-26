import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

import { NotificationCategory, NotificationType } from '../../database/enums';
import { Permission } from '../rbac/permission';
import { NotificationAudienceService } from './notification-audience.service';
import {
  type AnnouncementEvent,
  type AttendanceClockedEvent,
  type CompanyEventEvent,
  type EmployeeJoinedEvent,
  type SignupRequestedEvent,
  type HolidayDeclaredEvent,
  type LeaveSubmittedEvent,
  type LeaveCancellationDecidedEvent,
  type LeaveChangeAnsweredEvent,
  type LeaveChangeProposedEvent,
  type LeaveCancellationRequestedEvent,
  type LeaveCancelledEvent,
  type LeaveDecidedEvent,
  type LeaveRequestedEvent,
  NotificationEvent,
} from './notification-events';
import { NotificationStreamService } from './notification-stream.service';
import { OrganizationSettingsService } from '../settings/organization-settings.service';
import { NotificationsService } from './notifications.service';

/** `1 day` / `3 days`, so the wording reads naturally in a one-line notification. */
function days(count: number): string {
  return `${String(count)} ${count === 1 ? 'day' : 'days'}`;
}

/** `1 Jul` or `1 Jul – 7 Jul`, kept short enough for a bell row. */
function dateRange(startDate: string, endDate: string): string {
  const format = (value: string): string =>
    new Date(`${value}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  return startDate === endDate ? format(startDate) : `${format(startDate)} – ${format(endDate)}`;
}

/**
 * Turns domain events into notifications, and is the only place that decides who is told.
 *
 * Two rules run through everything here. A notification never widens who could already
 * see the underlying record -- leave goes to the people who can act on it, an announcement
 * to the audience already stored on it. And nobody is notified of their own action, with
 * one deliberate exception: clock-ins and clock-outs go to everyone including the person
 * who clocked, because that is the one case where your own entry is the record you most
 * want to see.
 */
@Injectable()
export class NotificationDispatcher {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly audience: NotificationAudienceService,
    private readonly stream: NotificationStreamService,
    private readonly settings: OrganizationSettingsService,
  ) {}

  /** An instant, as the office reads it. See {@link formatOfficeTime}. */
  private async officeTime(at: string): Promise<string> {
    return formatOfficeTime(at, await this.settings.timezone());
  }

  @OnEvent(NotificationEvent.LEAVE_REQUESTED)
  async onLeaveRequested(event: LeaveRequestedEvent): Promise<void> {
    // Whoever decides it -- HR and the administrators -- and the employee's manager, who is
    // told rather than asked. A colleague's leave request is not other employees' business,
    // and the requester gets their own receipt below. A team conflict is in the body so HR
    // sees the clash before opening the request.
    const conflict = event.teamConflict;

    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: NotificationType.LEAVE_REQUESTED,
      title: `${event.employeeName} requested ${days(event.requestedDays)} of ${event.leaveTypeName}`,
      body: conflict
        ? `${dateRange(event.startDate, event.endDate)} · Team conflict in ${conflict.teamName}: ${String(conflict.approvedCount)} approved, ${String(conflict.pendingCount)} pending on the same dates`
        : dateRange(event.startDate, event.endDate),
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: event.userId,
      recipientIds: await this.audience.leaveOverseers(event.userId),
    });
  }

  /**
   * The employee's receipt: filed, waiting for HR, and where the days are expected to come
   * from. Never worded as an approval, because nothing is approved until HR decides.
   */
  @OnEvent(NotificationEvent.LEAVE_SUBMITTED)
  async onLeaveSubmitted(event: LeaveSubmittedEvent): Promise<void> {
    const parts = [
      `${dateRange(event.startDate, event.endDate)} · Waiting for HR approval. Expected to come out of ${event.chargedLeaveTypeName}.`,
    ];

    if (event.teamConflict?.message) {
      parts.push(event.teamConflict.message);
    } else if (event.teamConflict && event.teamConflict.pendingCount > 0) {
      parts.push(
        `${String(event.teamConflict.pendingCount)} other request(s) from your team for the same dates are also waiting for HR.`,
      );
    }

    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: NotificationType.LEAVE_REQUESTED,
      title: `Your ${event.leaveTypeName} request (${days(event.requestedDays)}) was submitted`,
      body: parts.join(' ').slice(0, 500),
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: null,
      recipientIds: [event.userId],
    });
  }

  @OnEvent(NotificationEvent.LEAVE_CHANGE_PROPOSED)
  async onLeaveChangeProposed(event: LeaveChangeProposedEvent): Promise<void> {
    // A question for the employee, and for nobody else: it is their leave being moved or
    // called off, and nothing happens to it until they answer.
    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: NotificationType.LEAVE_REQUESTED,
      title:
        event.kind === 'CANCEL'
          ? `${event.proposerName} asked to cancel your ${event.leaveTypeName} on ${dateRange(event.startDate, event.endDate)}`
          : `${event.proposerName} suggested moving your ${event.leaveTypeName} to ${dateRange(event.startDate, event.endDate)}`,
      body: event.note ?? 'Open the request to accept or decline.',
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: event.proposerId,
      recipientIds: [event.userId],
    });
  }

  @OnEvent(NotificationEvent.LEAVE_CHANGE_ANSWERED)
  async onLeaveChangeAnswered(event: LeaveChangeAnsweredEvent): Promise<void> {
    if (!event.proposerId) {
      return;
    }

    // The answer belongs to whoever asked.
    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: event.accepted ? NotificationType.LEAVE_APPROVED : NotificationType.LEAVE_REJECTED,
      title:
        event.kind === 'CANCEL'
          ? event.accepted
            ? `${event.employeeName} agreed to cancel their ${event.leaveTypeName}`
            : `${event.employeeName} is keeping their ${event.leaveTypeName}`
          : event.accepted
            ? `${event.employeeName} accepted the new dates for their ${event.leaveTypeName}`
            : `${event.employeeName} declined moving their ${event.leaveTypeName}`,
      body: dateRange(event.startDate, event.endDate),
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: event.userId,
      recipientIds: [event.proposerId],
    });
  }

  @OnEvent(NotificationEvent.LEAVE_DECIDED)
  async onLeaveDecided(event: LeaveDecidedEvent): Promise<void> {
    // The outcome belongs to the person who asked, and to nobody else.
    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: event.approved ? NotificationType.LEAVE_APPROVED : NotificationType.LEAVE_REJECTED,
      title: `Your ${event.leaveTypeName} request was ${event.approved ? 'approved' : 'rejected'}`,
      body: [event.comment ?? dateRange(event.startDate, event.endDate), event.deductionNote]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 500),
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: event.reviewerId,
      recipientIds: [event.userId],
    });
  }

  @OnEvent(NotificationEvent.LEAVE_CANCELLED)
  async onLeaveCancelled(event: LeaveCancelledEvent): Promise<void> {
    /*
     * Everybody who was told it was asked for is told it is off: the manager, and HR and
     * the administrators, who read it but never act on it. A request they saw arrive and
     * then never heard of again would read as still standing.
     */
    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: NotificationType.LEAVE_CANCELLED,
      title: event.wasApproved
        ? `${event.employeeName} cancelled their ${event.leaveTypeName}`
        : `${event.employeeName} withdrew a ${event.leaveTypeName} request`,
      body: dateRange(event.startDate, event.endDate),
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: event.userId,
      recipientIds: await this.audience.leaveOverseers(event.userId),
    });
  }

  /**
   * Somebody wants approved leave undone.
   *
   * Typed as an ordinary leave request rather than as a cancellation of its own, because
   * that is what it is to a reviewer: an item in their queue awaiting a decision. The title
   * carries the difference, which is where a reader looks anyway.
   */
  @OnEvent(NotificationEvent.LEAVE_CANCELLATION_REQUESTED)
  async onLeaveCancellationRequested(event: LeaveCancellationRequestedEvent): Promise<void> {
    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: NotificationType.LEAVE_REQUESTED,
      title: `${event.employeeName} asked to cancel ${days(event.requestedDays)} of ${event.leaveTypeName}`,
      body: event.reason ?? dateRange(event.startDate, event.endDate),
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: event.userId,
      recipientIds: await this.audience.leaveApprovers(event.userId),
    });
  }

  @OnEvent(NotificationEvent.LEAVE_CANCELLATION_DECIDED)
  async onLeaveCancellationDecided(event: LeaveCancellationDecidedEvent): Promise<void> {
    // The outcome belongs to the person who asked. A refusal says so plainly: they are still
    // expected to take the days, which is the part they need to act on.
    await this.notifications.publish({
      category: NotificationCategory.LEAVE,
      type: event.approved ? NotificationType.LEAVE_CANCELLED : NotificationType.LEAVE_REJECTED,
      title: event.approved
        ? `Your ${event.leaveTypeName} was cancelled and the days returned`
        : `Your request to cancel ${event.leaveTypeName} was declined`,
      body: event.comment ?? dateRange(event.startDate, event.endDate),
      entityType: 'leave_request',
      entityId: event.requestId,
      actorUserId: event.reviewerId,
      recipientIds: [event.userId],
    });
  }

  @OnEvent(NotificationEvent.ANNOUNCEMENT_PUBLISHED)
  async onAnnouncementPublished(event: AnnouncementEvent): Promise<void> {
    await this.notifications.publish({
      category: NotificationCategory.ANNOUNCEMENT,
      type: NotificationType.ANNOUNCEMENT_PUBLISHED,
      title: event.title,
      body: event.summary,
      entityType: 'announcement',
      entityId: event.announcementId,
      actorUserId: event.actorUserId,
      // Exactly the audience the announcement itself declares.
      recipientIds: await this.audience.forScope(
        event.audienceScope,
        event.departmentId,
        event.actorUserId,
      ),
    });
  }

  @OnEvent(NotificationEvent.ANNOUNCEMENT_SCHEDULED)
  async onAnnouncementScheduled(event: AnnouncementEvent): Promise<void> {
    // Managers only, and for a reason: an employee cannot open an announcement that has
    // not been released, so telling them one is coming would be a notification whose
    // target opens nothing. They hear about it on the day, when it exists for them.
    await this.notifications.publish({
      category: NotificationCategory.ANNOUNCEMENT,
      type: NotificationType.ANNOUNCEMENT_SCHEDULED,
      title: `Scheduled: ${event.title}`,
      body: event.publishAt
        ? `Goes out ${new Date(event.publishAt).toLocaleString('en-GB', {
            day: 'numeric',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          })}`
        : null,
      entityType: 'announcement',
      entityId: event.announcementId,
      actorUserId: event.actorUserId,
      recipientIds: await this.audience.holders(Permission.ANNOUNCEMENT_MANAGE, event.actorUserId),
    });
  }

  @OnEvent(NotificationEvent.EVENT_CREATED)
  async onEventCreated(event: CompanyEventEvent): Promise<void> {
    await this.notifications.publish({
      category: NotificationCategory.CALENDAR,
      type: NotificationType.EVENT_CREATED,
      title: event.title,
      body: `On ${dateRange(event.startDate, event.startDate)}`,
      entityType: 'company_event',
      entityId: event.eventId,
      actorUserId: event.actorUserId,
      recipientIds: await this.audience.forScope(
        event.visibilityScope,
        event.departmentId,
        event.actorUserId,
      ),
    });
  }

  @OnEvent(NotificationEvent.EVENT_CANCELLED)
  async onEventCancelled(event: CompanyEventEvent): Promise<void> {
    await this.notifications.publish({
      category: NotificationCategory.CALENDAR,
      type: NotificationType.EVENT_CANCELLED,
      title: `Cancelled: ${event.title}`,
      body: null,
      entityType: 'company_event',
      entityId: event.eventId,
      actorUserId: event.actorUserId,
      recipientIds: await this.audience.forScope(
        event.visibilityScope,
        event.departmentId,
        event.actorUserId,
      ),
    });
  }

  @OnEvent(NotificationEvent.HOLIDAY_DECLARED)
  async onHolidayDeclared(event: HolidayDeclaredEvent): Promise<void> {
    // Everyone: a holiday changes how leave is counted for the whole organisation.
    await this.notifications.publish({
      category: NotificationCategory.CALENDAR,
      type: NotificationType.HOLIDAY_DECLARED,
      title: `Holiday declared: ${event.name}`,
      body: dateRange(event.holidayDate, event.holidayDate),
      entityType: 'holiday',
      entityId: event.holidayId,
      actorUserId: event.actorUserId,
      recipientIds: await this.audience.everyone(event.actorUserId),
    });
  }

  @OnEvent(NotificationEvent.ATTENDANCE_CLOCKED)
  async onAttendanceClocked(event: AttendanceClockedEvent): Promise<void> {
    const time = await this.officeTime(event.at);

    // Pushed first and never stored: the workforce board shows current state, so this
    // redraws it and is then gone. It is what lets clock-ins reach everyone without
    // accumulating rows.
    this.stream.publishPresence({
      userId: event.userId,
      employeeName: event.employeeName,
      direction: event.direction,
      at: event.at,
      status: event.status ?? null,
    });

    // The stored copy. Unlike everything else here the actor is *included*, because your
    // own clock-in is the entry you are most likely to want to check.
    await this.notifications.publish({
      category: NotificationCategory.ATTENDANCE,
      type: event.direction === 'IN' ? NotificationType.CLOCKED_IN : NotificationType.CLOCKED_OUT,
      title: `${event.employeeName} clocked ${event.direction === 'IN' ? 'in' : 'out'} at ${time}`,
      body: event.status ?? null,
      entityType: 'attendance',
      entityId: event.userId,
      actorUserId: event.userId,
      recipientIds: await this.audience.everyone(),
    });

    if (event.direction === 'IN' && event.status === 'LATE') {
      // The only part of attendance anybody has to act on, so managers get it separately
      // from the general feed -- and not twice if the late arrival is a manager.
      await this.notifications.publish({
        category: NotificationCategory.ATTENDANCE,
        type: NotificationType.ARRIVED_LATE,
        title: `${event.employeeName} arrived late`,
        body: `Clocked in at ${time}`,
        entityType: 'attendance',
        entityId: event.userId,
        actorUserId: event.userId,
        recipientIds: await this.audience.holders(Permission.ATTENDANCE_LATE_REPORT, event.userId),
      });
    }
  }

  @OnEvent(NotificationEvent.SIGNUP_REQUESTED)
  async onSignupRequested(event: SignupRequestedEvent): Promise<void> {
    await this.notifications.publish({
      category: NotificationCategory.WORKFORCE,
      type: NotificationType.SIGNUP_REQUESTED,
      title: `${event.fullName} is waiting for approval`,
      body: event.email,
      entityType: 'user',
      entityId: event.userId,
      // No actor: a pending row is not somebody whose profile can be opened, and it is
      // deleted outright on rejection, which would leave the reference dangling.
      actorUserId: null,
      recipientIds: await this.audience.holders(Permission.SIGNUP_APPROVE),
    });
  }

  @OnEvent(NotificationEvent.EMPLOYEE_JOINED)
  async onEmployeeJoined(event: EmployeeJoinedEvent): Promise<void> {
    await this.notifications.publish({
      category: NotificationCategory.WORKFORCE,
      type: NotificationType.EMPLOYEE_JOINED,
      title: `${event.employeeName} joined`,
      body: event.employeeId,
      entityType: 'user',
      entityId: event.userId,
      actorUserId: event.userId,
      recipientIds: await this.audience.holders(Permission.SIGNUP_APPROVE, event.userId),
    });
  }
}

/**
 * An instant as a wall-clock time in a named timezone: `2026-08-24T04:01:00Z` in
 * `Asia/Dhaka` is `10:01 AM`.
 *
 * The timezone is a required argument, and that is the whole point. This was
 * `toLocaleTimeString` with no timezone at all, which silently uses the one belonging to
 * the *process* -- UTC in a container -- so a 10:01 arrival in Dhaka was announced to the
 * entire company as "04:00". A default parameter would leave the same trap open, so there
 * is none: a caller has to say which office it is talking about.
 *
 * Twelve-hour with a meridiem, matching the rest of the interface. The old form did not say
 * which half of the day it meant even on the occasions the hour was right.
 *
 * The result is baked into a notification title and stored, so it is the reading at the
 * moment the event happened and never re-renders. That is deliberate for an audit-shaped
 * feed, and it does mean titles written before this fix keep their wrong times.
 */
export function formatOfficeTime(at: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(at));

  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';

  /*
   * Assembled from parts rather than tidied up afterwards.
   *
   * `format()` would give "10:32 AM", and the two things wrong with that in the middle of
   * a sentence are the shouting and the line break -- a title ending "clocked in at" with
   * the time alone underneath. Lower case matches how every other screen writes a time,
   * and the joiner is a non-breaking space so the clock and the meridiem stay together.
   *
   * String surgery on the formatted result would be the obvious shortcut and a trap: what
   * ICU puts before the meridiem in `en-US` is a narrow no-break space, not the plain space
   * a `.replace(' AM', …)` looks for, and which one appears depends on the ICU build.
   */
  return `${part('hour')}:${part('minute')}\u00a0${part('dayPeriod').toLowerCase()}`;
}
