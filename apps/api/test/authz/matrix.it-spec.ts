import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';

import { UserEntity } from '../../src/database/entities';
import { createTestApp, freezeToday, type TestApp } from '../support';
import {
  ACTORS,
  type ActorName,
  buildWorld,
  type Human,
  HUMANS,
  KEYS,
  PDF,
  png,
  TODAY,
  type World,
} from './fixtures';

/**
 * SPEC §9.4: the §3.3 action × role matrix against the real API. Every row is one endpoint (or
 * one target of it) and is run once per actor; the expected status is data. Defaults for the
 * principals that are not people: anonymous and revoked keys → 401, a suspended session → 403
 * ACCOUNT_SUSPENDED, an API key on a route without its scope → 403 API_KEY_OUT_OF_SCOPE.
 *
 * Forbidden people get 403 when they can see the record and 404 when they cannot (§3.4).
 */

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
interface Call {
  method: Method;
  path: string;
  body?: object;
  file?: { buffer: Buffer; name: string; fields?: Record<string, string>; field?: string };
}
interface Row {
  name: string;
  call: (w: World, me: Human) => Call | Promise<Call>;
  /** People who succeed; everyone else gets `deny`. */
  allow: readonly Human[] | 'everyone';
  ok?: number;
  deny?: number;
  /** Per-actor overrides (also for keys, anon and suspended). */
  status?: Partial<Record<ActorName, number>>;
  /** Run only for these actors (e.g. self-actions for people who have such a record). */
  only?: readonly ActorName[];
}

const MANAGE = ['hr', 'admin', 'owner'] as const;
/** Who applies for leave and corrections: not the Owner, and not a system account (a login, not a person). */
const APPLIERS = HUMANS.filter((h) => h !== 'owner' && h !== 'system');
/** Who can see emp's (Design) records: emp, the Design lead and managers. */
const EMP_VIEWERS = ['lead', ...MANAGE] as const;
/** People who cannot see a Design member's record (404 instead of 403). */
const notViewingDesign = (deny: number) =>
  Object.fromEntries(
    (['emp', 'probation', 'intern', 'otherLead', 'system'] as const).map((h) => [h, deny]),
  ) as Partial<Record<Human, number>>;
const notViewingPeopleDept = Object.fromEntries(
  (['emp', 'probation', 'intern', 'lead', 'otherLead', 'system'] as const).map((h) => [h, 404]),
) as Partial<Record<Human, number>>;

const get = (path: string): Call => ({ method: 'get', path });
const leaveForm = (from = '2027-01-12') => ({
  type: 'CASUAL',
  half: null,
  from,
  to: from,
  urgency: 'REGULAR',
  reason: 'Family visit.',
  handover: 'A colleague covers for me.',
  attachmentFileId: null,
});
const OFFICE_TIME = {
  start: 510,
  end: 1020,
  graceMinutes: 10,
  latestArrival: 570,
  monthlyLateLimit: 2,
  startsOn: '2026-12-14',
};
const EVENT = {
  title: 'Planning',
  type: 'TEAM',
  startDate: '2026-12-15',
  endDate: '2026-12-15',
  description: '',
};
const editBody = (u: UserEntity) => ({
  fullName: `${u.firstName} ${u.lastName}`,
  email: u.email,
  phone: null,
  jobTitle: 'Specialist',
  departmentId: u.departmentId,
});
let uniq = 0;
const next = () => (uniq += 1);

/** A fresh person's correction for Dec 9 (in their two-day window). */
async function correctionOf(w: World, role: 'EMPLOYEE' | 'HR' | 'ADMIN'): Promise<string> {
  const who = role === 'EMPLOYEE' ? await w.fresh() : await w.fresh(role, 'people');
  const res = await (
    await w.as(who)
  )
    .post('/api/v1/attendance/corrections')
    .send({
      date: '2026-12-09',
      kind: 'TIME',
      clockIn: 505,
      clockOut: 1020,
      reason: 'Gate scanner down.',
    })
    .expect(201);
  return res.body.id as string;
}

/** An approved request that broke the notice rule (applied the day it starts). */
const brokenApproved = async (w: World, userId: string) =>
  w.request(userId, 'APPROVED', { appliedOn: '2027-03-02' });

