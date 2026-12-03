import type {
  BalanceType,
  EmploymentType,
  Half,
  IsoDate,
  LeaveRules,
  LeaveStatus,
  LeaveType,
  Role,
  Urgency,
} from '@repo/types';

export type TrialType = 'PROBATION' | 'INTERN';

/** A probation or internship period: `[since, endsOn]` (SPEC §1.4). */
export interface TrialPeriod {
  type: TrialType;
  since: IsoDate;
  endsOn: IsoDate | null;
}

/** What the leave rules need to know about a person. */
export interface LeavePerson {
  id: string;
  name: string;
  role: Role;
  departmentId: string | null;
  jobTitle: string | null;
  employmentType: EmploymentType;
  employmentTypeSince: IsoDate;
  trialEndsOn: IsoDate | null;
  /** ACTIVE and not a system account; only active colleagues count for team rules. */
  active: boolean;
  /** Earlier trial periods from the employment history. */
  pastTrials: TrialPeriod[];
}

/** A leave request as the rules see it. `id` is null for a form being previewed. */
export interface LeaveReq {
  id: string | null;
  userId: string;
  type: LeaveType;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
  urgency: Urgency;
  status: LeaveStatus;
  /** null for a form being previewed: "today" is used. */
  appliedOn: IsoDate | null;
  /** Submission order for same-day ties (the prototype's array order). */
  seq: string;
  hasCertificate: boolean;
  excused: boolean;
  /** Rules snapshot of a decided request; null = current rules. */
  rules: LeaveRules | null;
}

/** A `leave_year_balances` row. */
export interface LeaveOpening {
  userId: string;
  year: number;
  type: BalanceType;
  entitledDays: number | null;
  openingUsedDays: number;
  carriedDays: number;
}

/**
 * Everything the leave rules read, loaded once by the caller (the prototype's globals).
 * `requests` never holds drafts.
 */
export interface LeaveWorld {
  today: IsoDate;
  rules: LeaveRules;
  notes?: string[];
  holidays: ReadonlyMap<IsoDate, string>;
  people: ReadonlyMap<string, LeavePerson>;
  requests: readonly LeaveReq[];
  openings: readonly LeaveOpening[];
}

const byUserCache = new WeakMap<readonly LeaveReq[], Map<string, LeaveReq[]>>();

/** A person's requests (no drafts), in world order. */
export function requestsOf(world: LeaveWorld, userId: string): LeaveReq[] {
  let index = byUserCache.get(world.requests);

  if (!index) {
    index = new Map();
    for (const r of world.requests) {
      const list = index.get(r.userId) ?? [];
      list.push(r);
      index.set(r.userId, list);
    }
    byUserCache.set(world.requests, index);
  }

  return index.get(userId) ?? [];
}

export function personOf(world: LeaveWorld, userId: string): LeavePerson {
  const p = world.people.get(userId);

  if (!p) throw new Error(`Unknown person ${userId}`);

  return p;
}

export const isPendingStatus = (s: LeaveStatus): boolean =>
  s === 'PENDING_MANAGER' || s === 'PENDING_FINAL';

/** Counted as existing: not rejected, withdrawn or a draft. */
export const isLive = (s: LeaveStatus): boolean =>
  s !== 'REJECTED' && s !== 'WITHDRAWN' && s !== 'DRAFT';

/** The current trial type (`trial(p)`), or null for full time. */
export const trialOf = (p: Pick<LeavePerson, 'employmentType'>): TrialType | null =>
  p.employmentType === 'FULL_TIME' ? null : p.employmentType;

export const currentTrial = (p: LeavePerson): TrialPeriod | null => {
  const type = trialOf(p);

  return type ? { type, since: p.employmentTypeSince, endsOn: p.trialEndsOn } : null;
};

/** The trial period containing `date`, current or past (`home.js:23`). */
export const trialPeriodAt = (p: LeavePerson, date: IsoDate): TrialPeriod | null =>
  [currentTrial(p), ...p.pastTrials].find(
    (x): x is TrialPeriod => !!x && x.endsOn !== null && date >= x.since && date <= x.endsOn,
  ) ?? null;

/** `q` was applied before `r` (same day: submitted earlier). */
export const appliedBefore = (q: LeaveReq, r: LeaveReq): boolean =>
  (q.appliedOn ?? '') < (r.appliedOn ?? '') || (q.appliedOn === r.appliedOn && q.seq < r.seq);

export const yearOf = (d: IsoDate): number => Number(d.slice(0, 4));
