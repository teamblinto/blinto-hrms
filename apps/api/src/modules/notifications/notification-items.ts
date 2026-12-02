import {
  type Actor,
  above,
  addDays,
  canApplyLeave,
  canManage,
  clock,
  finalBy,
  fmt,
  Period,
  range,
  typeLabel,
  wd,
} from '@repo/domain';
import type {
  CalendarEvent,
  CorrectionRow,
  EmploymentType,
  IsoDate,
  LeaveRequestItem,
  LeaveRuleChange,
  Minutes,
  NotificationItem,
  OfficeTime,
  PersonRef,
} from '@repo/types';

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
  autoSick: LeaveRequestItem[];
  myRequests: LeaveRequestItem[];
  myCorrections: {
    id: string;
    date: IsoDate;
    status: 'APPROVED' | 'REJECTED';
    appliedOn: IsoDate;
  }[];
  ruleChanges: {
    version: number;
    on: IsoDate;
    lines: LeaveRuleChange[];
    employmentTypes: (EmploymentType | null)[];
  }[];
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
  clockEvents: { person: PersonRef; inAt: Minutes | null; outAt: Minutes | null }[];
}

/** topbar.js:5, ui.js:105 */
export const firstName = (fullName: string): string =>
  fullName.replace(/^Md /, '').split(' ')[0] ?? fullName;

/** time.js:10 */
export const shiftText = (t: OfficeTime): string =>
  `Shift ${clock(t.start)} to ${clock(t.end)}. Late after ${clock(t.start + t.graceMinutes)}.`;

const YOU_ARE_NOW: Record<EmploymentType, string> = {
  FULL_TIME: 'a full time employee',
  INTERN: 'an intern',
  PROBATION: 'on probation',
};

const TRIAL_NOTICE_DAYS = 14;

/**
 * The caller's notification items in §7.14 order (port of topbar.js:4-24 + D11), all unread.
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
    `${firstName(r.person.fullName)}, ${typeLabel(r.type)}, ${range(r)}`;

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
      `${firstName(r.person.fullName)} asked for a review of a rejected request.`,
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
      `${firstName(c.person.fullName)}, ${wd(c.date)}, ${time}`,
      fmt(c.appliedOn),
      '/team-attendance',
      'Open',
    );
  }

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

  for (const r of active(input.autoSick).filter((x) => x.to >= today)) {
    add(
      `s:${r.id}`,
      'info',
      'calendar',
      `${firstName(r.person.fullName)} is on sick leave`,
      `${range(r)}. No approval needed.`,
      applied(r),
      `/team/${r.id}`,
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
      `${typeLabel(r.type)}, ${range(r)}`,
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

  if (canApplyLeave(me)) {
    for (const v of [...input.ruleChanges].sort((a, b) => b.version - a.version)) {
      const mine = v.lines.filter((_, i) => {
        const type = v.employmentTypes[i];
        return type === null || type === undefined || type === me.employmentType;
      });
      if (mine.length === 0) continue;
      add(
        `rules:${String(v.version)}`,
        'info',
        'document',
        'Leave rules updated',
        mine
          .slice(0, 2)
          .map((l) =>
            l.isNote ? 'Good to know notes changed' : `${l.rule}, ${l.before} to ${l.after}`,
          )
          .join('. '),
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

  // D11: everyone sees colleagues clock in and out, without times.
  const clocked = active(input.clockEvents);
  for (const c of clocked.filter((x) => x.inAt !== null)) {
    add(
      `in:${c.person.id}:${today}`,
      'info',
      'clock',
      `${c.person.fullName} clocked in`,
      c.person.departmentName ?? '',
      'Today',
      '/dashboard',
    );
  }
  for (const c of clocked.filter((x) => x.outAt !== null)) {
    add(
      `out:${c.person.id}:${today}`,
      'info',
      'clock',
      `${c.person.fullName} clocked out`,
      c.person.departmentName ?? '',
      'Today',
      '/dashboard',
    );
  }

  return items;
}