const ROWS: Row[] = [
  // ── January 2027: categories, balances, late arrivals, announcements ─────────────────────
  {
    name: 'GET /leave/balances',
    call: () => get('/api/v1/leave/balances'),
    allow: MANAGE,
  },
  {
    name: "GET /leave/balances/:id (a Design member's)",
    call: (w) => get(`/api/v1/leave/balances/${w.users.emp.id}`),
    allow: MANAGE,
  },
  {
    name: 'POST /leave/balances/:id/adjustments',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/balances/${(await w.fresh()).id}/adjustments`,
      body: { type: 'ANNUAL', total: 20, startsOn: null, reason: 'Extra work.' },
    }),
    allow: MANAGE,
    ok: 201,
  },
  {
    name: 'POST /leave/categories',
    call: () => ({
      method: 'post',
      path: '/api/v1/leave/categories',
      body: {
        name: `Extra ${String(next())}`,
        days: 1,
        per: 'EVENT',
        count: 'WORK',
        employmentTypes: ['FULL_TIME'],
        monthsOfService: 0,
        assignedOnly: false,
        startsOn: null,
      },
    }),
    allow: MANAGE,
    ok: 201,
  },
  {
    name: 'PUT /leave/categories/PATERNITY/people',
    call: () => ({
      method: 'put',
      path: '/api/v1/leave/categories/PATERNITY/people',
      body: { userIds: [] },
    }),
    allow: MANAGE,
  },
  {
    name: 'GET /attendance/late',
    call: () => get('/api/v1/attendance/late'),
    allow: ['lead', 'otherLead', ...MANAGE],
  },
  {
    name: 'GET /attendance/monthly',
    call: () => get('/api/v1/attendance/monthly'),
    allow: ['lead', 'otherLead', ...MANAGE],
  },
  {
    name: 'GET /attendance/export',
    call: () => get('/api/v1/attendance/export?month=2026-12'),
    allow: MANAGE,
  },
  {
    name: 'GET /attendance/corrections/history',
    call: () => get('/api/v1/attendance/corrections/history'),
    allow: MANAGE,
  },
  {
    name: 'POST /attendance/warnings (nobody late → 409 means the route was reached)',
    call: async (w) => ({
      method: 'post',
      path: '/api/v1/attendance/warnings',
      body: { userId: (await w.fresh()).id, message: 'Please be on time.' },
    }),
    allow: MANAGE,
    ok: 409,
  },
  {
    name: 'POST /announcements',
    call: () => ({
      method: 'post',
      path: '/api/v1/announcements',
      body: { title: 'Hello', text: 'Office closed.', category: 'GENERAL' },
    }),
    allow: MANAGE,
    ok: 201,
  },

  {
    name: 'GET /onboarding',
    call: () => get('/api/v1/onboarding'),
    allow: MANAGE,
  },
  {
    name: 'GET /onboarding/setup',
    call: () => get('/api/v1/onboarding/setup'),
    allow: MANAGE,
  },
  {
    name: 'GET /me/information',
    call: () => get('/api/v1/me/information'),
    allow: 'everyone',
  },
  {
    name: "GET /people/:id/information (an employee's)",
    call: (w) => get(`/api/v1/people/${w.users.emp.id}/information`),
    allow: MANAGE,
  },
  {
    name: "GET /people/:id/information (HR's: only Admin, the Owner and HR themselves)",
    call: (w) => get(`/api/v1/people/${w.users.hr.id}/information`),
    allow: MANAGE,
  },
  {
    name: 'POST /people/:id/offboard',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/people/${(await w.fresh()).id}/offboard`,
      body: { lastWorkingDay: '2026-12-31', note: null },
    }),
    allow: MANAGE,
  },
  {
    name: 'POST /departments (Admin and the Owner)',
    call: () => ({
      method: 'post',
      path: '/api/v1/departments',
      body: { name: `Team ${String(next())}`, leadUserId: null },
    }),
    allow: ['admin', 'owner'],
    ok: 201,
  },
  {
    name: 'PUT /departments/:id/members',
    call: (w) => ({
      method: 'put',
      path: `/api/v1/departments/${w.departments.ops}/members`,
      body: { userIds: [] },
    }),
    allow: MANAGE,
  },
  {
    name: 'GET /people/next-code',
    call: () => get('/api/v1/people/next-code'),
    allow: MANAGE,
  },

  // ── Session, profile, clock (everyone signed in) ─────────────────────────────────────────
  { name: 'GET /auth/me', call: () => get('/api/v1/auth/me'), allow: 'everyone' },
  {
    name: 'POST /auth/change-password (wrong current → 400 means the route was reached)',
    call: () => ({
      method: 'post',
      path: '/api/v1/auth/change-password',
      body: { currentPassword: 'Not-the-password-1', newPassword: 'Another-password-2' },
    }),
    allow: 'everyone',
    ok: 400,
  },
  {
    name: 'PATCH /me (own name and nickname)',
    call: (w, me) => ({
      method: 'patch',
      path: '/api/v1/me',
      body: { fullName: `${w.users[me].firstName} ${w.users[me].lastName}`, nickname: null },
    }),
    allow: 'everyone',
  },
  {
    name: 'PUT /me/avatar',
    call: () => ({
      method: 'put',
      path: '/api/v1/me/avatar',
      file: { buffer: png(), name: 'me.png' },
    }),
    allow: 'everyone',
  },
  {
    name: 'POST /attendance/corrections (own; Owner has none)',
    call: () => ({
      method: 'post',
      path: '/api/v1/attendance/corrections',
      body: { date: TODAY, kind: 'TIME', clockIn: 505, reason: 'Forgot.' },
    }),
    allow: APPLIERS,
    ok: 201,
  },
  {
    name: 'POST /attendance/clock-in',
    call: () => ({ method: 'post', path: '/api/v1/attendance/clock-in' }),
    allow: 'everyone',
    ok: 201,
    status: { system: 403 }, // L4: a system account has no attendance
  },
  {
    name: 'POST /attendance/clock-out',
    call: () => ({ method: 'post', path: '/api/v1/attendance/clock-out' }),
    allow: 'everyone',
    ok: 201,
    status: { system: 409 }, // never clocked in (L4)
  },
  { name: 'GET /attendance/today', call: () => get('/api/v1/attendance/today'), allow: 'everyone' },
  {
    name: 'GET /attendance/users/me/month',
    call: () => get('/api/v1/attendance/users/me/month?month=2026-12'),
    allow: 'everyone',
  },
  {
    name: 'GET /attendance/workforce (whereabouts)',
    call: () => get('/api/v1/attendance/workforce'),
    allow: 'everyone',
  },
  {
    name: 'GET /attendance/office-time',
    call: () => get('/api/v1/attendance/office-time'),
    allow: 'everyone',
  },

  // ── Attendance: team and management ─────────────────────────────────────────────────────
  {
    name: 'GET /attendance/workforce/clock (times)',
    call: () => get('/api/v1/attendance/workforce/clock'),
    allow: MANAGE,
  },
  {
    name: 'GET /attendance/roster (leads: own team)',
    call: () => get(`/api/v1/attendance/roster?date=${TODAY}`),
    allow: ['lead', 'otherLead', ...MANAGE],
  },
  {
    name: 'GET /attendance/corrections (queue)',
    call: () => get('/api/v1/attendance/corrections'),
    allow: MANAGE,
  },
  {
    name: "GET /attendance/users/:emp/month (IDOR: someone else's month)",
    call: (w) => get(`/api/v1/attendance/users/${w.users.emp.id}/month?month=2026-12`),
    allow: ['emp', ...EMP_VIEWERS],
    deny: 404,
  },
  {
    name: 'GET /attendance/users/:former/month (former member)',
    call: (w) => get(`/api/v1/attendance/users/${w.formerMember.id}/month?month=2026-12`),
    allow: MANAGE,
    deny: 404,
  },
  {
    name: 'GET /leave/requests?userId=:former (former member)',
    call: (w) => get(`/api/v1/leave/requests?userId=${w.formerMember.id}`),
    allow: MANAGE,
    deny: 404,
  },
  {
    name: 'POST /attendance/corrections/:id/approve — requester EMPLOYEE (above)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/attendance/corrections/${await correctionOf(w, 'EMPLOYEE')}/approve`,
      body: {},
    }),
    allow: MANAGE,
    ok: 201,
    deny: 404,
    status: { lead: 403 },
  },
  {
    name: 'POST /attendance/corrections/:id/approve as exception — requester EMPLOYEE',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/attendance/corrections/${await correctionOf(w, 'EMPLOYEE')}/approve`,
      body: { asException: true, note: 'Confirmed.' },
    }),
    allow: MANAGE,
    ok: 201,
    deny: 404,
    status: { lead: 403 },
  },
  {
    name: 'POST /attendance/corrections/:id/approve — requester HR (HR→HR refused)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/attendance/corrections/${await correctionOf(w, 'HR')}/approve`,
      body: {},
    }),
    allow: ['admin', 'owner'],
    ok: 201,
    deny: 404,
    status: { hr: 403 },
  },
  {
    name: 'POST /attendance/corrections/:id/approve — requester ADMIN (only Owner)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/attendance/corrections/${await correctionOf(w, 'ADMIN')}/approve`,
      body: {},
    }),
    allow: ['owner'],
    ok: 201,
    deny: 404,
    status: { hr: 403, admin: 403 },
  },
  {
    name: 'POST /attendance/corrections/:id/reject — requester EMPLOYEE',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/attendance/corrections/${await correctionOf(w, 'EMPLOYEE')}/reject`,
      body: { reason: 'No proof.' },
    }),
    allow: MANAGE,
    ok: 201,
    deny: 404,
    status: { lead: 403 },
  },
  {
    name: 'POST /attendance/corrections/:id/approve — never on self',
    call: async (w, me) => {
      const res = await (
        await w.as(w.users[me])
      )
        .post('/api/v1/attendance/corrections')
        .send({ date: '2026-12-09', kind: 'TIME', clockIn: 505, clockOut: 1020, reason: 'Mine.' })
        .expect(201);
      return {
        method: 'post',
        path: `/api/v1/attendance/corrections/${res.body.id as string}/approve`,
        body: {},
      };
    },
    allow: [],
    only: APPLIERS,
  },
  {
    name: 'POST /attendance/exceptions — target EMPLOYEE (above)',
    call: async (w) => ({
      method: 'post',
      path: '/api/v1/attendance/exceptions',
      body: { userId: (await w.fresh()).id, date: '2026-12-08', reason: 'HRMS fault.' },
    }),
    allow: MANAGE,
    ok: 201,
  },
  {
    name: 'POST /attendance/exceptions — target HR (HR→HR refused)',
    call: async (w) => ({
      method: 'post',
      path: '/api/v1/attendance/exceptions',
      body: { userId: (await w.fresh('HR', 'people')).id, date: '2026-12-08', reason: 'Fault.' },
    }),
    allow: ['admin', 'owner'],
    ok: 201,
  },
  {
    name: 'POST /attendance/exceptions — never on self',
    call: (w, me) => ({
      method: 'post',
      path: '/api/v1/attendance/exceptions',
      body: { userId: w.users[me].id, date: '2026-12-08', reason: 'Mine.' },
    }),
    allow: [],
    status: { system: 404 }, // system accounts are not attendance subjects
  },
  {
    name: 'PUT /attendance/office-time',
    // A different grace per actor: saving values identical to the pending change is refused.
    call: (_w, me) => ({
      method: 'put',
      path: '/api/v1/attendance/office-time',
      body: { ...OFFICE_TIME, graceMinutes: 20 + HUMANS.indexOf(me) },
    }),
    allow: MANAGE,
  },
  {
    name: 'DELETE /attendance/office-time/upcoming',
    call: async (w) => {
      await (
        await w.as(w.users.hr)
      )
        .put('/api/v1/attendance/office-time')
        .send({ ...OFFICE_TIME, graceMinutes: 11 + (next() % 48) })
        .expect(200);
      return { method: 'delete', path: '/api/v1/attendance/office-time/upcoming' };
    },
    allow: MANAGE,
  },
  {
    name: 'GET /attendance/scores (integration)',
    call: () => get('/api/v1/attendance/scores?month=2026-12'),
    allow: MANAGE,
    status: { keyAttendance: 200, keyBoth: 200 },
  },

  // ── Leave ───────────────────────────────────────────────────────────────────────────────
  { name: 'GET /leave/rules', call: () => get('/api/v1/leave/rules'), allow: 'everyone' },
  {
    name: 'PUT /leave/rules',
    call: async (w) => {
      const current = await (await w.as(w.users.hr)).get('/api/v1/leave/rules').expect(200);
      return {
        method: 'put',
        path: '/api/v1/leave/rules',
        body: { rules: current.body.rules, notes: current.body.notes },
      };
    },
    allow: MANAGE,
  },
  {
    name: 'GET /leave/overview/me',
    call: () => get('/api/v1/leave/overview/me'),
    allow: 'everyone',
    status: { system: 404 }, // system accounts have no leave
  },
  {
    name: "GET /leave/overview/:emp (IDOR: someone else's balances)",
    call: (w) => get(`/api/v1/leave/overview/${w.users.emp.id}`),
    allow: ['emp', ...EMP_VIEWERS],
  },
  {
    name: "GET /leave/requests?userId=:emp (IDOR: someone else's history)",
    call: (w) => get(`/api/v1/leave/requests?userId=${w.users.emp.id}`),
    allow: ['emp', ...EMP_VIEWERS],
  },
  {
    name: 'GET /leave/queue',
    call: () => get('/api/v1/leave/queue'),
    allow: ['lead', 'otherLead', ...MANAGE],
  },
  {
    name: "GET /leave/requests/:id (emp's request)",
    call: (w) => get(`/api/v1/leave/requests/${w.empRequestId}`),
    allow: EMP_VIEWERS, // C1: HR-family and the Design lead only
    deny: 404,
  },
  {
    name: 'GET /leave/team-calendar',
    call: () => get('/api/v1/leave/team-calendar?month=2026-12'),
    allow: ['lead', 'otherLead', ...MANAGE],
  },
  {
    name: "GET /leave/team-calendar?focus= (emp's request)",
    call: (w) => get(`/api/v1/leave/team-calendar?month=2027-03&focus=${w.empRequestId}`),
    allow: EMP_VIEWERS, // C1: HR-family and the Design lead only
    deny: 404,
  },
  { name: 'GET /leave/draft', call: () => get('/api/v1/leave/draft'), allow: 'everyone' },
  {
    name: 'PUT /leave/draft (Owner cannot apply)',
    call: () => ({ method: 'put', path: '/api/v1/leave/draft', body: leaveForm('2027-01-19') }),
    allow: APPLIERS,
  },
  {
    name: 'DELETE /leave/draft',
    call: () => ({ method: 'delete', path: '/api/v1/leave/draft' }),
    allow: 'everyone',
  },
  {
    name: 'POST /leave/preview',
    call: () => ({
      method: 'post',
      path: '/api/v1/leave/preview',
      body: {
        type: 'CASUAL',
        half: null,
        from: '2027-01-12',
        to: '2027-01-12',
        urgency: 'REGULAR',
      },
    }),
    allow: 'everyone',
  },
  {
    name: 'POST /leave/requests (Owner cannot apply)',
    call: () => ({ method: 'post', path: '/api/v1/leave/requests', body: leaveForm() }),
    allow: APPLIERS,
    ok: 201,
  },
  {
    name: 'POST /leave/requests/:id/withdraw — own',
    call: async (w, me) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request(w.users[me].id, 'PENDING_FINAL')}/withdraw`,
    }),
    allow: APPLIERS,
    only: APPLIERS,
  },
  {
    name: "POST /leave/requests/:id/withdraw — someone else's (IDOR)",
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'PENDING_FINAL')}/withdraw`,
    }),
    allow: [],
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/review — own rejected',
    call: async (w, me) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request(w.users[me].id, 'REJECTED')}/review`,
    }),
    allow: APPLIERS,
    only: APPLIERS,
  },
  {
    name: "POST /leave/requests/:id/review — someone else's (IDOR)",
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'REJECTED')}/review`,
    }),
    allow: [],
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/keep — requester EMPLOYEE (above)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'REJECTED', { reviewState: 'REQUESTED' })}/keep`,
    }),
    allow: MANAGE,
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/reopen — requester EMPLOYEE (above)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'REJECTED', { reviewState: 'REQUESTED' })}/reopen`,
    }),
    allow: MANAGE,
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/reopen — requester HR (HR→HR refused)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh('HR', 'people')).id, 'REJECTED', { reviewState: 'REQUESTED' })}/reopen`,
    }),
    allow: ['admin', 'owner'],
    status: notViewingPeopleDept,
  },
  {
    name: 'POST /leave/requests/:id/approve — PENDING_MANAGER (lead of own department only)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'PENDING_MANAGER')}/approve`,
      body: { note: 'Fine.', handoverConfirmed: true },
    }),
    allow: ['lead'],
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/reject — PENDING_MANAGER (lead of own department only)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'PENDING_MANAGER')}/reject`,
      body: { reason: 'Launch week.' },
    }),
    allow: ['lead'],
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/approve — PENDING_FINAL, requester EMPLOYEE',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'PENDING_FINAL')}/approve`,
      body: { note: 'Fine.' },
    }),
    allow: MANAGE,
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/reject — PENDING_FINAL, requester EMPLOYEE',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh()).id, 'PENDING_FINAL')}/reject`,
      body: { reason: 'Year-end freeze.' },
    }),
    allow: MANAGE,
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/approve — PENDING_FINAL, requester HR (HR→Admin)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh('HR', 'people')).id, 'PENDING_FINAL')}/approve`,
      body: { note: 'Fine.' },
    }),
    allow: ['admin', 'owner'],
    status: notViewingPeopleDept,
  },
  {
    name: 'POST /leave/requests/:id/approve — PENDING_FINAL, requester ADMIN (Admin→Owner)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request((await w.fresh('ADMIN', 'people')).id, 'PENDING_FINAL')}/approve`,
      body: { note: 'Fine.' },
    }),
    allow: ['owner'],
    status: notViewingPeopleDept,
  },
  {
    name: 'POST /leave/requests/:id/approve — never on self',
    call: async (w, me) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request(w.users[me].id, 'PENDING_FINAL')}/approve`,
      body: { note: 'Mine.' },
    }),
    allow: [],
    only: APPLIERS,
  },
  {
    name: 'POST /leave/requests/:id/approve — former member (left as is)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await w.request(w.formerMember.id, 'PENDING_FINAL')}/approve`,
      body: { note: 'Fine.' },
    }),
    allow: [],
    status: { ...notViewingDesign(404), hr: 404, admin: 404, owner: 404, lead: 404 },
  },
  {
    name: 'POST /leave/requests/:id/excuse — requester EMPLOYEE (above)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await brokenApproved(w, (await w.fresh()).id)}/excuse`,
      body: { reason: 'Approved in advance.' },
    }),
    allow: MANAGE,
    status: notViewingDesign(404),
  },
  {
    name: 'POST /leave/requests/:id/excuse — requester HR (HR→HR refused)',
    call: async (w) => ({
      method: 'post',
      path: `/api/v1/leave/requests/${await brokenApproved(w, (await w.fresh('HR', 'people')).id)}/excuse`,
      body: { reason: 'Approved in advance.' },
    }),
    allow: ['admin', 'owner'],
    status: notViewingPeopleDept,
  },
  {
    name: 'GET /leave/scores (integration)',
    call: () => get('/api/v1/leave/scores?month=2026-12'),
    allow: MANAGE,
    status: { keyLeave: 200, keyBoth: 200 },
  },

  // ── People ──────────────────────────────────────────────────────────────────────────────
  { name: 'GET /people', call: () => get('/api/v1/people'), allow: MANAGE },
  { name: 'GET /people/reports', call: () => get('/api/v1/people/reports'), allow: 'everyone' },
  {
    name: 'GET /people/:emp',
    call: (w) => get(`/api/v1/people/${w.users.emp.id}`),
    allow: MANAGE,
  },
  {
    name: 'GET /people/:former (former member: their records stay readable)',
    call: (w) => get(`/api/v1/people/${w.formerMember.id}`),
    allow: MANAGE,
  },
  {
    name: 'GET /people/:system (system account)',
    call: (w) => get(`/api/v1/people/${w.systemMember.id}`),
    allow: [],
    status: { hr: 404, admin: 404, owner: 404 },
  },
  {
    name: 'POST /people',
    call: (w) => ({
      method: 'post',
      path: '/api/v1/people',
      body: {
        fullName: 'New Member',
        email: `new.member.${next()}@example.test`,
        phone: '',
        jobTitle: 'Designer',
        departmentId: w.departments.design,
        employmentType: 'FULL_TIME',
        joinedOn: TODAY,
        trialEndsOn: null,
      },
    }),
    allow: MANAGE,
    ok: 201,
  },
  {
    name: 'PATCH /people/:id — self',
    call: (w, me) => ({
      method: 'patch',
      path: `/api/v1/people/${w.users[me].id}`,
      body: editBody(w.users[me]),
    }),
    allow: MANAGE,
  },
  {
    name: 'PATCH /people/:id — target EMPLOYEE',
    call: async (w) => {
      const u = await w.fresh();
      return { method: 'patch', path: `/api/v1/people/${u.id}`, body: editBody(u) };
    },
    allow: MANAGE,
  },
  {
    name: 'PATCH /people/:id — target HR (Admin and Owner only)',
    call: async (w) => {
      const u = await w.fresh('HR', 'people');
      return { method: 'patch', path: `/api/v1/people/${u.id}`, body: editBody(u) };
    },
    allow: ['admin', 'owner'],
  },
  {
    name: 'PATCH /people/:id — target ADMIN (Owner only)',
    call: async (w) => {
      const u = await w.fresh('ADMIN', 'people');
      return { method: 'patch', path: `/api/v1/people/${u.id}`, body: editBody(u) };
    },
    allow: ['owner'],
  },
  {
    name: 'PATCH /people/:id — target OWNER (only the Owner, as self)',
    call: (w) => ({
      method: 'patch',
      path: `/api/v1/people/${w.users.owner.id}`,
      body: editBody(w.users.owner),
    }),
    allow: ['owner'],
  },
  { name: 'GET /departments', call: () => get('/api/v1/departments'), allow: 'everyone' },
  {
    name: 'PUT /departments/:id/lead (Admin and Owner)',
    call: (w, me) => ({
      method: 'put',
      path: `/api/v1/departments/${w.departments.ops}/lead`,
      body: { userId: w.opsMembers[HUMANS.indexOf(me) % 2] },
    }),
    allow: ['admin', 'owner'],
  },

  // ── Calendar, notifications ─────────────────────────────────────────────────────────────
  {
    name: 'GET /calendar/month',
    call: () => get('/api/v1/calendar/month?month=2026-12'),
    allow: 'everyone',
  },
  {
    name: 'GET /calendar/upcoming',
    call: () => get('/api/v1/calendar/upcoming'),
    allow: 'everyone',
  },
  {
    name: 'GET /calendar/holidays',
    call: () => get('/api/v1/calendar/holidays?from=2026-12-01&to=2026-12-31'),
    allow: 'everyone',
  },
  {
    name: 'GET /calendar/events/:id',
    call: (w) => get(`/api/v1/calendar/events/${w.eventId}`),
    allow: 'everyone',
  },
  {
    name: 'POST /calendar/events',
    call: () => ({ method: 'post', path: '/api/v1/calendar/events', body: EVENT }),
    allow: MANAGE,
    ok: 201,
  },
  {
    name: 'PATCH /calendar/events/:id',
    call: (w) => ({ method: 'patch', path: `/api/v1/calendar/events/${w.eventId}`, body: EVENT }),
    allow: MANAGE,
  },
  { name: 'GET /notifications', call: () => get('/api/v1/notifications'), allow: 'everyone' },
  {
    name: 'POST /notifications/read',
    call: () => ({
      method: 'post',
      path: '/api/v1/notifications/read',
      body: { keys: ['made-up:key'] },
    }),
    allow: 'everyone',
  },
  { name: 'GET /nav-counts', call: () => get('/api/v1/nav-counts'), allow: 'everyone' },

  // ── Files ───────────────────────────────────────────────────────────────────────────────
  {
    name: 'POST /files (leave attachment)',
    call: () => ({
      method: 'post',
      path: '/api/v1/files',
      file: { buffer: PDF, name: 'plan.pdf', fields: { purpose: 'LEAVE_ATTACHMENT' } },
    }),
    allow: 'everyone',
    ok: 201,
  },
  {
    name: 'POST /files (exception evidence needs canManage)',
    call: (w) => ({
      method: 'post',
      path: '/api/v1/files',
      file: {
        buffer: PDF,
        name: 'note.pdf',
        fields: { purpose: 'ATTENDANCE_EXCEPTION_EVIDENCE', subjectUserId: w.users.emp.id },
      },
    }),
    allow: MANAGE,
    ok: 201,
  },
  {
    name: "GET /files/:id — emp's medical certificate (HR and above; not even the owner)",
    call: (w) => get(`/api/v1/files/${w.files.empCertificate}`),
    allow: MANAGE,
    deny: 404,
  },
  {
    name: "GET /files/:id — HR's medical certificate (Admin and Owner)",
    call: (w) => get(`/api/v1/files/${w.files.hrCertificate}`),
    allow: ['admin', 'owner'],
    deny: 404,
  },
  {
    name: "GET /files/:id — emp's leave attachment (whoever can view the request)",
    call: (w) => get(`/api/v1/files/${w.files.empAttachment}`),
    allow: ['emp', ...EMP_VIEWERS],
    deny: 404,
  },
  {
    name: "GET /files/:id — emp's correction evidence (self and above)",
    call: (w) => get(`/api/v1/files/${w.files.empCorrectionEvidence}`),
    allow: ['emp', ...MANAGE],
    deny: 404,
  },
  {
    name: 'GET /files/:id — exception evidence about emp (managers, not emp)',
    call: (w) => get(`/api/v1/files/${w.files.empExceptionEvidence}`),
    allow: MANAGE,
    deny: 404,
  },
  {
    name: 'GET /files/:id — avatar (everyone signed in)',
    call: (w) => get(`/api/v1/files/${w.files.avatar}`),
    allow: 'everyone',
  },
];

