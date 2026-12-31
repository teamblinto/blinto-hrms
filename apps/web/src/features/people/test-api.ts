import type {
  DepartmentRow,
  LeaveRulesView,
  MemberDetail,
  MemberListItem,
  PersonRef,
} from '@repo/types';
import { vi } from 'vitest';

/** A fictional PersonRef; override what a test is about. */
export const ref = (over: Partial<PersonRef> = {}): PersonRef => ({
  id: 'u-1',
  employeeCode: 'BLT-0101',
  fullName: 'Ana Person',
  jobTitle: 'Designer',
  role: 'EMPLOYEE',
  employmentType: 'FULL_TIME',
  trialEndsOn: null,
  departmentId: 'd-design',
  departmentName: 'Design',
  avatarFileId: null,
  joinedOn: '2025-01-06',
  ...over,
});

export const member = (over: Partial<MemberListItem> = {}): MemberListItem => ({
  ...ref(over),
  lineManager: null,
  canEdit: true,
  former: false,
  lastWorkingDay: null,
  ...over,
});

export const detail = (over: Partial<MemberDetail> = {}): MemberDetail => ({
  ...ref(over),
  email: 'ana@example.test',
  phone: null,
  employmentTypeSince: '2025-01-06',
  lineManager: null,
  isLead: false,
  lastEmploymentChange: null,
  canEdit: true,
  employmentLocked: false,
  legalName: over.fullName ?? 'Ana Person',
  nickname: null,
  former: false,
  lastWorkingDay: null,
  accessChoices: [],
  ...over,
});

export const department = (over: Partial<DepartmentRow> = {}): DepartmentRow => ({
  id: 'd-design',
  name: 'Design',
  lead: null,
  memberCount: 0,
  leadCandidates: [],
  pendingManagerCount: 0,
  ...over,
});

export const rulesView = {
  version: 1,
  rules: {
    trial: { PROBATION: 3, INTERN: 3 },
  },
  notes: [],
  changes: [],
  peopleCounts: { FULL_TIME: 0, PROBATION: 0, INTERN: 0 },
  canEdit: false,
  categories: (
    [
      ['Annual', 14],
      ['Casual', 10],
      ['Sick', 14],
    ] as const
  ).map(([name, days]) => ({
    name,
    days,
    per: 'YEAR',
    active: true,
    assignedOnly: false,
    employmentTypes: ['FULL_TIME'],
  })),
} as unknown as LeaveRulesView;

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/**
 * `fetch` from `"METHOD /path"` (or `"/path"` for GET) → `[status, body]` or a body; anything
 * else is a 404. Records every call with its JSON body.
 */
export function mockApi(routes: Record<string, unknown>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = new URL(input).pathname.replace(/^\/api\/v1/, '');
      const body: unknown =
        typeof init?.body === 'string' ? JSON.parse(init.body) : (init?.body ?? null);
      calls.push({ method, path, body });
      const hit = routes[`${method} ${path}`] ?? (method === 'GET' ? routes[path] : undefined);
      const [status, payload] =
        hit === undefined
          ? [404, { statusCode: 404, code: 'NOT_FOUND', message: 'Not found.' }]
          : Array.isArray(hit) && typeof hit[0] === 'number'
            ? (hit as [number, unknown])
            : [200, hit];

      return Promise.resolve(new Response(JSON.stringify(payload), { status }));
    }),
  );

  return calls;
}
