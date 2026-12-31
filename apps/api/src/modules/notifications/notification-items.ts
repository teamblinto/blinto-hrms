import {
  type Actor,
  above,
  addDays,
  canApplyLeave,
  canManage,
  clock,
  dayLabel,
  finalBy,
  fmt,
  isWarningOpen,
  Period,
  range,
  typeLabel,
  warnFrom,
  wd,
} from '@repo/domain';
import type {
  CalendarEvent,
  CorrectionRow,
  EmploymentType,
  IsoDate,
  LeaveRequestItem,
  Minutes,
  NotificationItem,
  OfficeTime,
  PersonRef,
} from '@repo/types';

import type { LateInbox } from '../attendance/late.service';
import type { LeaveInbox, RuleChangeNews } from '../leave/leave-query.service';
import type { OnboardingInbox } from '../onboarding/onboarding.service';

/** Everything §7.14 needs, already loaded for one caller. */
export interface NotificationInput {
  me: Actor & { employmentType: EmploymentType };
  today: IsoDate;
  /** Ids of active, non-system staff; nobody else appears as a subject. */
  activeIds: ReadonlySet<string>;
  /** Office start when the "You have not clocked in" reminder applies, else null. */
  clockInBy: Minutes | null;
  decidable: LeaveRequestItem[];
  reviews: LeaveRequestItem[];
  corrections: CorrectionRow[];
  /** Active staff on a probation or internship. */
  trials: PersonRef[];
  myRequests: LeaveRequestItem[];
  myCorrections: {
    id: string;
    date: IsoDate;
    status: 'APPROVED' | 'REJECTED';
    appliedOn: IsoDate;
  }[];
  ruleChanges: RuleChangeNews[];
  leave: LeaveInbox;
  late: LateInbox;
  onboarding: OnboardingInbox;
  announcements: { id: string; title: string; text: string; on: IsoDate; canDelete: boolean }[];
  officeTimeChange: {
    changeId: string;
    version: OfficeTime;
    startsOn: IsoDate;
    on: IsoDate;
  } | null;
  leadChange: {
    changeId: string;
    departmentName: string;
    byName: string | null;
    on: IsoDate;
  } | null;
  employmentChange: {
    changeId: string;
    toType: EmploymentType;
    byName: string | null;
    on: IsoDate;
  } | null;
  events: CalendarEvent[];
}

/** time.js:10 */
export const shiftText = (t: OfficeTime): string =>
  `Shift ${clock(t.start)} to ${clock(t.end)}. Late after ${clock(t.start + t.graceMinutes)}.`;

const YOU_ARE_NOW: Record<EmploymentType, string> = {
  FULL_TIME: 'a full time employee',
  INTERN: 'an intern',
  PROBATION: 'on probation',
};

const TRIAL_NOTICE_DAYS = 14;
const WARNING_WORD = {
  ISSUED: 'issued',
  CONFIRMED: 'confirmed',
  WITHDRAWN: 'withdrawn',
  RESPONDED: 'answered',
  READ: 'read',
} as const;
const monthLong = (month: string): string => fmt(`${month}-01`, { month: 'long', year: 'numeric' });

/** What the approver wrote about a decided request. */
function decision(r: LeaveRequestItem): string {
  if (r.status !== 'APPROVED' && r.status !== 'REJECTED') return '';
  const note = r.finalNote ?? (r.status === 'REJECTED' ? r.managerNote : null);

  return note ? ` ${note}` : '';
}

/**
 * The caller's Inbox messages (port of `notes()`, topbar.js), all unread.
 * Keys are deterministic so read state survives across requests and devices.
 */