function expected(row: Row, actor: ActorName): number {
  const override = row.status?.[actor];
  if (override !== undefined) return override;
  if (actor === 'anon' || actor === 'keyRevoked') return 401;
  if (actor === 'suspended' || (KEYS as readonly string[]).includes(actor)) return 403;
  const allowed = row.allow === 'everyone' || row.allow.includes(actor as Human);
  return allowed ? (row.ok ?? 200) : (row.deny ?? 403);
}

describe('authorization matrix (SPEC §3.3, integration)', () => {
  let t: TestApp;
  let w: World;
  let http: Parameters<typeof request>[0];
  const agents = {} as Record<Human | 'suspended', TestAgent>;

  beforeAll(async () => {
    t = await createTestApp();
    http = t.app.getHttpServer() as Parameters<typeof request>[0];
    w = await buildWorld(t);
    for (const name of [...HUMANS, 'suspended'] as const) {
      agents[name] = await w.as(w.users[name]);
    }
    await t.dataSource
      .getRepository(UserEntity)
      .update({ id: w.users.suspended.id }, { status: 'SUSPENDED' });
  });

  beforeEach(() => freezeToday(t.app, TODAY, 600));

  afterAll(async () => {
    await t.close();
  });

  const send = (actor: ActorName, c: Call) => {
    const base =
      actor === 'anon' || (KEYS as readonly string[]).includes(actor)
        ? request(http)
        : agents[actor as Human | 'suspended'];
    let req = base[c.method](c.path);
    if ((KEYS as readonly string[]).includes(actor)) {
      req = req.set('Authorization', `Bearer ${w.keys[actor as (typeof KEYS)[number]]}`);
    }
    if (c.file) {
      for (const [k, v] of Object.entries(c.file.fields ?? {})) req = req.field(k, v);
      return req.attach(c.file.field ?? 'file', c.file.buffer, c.file.name);
    }
    return c.body ? req.send(c.body) : req;
  };

  for (const row of ROWS) {
    describe(row.name, () => {
      for (const actor of row.only ?? ACTORS) {
        const status = expected(row, actor);
        it(`${actor} → ${String(status)}`, async () => {
          const me: Human = (HUMANS as readonly string[]).includes(actor)
            ? (actor as Human)
            : 'emp';
          const res = await send(actor, await row.call(w, me));

          expect(res.status, JSON.stringify(res.body)).toBe(status);
          if (status === 403) {
            const code = (KEYS as readonly string[]).includes(actor)
              ? 'API_KEY_OUT_OF_SCOPE'
              : actor === 'suspended'
                ? 'ACCOUNT_SUSPENDED'
                : 'FORBIDDEN';
            expect(res.body.code).toBe(code);
          }
          if (status === 404) expect(res.body.code).toBe('NOT_FOUND');
        });
      }
    });
  }
});
