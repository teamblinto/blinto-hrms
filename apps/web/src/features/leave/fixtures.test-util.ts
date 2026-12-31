import type {
  AttendanceDay,
  LeaveOverview,
  LeaveRequestDetail,
  LeaveRequestItem,
  PersonRef,
} from '@repo/types';
import { vi } from 'vitest';

/** Fictional people and leave rows for the leave screen tests. */
export const person = (over: Partial<PersonRef> = {}): PersonRef => ({
  id: 'u-employee',
  employeeCode: 'BLT-0001',
  fullName: 'Employee Person',
  jobTitle: 'Designer',
  role: 'EMPLOYEE',
  employmentType: 'FULL_TIME',
  trialEndsOn: null,
  departmentId: 'd-design',
  departmentName: 'Design',
  avatarFileId: null,
  joinedOn: '2024-01-01',
  ...over,
});

export const item = (over: Partial<LeaveRequestItem> = {}): LeaveRequestItem => ({
  id: 'r1',
  person: person(),
  type: 'ANNUAL',
  typeName: 'Annual',
  splitText: '',
  from: '2026-12-21',
  to: '2026-12-22',
  half: null,
  days: 2,
  urgency: 'REGULAR',
  status: 'PENDING_MANAGER',
  statusText: 'Pending manager',
  appliedOn: '2026-12-01',
  reason: 'Family trip.',
  reviewState: null,
  autoApproved: false,
  finalNote: null,
  managerNote: null,
  openChecksCount: 0,
  policy: {
    state: 'FOLLOWED',
    breaks: [],
    exceptionNote: null,
    exceptionEvidence: null,
    canExcuse: false,
  },
  canDecide: false,
  canWithdraw: true,
  canAskReview: false,
  canKeepOrReopen: false,
  rank: 1,
  ...over,
});

const today: AttendanceDay = {
  date: '2026-12-02',
  clockIn: 520,
  clockOut: null,
  live: true,
  workedMinutes: 60,
  status: 'ok',
  result: 'ON_TIME',
  half: null,
  lateNo: null,
  lateStep: null,
  exception: null,
  correction: null,
  corrected: false,
  canRequestCorrection: false,
  canMarkException: false,
};

export const detail = (over: Partial<LeaveRequestDetail> = {}): LeaveRequestDetail => ({
  ...item({ canDecide: true, rank: 0 }),
  handover: 'Other Person covers for me.',
  handoverCheck: { show: true, confirmedByName: null, confirmedOn: null, note: null },
  attachment: null,
  certificate: null,
  notCounted: '',
  checks: [],
  availability: {
    title: 'Team availability, Dec 21 to Dec 22, 2026',
    summary: {
      kind: 'ok',
      text: 'Nobody else in the team is on leave. All 1 member is available.',
    },
    rows: [
      {
        person: person({ id: 'u-other', fullName: 'Other Person' }),
        state: 'AVAILABLE',
        detail: 'Designer',
      },
    ],
    short: false,
  },
  approvals: {
    auto: false,
    autoText: null,
    manager: {
      person: person({ id: 'u-lead', fullName: 'Lead Person' }),
      placeholder: null,
      role: 'Line manager',
      chip: 'Waiting for approval',
      chipKind: 'warn',
    },
    final: {
      person: null,
      placeholder: 'HR',
      role: 'Final decision',
      chip: 'After line manager',
      chipKind: 'neutral',
    },
    managerNoteLine: null,
    byManager: false,
  },
  decisionInfo: null,
  finalByLabel: 'HR',
  isManagerStep: true,
  clashNames: [],
  approveNeedsReason: false,
  approveReasonHelp: null,
  balances: [
    {
      type: 'ANNUAL',
      name: 'Annual',
      carried: 0,
      total: 14,
      used: 2,
      booked: 0,
      pending: 2,
      left: 12,
      over: 0,
    },
  ],
  balanceKind: 'YEARLY',
  personToday: today,
  ...over,
});

export const overview = (over: Partial<LeaveOverview> = {}): LeaveOverview => ({
  person: person(),
  year: 2026,
  kind: 'YEARLY',
  balances: [
    {
      type: 'ANNUAL',
      name: 'Annual',
      carried: 0,
      total: 14,
      used: 3,
      booked: 1,
      pending: 2,
      left: 10,
      over: 0,
    },
    {
      type: 'CASUAL',
      name: 'Casual',
      carried: 0,
      total: 10,
      used: 1,
      booked: 0,
      pending: 0,
      left: 9,
      over: 0,
    },
    {
      type: 'SICK',
      name: 'Sick',
      carried: 0,
      total: 14,
      used: 0,
      booked: 0,
      pending: 0,
      left: 14,
      over: 0,
    },
  ],
  score: { score: 50, good: 1, broke: 1, total: 2 },
  waiting: 1,
  types: [
    { type: 'ANNUAL', name: 'Annual', half: false, everyDay: false },
    { type: 'CASUAL', name: 'Casual', half: true, everyDay: false },
    { type: 'SICK', name: 'Sick', half: true, everyDay: false },
    { type: 'WEDDING', name: 'Wedding', half: false, everyDay: false },
    { type: 'UNPAID', name: 'Leave without pay', half: false, everyDay: false },
  ],
  events: [{ type: 'WEDDING', name: 'Wedding', days: 3 }],
  planned: [{ type: 'ANNUAL', name: 'Annual', before: 14, after: 16, startsOn: '2027-01-01' }],
  hasManagerStep: true,
  ...over,
});

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/**
 * `fetch` answering `"METHOD /path"` (or `/path` for GET) from a map; records every call.
 * Unknown routes are 404s. A function value gets the request body.
 */
export function mockApi(routes: Record<string, unknown>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = new URL(input).pathname.replace(/^\/api\/v1/, '');
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ method, path, body });
      const key = Object.hasOwn(routes, `${method} ${path}`)
        ? `${method} ${path}`
        : method === 'GET'
          ? path
          : '';
      const hit = key !== '' && Object.hasOwn(routes, key);
      const value = hit
        ? routes[key]
        : { statusCode: 404, code: 'NOT_FOUND', message: 'Not found.' };
      const result = typeof value === 'function' ? (value as (b: unknown) => unknown)(body) : value;
      const status = result instanceof Response ? result.status : hit ? 200 : 404;
      return Promise.resolve(
        result instanceof Response ? result : new Response(JSON.stringify(result), { status }),
      );
    }),
  );
  return calls;
}