export function buildNotifications(input: NotificationInput): NotificationItem[] {
  const { me, today, activeIds } = input;
  const items: NotificationItem[] = [];
  const add = (
    key: string,
    kind: 'action' | 'info',
    icon: string,
    title: string,
    text: string,
    when: string,
    href: string,
    cta: string | null = null,
  ) => items.push({ key, kind, icon, title, text, when, href, cta, read: false });
  const active = <T extends { person: PersonRef }>(list: T[]) =>
    list.filter((x) => activeIds.has(x.person.id) && x.person.id !== me.id);
  const applied = (r: { appliedOn: IsoDate | null }) => (r.appliedOn ? fmt(r.appliedOn) : 'Today');
  const leaveText = (r: LeaveRequestItem) =>
    `${r.person.fullName}, ${typeLabel(r.typeName)}, ${range(r)}`;

  if (input.clockInBy !== null) {
    add(
      `clock:${today}`,
      'action',
      'clock',
      'You have not clocked in',
      `Clock in by ${clock(input.clockInBy)} to be on time.`,
      'Today',
      '/dashboard',
      'Go to dashboard',
    );
  }

  const { late, leave } = input;
  for (const d of late.mine.filter((x) => x.n > late.limit)) {
    if (d.n >= warnFrom(late.limit) && late.warnedThisMonth) continue;
    const over = d.n - late.limit;
    add(
      `late:${d.date}`,
      'info',
      'clock',
      over === 1 ? 'Late arrival reminder' : over === 2 ? 'Coaching notice' : 'Formal warning due',
      `${String(d.n)} late arrivals this month. Latest on ${wd(d.date)}.`,
      fmt(d.date),
      '/attendance',
    );
  }
  for (const t of late.team) {
    const toIssue = t.due && t.canWarn;
    add(
      `lt:${t.person.id}:${today.slice(0, 7)}:${String(t.count)}`,
      toIssue ? 'action' : 'info',
      'clock',
      toIssue ? 'Formal warning to issue' : 'Coaching notice',
      `${t.person.fullName}, ${String(t.count)} late arrivals this month.`,
      fmt(t.last),
      `/team-attendance/late/${t.person.id}`,
      toIssue ? 'Review' : null,
    );
  }
  // The employee hears about each decision, HR about each explanation.
  for (const w of late.myWarnings) {
    const last = [...w.events].reverse().find((e) => e.kind !== 'RESPONDED' && e.kind !== 'READ');
    if (!last) continue;
    const open = w.status === 'ISSUED';
    add(
      `w:${w.id}:${w.status}`,
      open || (!w.acknowledged && !isWarningOpen(w.status)) ? 'action' : 'info',
      'clock',
      `Attendance warning ${WARNING_WORD[last.kind]}`,
      last.text || `${dayLabel(w.lateDays)} late in ${monthLong(w.month)}.`,
      fmt(last.on),
      open ? `/attendance?d=warnreply&id=${w.id}` : '/attendance',
      open ? 'Respond' : null,
    );
  }
  for (const w of late.toDecide) {
    const last = w.events.at(-1);
    add(
      `wx:${w.id}`,
      'action',
      'clock',
      'Warning to decide',
      `${w.person.fullName} responded: ${last?.text ?? ''}`,
      last ? fmt(last.on) : 'Today',
      `/team-attendance/late/${w.person.id}`,
      'Decide',
    );
  }

  for (const x of leave.adjustments) {
    add(
      `adj:${x.id}`,
      'info',
      'calendar',
      `${typeLabel(x.name)} balance ${x.planned ? 'will change' : x.after > x.before ? 'increased' : 'decreased'}`,
      `Allocated days: ${String(x.before)} to ${String(x.after)}${x.later ? ` from ${fmt(x.startsOn)}` : ''}.${
        x.left !== null && !x.planned ? ` You have ${dayLabel(x.left)} left.` : ''
      } Reason: ${x.reason}`,
      fmt(x.on),
      '/leaves',
    );
  }
  for (const c of leave.categories) {
    add(
      `cat:${c.id}`,
      'info',
      'calendar',
      c.added
        ? `You can now use ${typeLabel(c.name).toLowerCase()}`
        : `${typeLabel(c.name)} removed`,
      c.added ? `${c.summary}. Added by ${c.byName}.` : 'You can no longer apply for it.',
      fmt(c.on),
      '/leaves',
    );
  }
  for (const x of leave.scheduled) {
    add(
      `plan:${x.id}`,
      'info',
      'document',
      `Leave rules change on ${fmt(x.startsOn)}`,
      `${x.text}.`,
      fmt(x.on),
      '/leaves',
    );
  }

  const { onboarding: ob } = input;
  for (const x of ob.toCheck) {
    add(
      `in:${x.id}:${String(x.n)}`,
      'action',
      'tasks',
      'Employee information to check',
      `${x.name} sent their information.`,
      fmt(x.on),
      `${x.hasBoard ? '/onboarding/' : '/workforce/'}${x.id}`,
      'Check',
    );
  }
  const info = ob.mine;
  if (info.status === 'MISSING' && me.role !== 'OWNER' && !me.isSystemAccount) {
    add(
      `im:${info.remindedOn ?? ''}`,
      'action',
      'tasks',
      'Fill in your information',
      'HR needs your phone number, blood group, date of birth, address and an emergency contact.',
      info.remindedOn ? fmt(info.remindedOn) : 'Today',
      '/profile?at=info',
      'Fill in',
    );
  }
  if (info.status === 'AGAIN') {
    add(
      `ia:${String(info.n)}`,
      'action',
      'tasks',
      'HR needs your information again',
      info.askedNote ?? '',
      info.askedOn ? fmt(info.askedOn) : 'Today',
      '/profile?at=info',
      'Update',
    );
  }
  if (info.status === 'DONE' && info.approvedOn) {
    add(
      `io:${String(info.n)}`,
      'info',
      'tasks',
      'Your information is approved',
      `Checked by ${info.approvedByName ?? 'HR'}.`,
      fmt(info.approvedOn),
      '/profile',
    );
  }
  for (const x of ob.completed) {
    add(
      `od:${x.id}`,
      'info',
      'tasks',
      'Onboarding completed',
      `${x.name} finished every task.`,
      fmt(x.on),
      `/onboarding/${x.id}`,
    );
  }
  if (ob.open) {
    add(
      `gv:${ob.open.key}`,
      'action',
      'tasks',
      'HR gave you onboarding items',
      `${ob.open.first}${ob.open.count > 1 ? ` and ${String(ob.open.count - 1)} more` : ''}.`,
      fmt(ob.open.on),
      '/onboarding',
      'Open',
    );
  }
  for (const t of ob.followUps) {
    add(
      `of:${t.id}:${String(t.n)}`,
      'action',
      'tasks',
      'Onboarding follow-up',
      `${t.title}. Due ${fmt(t.dueOn)}.`,
      fmt(t.on),
      '/onboarding',
      'Open',
    );
  }
  for (const t of ob.overdue) {
    add(
      `oo:${t.id}`,
      'action',
      'tasks',
      'Onboarding task overdue',
      `${t.title}. Due ${fmt(t.dueOn)}.`,
      fmt(t.dueOn),
      '/onboarding',
      'Open',
    );
  }

  for (const a of input.announcements) {
    add(`post:${a.id}`, 'info', 'horn', a.title, a.text, fmt(a.on), '');
    if (a.canDelete) items[items.length - 1]!.canDelete = true;
  }

  const decidable = active(input.decidable);
  for (const r of decidable.filter((x) => x.status === 'PENDING_MANAGER')) {
    add(
      `q:${r.id}`,
      'action',
      'calendar',
      'Team leave needs your approval',
      leaveText(r),
      applied(r),
      `/team/${r.id}`,
      'Review',
    );
  }
  for (const r of decidable.filter((x) => x.status === 'PENDING_FINAL')) {
    add(
      `p:${r.id}`,
      'action',
      'calendar',
      'Leave approval needed',
      leaveText(r),
      applied(r),
      `/team/${r.id}`,
      'Review',
    );
  }
  for (const r of active(input.reviews)) {
    add(
      `v:${r.id}`,
      'action',
      'calendar',
      'Review requested',
      `${r.person.fullName} asked for a review of a rejected request.`,
      'Today',
      `/team/${r.id}`,
      'Review',
    );
  }
  for (const c of active(input.corrections)) {
    const time =
      c.kind === 'EXCEPTION'
        ? 'Exception'
        : `${clock(c.requestedIn ?? c.recordedIn ?? 0)} to ${c.requestedOut === null ? 'now' : clock(c.requestedOut)}`;
    add(
      `c:${c.id}`,
      'action',
      'timesheet',
      'Attendance correction',
      `${c.person.fullName}, ${wd(c.date)}, ${time}`,
      fmt(c.appliedOn),
      '/team-attendance',
      'Open',
    );
  }

  for (const r of input.myRequests) {
    if (r.status === 'DRAFT' || r.status === 'WITHDRAWN') continue;
    const title =
      r.status === 'PENDING_MANAGER'
        ? 'Leave request sent to your line manager'
        : r.status === 'PENDING_FINAL'
          ? `Leave request waiting for ${finalBy(me)}`
          : `Leave request ${r.status.toLowerCase()}`;
    add(
      `m:${r.id}:${r.status}`,
      'info',
      'calendar',
      title,
      `${typeLabel(r.typeName)}, ${range(r)}.${decision(r)}`,
      applied(r),
      '/leaves',
    );
  }

  for (const c of input.myCorrections) {
    add(
      `cr:${c.id}`,
      'info',
      'timesheet',
      `Attendance correction ${c.status.toLowerCase()}`,
      wd(c.date),
      fmt(c.appliedOn),
      '/attendance',
    );
  }

  // topbar.js:15: trial decisions come after the person's own correction results.
  if (canManage(me)) {
    const due = addDays(today, TRIAL_NOTICE_DAYS);
    for (const p of input.trials) {
      if (p.employmentType === 'FULL_TIME' || !p.trialEndsOn || p.trialEndsOn > due) continue;
      if (!activeIds.has(p.id) || !above(me, p)) continue;
      add(
        `e:${p.id}:${p.trialEndsOn}`,
        'action',
        'team',
        `${Period(p.employmentType)} decision needed`,
        `${p.fullName}, ${p.trialEndsOn < today ? 'ended' : 'ends'} ${fmt(p.trialEndsOn)}`,
        'Today',
        `/workforce/${p.id}/edit`,
        'Decide',
      );
    }
  }

  if (canApplyLeave(me)) {
    for (const v of [...input.ruleChanges].sort((a, b) => b.version - a.version)) {
      const mine = v.lines.filter(
        (l) =>
          (!l.employmentType || l.employmentType === me.employmentType) &&
          (!l.category || leave.usable.includes(l.category)),
      );
      if (mine.length === 0) continue;
      add(
        `rules:${String(v.version)}`,
        'info',
        'document',
        'Leave rules updated',
        `${mine
          .slice(0, 2)
          .map((l) =>
            l.isNote
              ? 'Good to know notes changed'
              : l.before === 'None'
                ? `${l.rule} added, ${l.after}`
                : `${l.rule}, ${l.before} to ${l.after}`,
          )
          .join('. ')}. Days left now: ${leave.daysLeft}.`,
        fmt(v.on),
        '/leaves',
      );
      break; // the prototype shows only the latest rules change
    }
  }

  const time = input.officeTimeChange;
  if (time) {
    add(
      `time:${time.changeId}`,
      'info',
      'clock',
      'Office time updated',
      `${shiftText(time.version)} ${time.startsOn > today ? 'Starts' : 'Started'} ${fmt(time.startsOn)}.`,
      fmt(time.on),
      '/attendance',
    );
  }

  const lead = input.leadChange;
  if (lead) {
    add(
      `lead:${lead.changeId}`,
      'info',
      'team',
      `You now lead ${lead.departmentName}`,
      `Assigned by ${lead.byName ?? 'System'}. Team leave requests come to you first.`,
      fmt(lead.on),
      '/dashboard',
    );
  }

  const emp = input.employmentChange;
  if (emp) {
    add(
      `emp:${emp.changeId}`,
      'info',
      'team',
      `You are now ${YOU_ARE_NOW[emp.toType]}`,
      `Changed by ${emp.byName ?? 'System'}. Your leave balance is updated.`,
      fmt(emp.on),
      '/leaves',
    );
  }

  for (const e of input.events) {
    add(
      `ev:${e.id}`,
      'info',
      'event',
      e.title,
      `${wd(e.startDate)}, ${e.timeText}`,
      'Upcoming',
      `/calendar?d=details&id=${e.id}`,
    );
  }

  return items;
}
