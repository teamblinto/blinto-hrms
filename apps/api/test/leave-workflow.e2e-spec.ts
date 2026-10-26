/**
 * The leave workflow against a real PostgreSQL: approval, balances, half days, the monthly
 * allowance, the historical lock, team capacity, and the concurrency guarantees that only a
 * real database can demonstrate.
 *
 * Opt-in. It runs only when `LEAVE_IT_DATABASE` names a migrated, disposable database whose
 * name ends in `_it`, and it writes freely to that database -- the suffix check is what stops
 * it ever being pointed at real data. Without the variable the whole suite is skipped, so CI
 * without a database is unaffected.
 *
 *   createdb blinto_hrms_leave_it
 *   DB_DATABASE=blinto_hrms_leave_it pnpm migration:run
 *   LEAVE_IT_DATABASE=blinto_hrms_leave_it pnpm vitest run test/leave-workflow.e2e-spec.ts
 */
import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { getDataSourceToken } from '@nestjs/typeorm';
import { type LeaveRequest, ROLE_DEFAULT_PERMISSIONS } from '@repo/types';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import type { DataSource } from 'typeorm';

// Before any import reads the configuration: point the application at the scratch database.
const { DATABASE, enabled } = vi.hoisted(() => {
  const name = process.env.LEAVE_IT_DATABASE;
  const ok = Boolean(name?.endsWith('_it'));

  if (ok && name) {
    process.env.DB_DATABASE = name;
    process.env.THROTTLE_LIMIT = '10000';
  }

  return { DATABASE: name, enabled: ok };
});

import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/bootstrap';
import { TokenService } from '../src/modules/auth/token.service';
import { LeaveScoreService } from '../src/modules/leave/leave-score.service';
import { type LeaveApprover, LeaveService } from '../src/modules/leave/leave.service';

/** Every permission an HR user holds by default, as the services read them. */
const HR_PERMISSIONS: LeaveApprover['permissions'] = ROLE_DEFAULT_PERMISSIONS.HR;

interface Fixture {
  app: INestApplication;
  leave: LeaveService;
  dataSource: DataSource;
  events: EventEmitter2;
  casual: string;
  annual: string;
  sick: string;
  hr: { id: string; token: string };
  admin: { id: string; token: string };
}

let fx: Fixture;

/** `YYYY-MM-DD` plus some days, calendar arithmetic only. */
function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);

  return value.toISOString().slice(0, 10);
}

function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();

  return day === 0 ? 7 : day;
}

/** Today in the organisation's timezone. */
function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
}

/**
 * The first Monday of the month `monthsAhead` from now. Its week, Monday to Friday, always
 * sits inside that month, and it is far enough ahead to satisfy every notice band.
 */
function mondayOf(monthsAhead: number): string {
  const [year, month] = today().split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(year, month - 1 + monthsAhead, 1)).toISOString().slice(0, 10);
  let date = first;

  while (isoWeekday(date) !== 1) {
    date = addDays(date, 1);
  }

  return date;
}

async function makeUser(
  role: 'EMPLOYEE' | 'HR' | 'ADMIN' = 'EMPLOYEE',
  teamId: string | null = null,
): Promise<{ id: string; token: string; name: string }> {
  const id = randomUUID();
  const firstName = `It${id.slice(0, 6)}`;

  await fx.dataSource.query(
    `INSERT INTO users (id, email, first_name, last_name, role, status, team_id, must_change_password)
     VALUES ($1, $2, $3, 'Tester', $4, 'ACTIVE', $5, false)`,
    [id, `${id}@leave-it.test`, firstName, role, teamId],
  );

  const tokens = await fx.app
    .get(TokenService)
    .issueForUser({ id, email: `${id}@leave-it.test`, role }, {});

  return { id, token: tokens.accessToken, name: `${firstName} Tester` };
}

async function makeTeam(): Promise<string> {
  const id = randomUUID();
  await fx.dataSource.query(`INSERT INTO teams (id, name) VALUES ($1, $2)`, [
    id,
    `IT Team ${id.slice(0, 8)}`,
  ]);

  return id;
}

const hrActor = (): LeaveApprover => ({ id: fx.hr.id, permissions: HR_PERMISSIONS });

function file(
  userId: string,
  leaveTypeId: string,
  startDate: string,
  endDate = startDate,
  extra: {
    durationType?: 'FULL_DAY' | 'HALF_DAY';
    halfDayPeriod?: 'FIRST_HALF' | 'SECOND_HALF';
  } = {},
): Promise<LeaveRequest> {
  return fx.leave.create({
    userId,
    leaveTypeId,
    startDate,
    endDate,
    reason: 'Integration test',
    submit: true,
    ...extra,
  });
}

async function balance(userId: string, leaveTypeId: string, year: number) {
  const rows = await fx.leave.balancesFor(userId, year);

  return rows.find((row) => row.leaveTypeId === leaveTypeId);
}

/**
 * A request's ledger rows, in a canonical order.
 *
 * Rows written in one transaction share a timestamp, so the database cannot say which came
 * first; sorting by type, then amount, then leave type keeps the comparison independent of it.
 */
async function ledger(
  requestId: string,
): Promise<{ type: string; amount: number; leaveTypeId: string }[]> {
  const rows = await fx.dataSource.query<{ type: string; amount: string; leaveTypeId: string }[]>(
    `SELECT transaction_type AS type, amount, leave_type_id AS "leaveTypeId"
       FROM leave_balance_transactions WHERE leave_request_id = $1`,
    [requestId],
  );

  return rows
    .map((row) => ({ ...row, amount: Number(row.amount) }))
    .sort(
      (left, right) =>
        left.type.localeCompare(right.type) ||
        left.amount - right.amount ||
        left.leaveTypeId.localeCompare(right.leaveTypeId),
    );
}

/** An approved request already in the past, written directly: the API refuses to file one. */
async function pastApproved(userId: string, leaveTypeId: string, date: string): Promise<string> {
  const id = randomUUID();
  const year = Number(date.slice(0, 4));

  await fx.dataSource.query(
    `INSERT INTO leave_requests (id, user_id, leave_type_id, charged_leave_type_id, leave_year, start_date, end_date,
       requested_days, reason, status, applied_at, reviewed_at, policy_verdict)
     VALUES ($1, $2, $3, $3, $4, $5, $5, 1, 'past', 'APPROVED', now(), now(), 'IN_POLICY')`,
    [id, userId, leaveTypeId, year, date],
  );
  await fx.dataSource.query(
    `INSERT INTO leave_request_days (leave_request_id, leave_date, day_fraction) VALUES ($1, $2, 1)`,
    [id, date],
  );
  await fx.dataSource.query(
    `INSERT INTO leave_balance_transactions (user_id, leave_type_id, leave_year, leave_request_id, transaction_type, amount)
     VALUES ($1, $2, $3, $4, 'USED', -1)`,
    [userId, leaveTypeId, year, id],
  );

  return id;
}

function settle<T>(work: Promise<T>[]): Promise<PromiseSettledResult<T>[]> {
  return Promise.allSettled(work);
}

function codeOf(result: PromiseSettledResult<unknown>): string | undefined {
  if (result.status === 'fulfilled') {
    return undefined;
  }

  const reason = result.reason as { getResponse?: () => unknown };
  const body = reason.getResponse?.() as { code?: string } | undefined;

  return body?.code;
}

// Each scenario makes dozens of sequential round trips to a real database.
describe.skipIf(!enabled)('leave workflow (PostgreSQL)', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    expect(process.env.DB_DATABASE).toBe(DATABASE);

    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = module.createNestApplication();
    configureApplication(app);
    await app.init();

    const dataSource = app.get<DataSource>(getDataSourceToken());

    // Fixtures that are the same for every test. Users, teams and dates are fresh per test.
    await dataSource.query(`DELETE FROM organization_settings`);
    await dataSource.query(
      `INSERT INTO organization_settings (organization_name, timezone, leave_year_start_month) VALUES ('Leave IT', 'Asia/Dhaka', 1)`,
    );

    const ensureType = async (code: string, values: string): Promise<string> => {
      const found = await dataSource.query<{ id: string }[]>(
        `SELECT id FROM leave_types WHERE code = $1`,
        [code],
      );

      if (found[0]) {
        return found[0].id;
      }

      const rows = await dataSource.query<{ id: string }[]>(
        `INSERT INTO leave_types (code, name, default_days, auto_approval, policy_tiers, monthly_limit_days, half_day_funding_order, requires_handover, display_order)
         VALUES ${values} RETURNING id`,
      );

      return rows[0]?.id ?? '';
    };

    const casual = await ensureType(
      'CASUAL',
      `('CASUAL', 'Casual Leave', 10, 'BY_NOTICE', '[{"upToDays":1,"noticeDays":3},{"upToDays":2,"noticeDays":10}]', 2, 1, true, 1)`,
    );
    const annual = await ensureType(
      'ANNUAL',
      `('ANNUAL', 'Annual Leave', 15, 'BY_NOTICE', '[{"upToDays":5,"noticeDays":21}]', NULL, 2, true, 2)`,
    );
    const sick = await ensureType(
      'SICK',
      `('SICK', 'Sick Leave', 14, 'ALWAYS', '[]', NULL, NULL, false, 3)`,
    );

    fx = {
      app,
      leave: app.get(LeaveService),
      dataSource,
      events: app.get(EventEmitter2),
      casual,
      annual,
      sick,
      hr: { id: '', token: '' },
      admin: { id: '', token: '' },
    };

    fx.hr = await makeUser('HR');
    fx.admin = await makeUser('ADMIN');
  }, 120_000);

  afterAll(async () => {
    // Notifications are published by event handlers after each commit; let the last ones
    // land before the pool closes underneath them.
    await new Promise((resolve) => setTimeout(resolve, 750));
    await fx?.app.close();
  });

  const http = () => request(fx.app.getHttpServer() as Server);

  describe('A. manual HR approval', () => {
    it('keeps every policy-compliant request pending: casual, annual and sick leave', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);

      const casual = await file(employee.id, fx.casual, monday);
      const annual = await file(employee.id, fx.annual, addDays(monday, 1));
      const sick = await file(employee.id, fx.sick, addDays(monday, 2));

      for (const filed of [casual, annual, sick]) {
        expect(filed.status).toBe('PENDING');
        expect(filed.autoApproved).toBe(false);
        expect(filed.reviewedAt).toBeNull();
      }

      // Inside the notice policy, and still pending.
      expect(casual.policyVerdict).toBe('IN_POLICY');
      expect(sick.policyVerdict).toBe('IN_POLICY');
    });

    it('deducts nothing while pending, and exactly once on approval', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      const filed = await file(employee.id, fx.annual, monday, addDays(monday, 1));

      expect((await balance(employee.id, fx.annual, year))?.used).toBe(0);
      expect((await balance(employee.id, fx.annual, year))?.reserved).toBe(2);

      const results = await settle([
        fx.leave.approve(filed.id, hrActor()),
        fx.leave.approve(filed.id, hrActor()),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(codeOf(results.find((result) => result.status === 'rejected')!)).toBe(
        'LEAVE_REQUEST_ALREADY_PROCESSED',
      );

      const after = await balance(employee.id, fx.annual, year);
      expect(after).toMatchObject({ used: 2, reserved: 0, remaining: 13 });
      expect((await ledger(filed.id)).filter((row) => row.type === 'USED')).toHaveLength(1);
    });

    it('returns the reservation and deducts nothing on rejection', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      const filed = await file(employee.id, fx.casual, monday);

      await fx.leave.reject(filed.id, hrActor(), 'Busy week');

      expect(await balance(employee.id, fx.casual, year)).toMatchObject({
        used: 0,
        reserved: 0,
        remaining: 10,
      });
    });

    it('lets only HR and administrators decide, and never the requester', async () => {
      const employee = await makeUser();
      const filed = await file(employee.id, fx.casual, mondayOf(3));

      await http()
        .post(`/api/v1/leave/requests/${filed.id}/approve`)
        .set('Authorization', `Bearer ${employee.token}`)
        .send({})
        .expect(403);
      await http()
        .post(`/api/v1/leave/requests/${filed.id}/reject`)
        .set('Authorization', `Bearer ${employee.token}`)
        .send({ comment: 'no' })
        .expect(403);

      // HR's own request is not HR's to decide.
      const own = await file(fx.hr.id, fx.casual, mondayOf(4));
      await http()
        .post(`/api/v1/leave/requests/${own.id}/approve`)
        .set('Authorization', `Bearer ${fx.hr.token}`)
        .send({})
        .expect(403);

      await http()
        .post(`/api/v1/leave/requests/${filed.id}/approve`)
        .set('Authorization', `Bearer ${fx.hr.token}`)
        .send({})
        .expect(200);
    });
  });

  describe('B. cancellation and the historical lock', () => {
    it('lets an employee cancel their own approved leave, refunding exactly once', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      const filed = await file(employee.id, fx.annual, monday);
      await fx.leave.approve(filed.id, hrActor());

      const results = await settle([
        fx.leave.cancel(filed.id, employee.id),
        fx.leave.cancel(filed.id, employee.id),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(await balance(employee.id, fx.annual, year)).toMatchObject({ used: 0, remaining: 15 });
      // Reserved, released on approval, used, and given back once on cancellation.
      expect((await ledger(filed.id)).map((row) => row.type)).toEqual([
        'RESERVED',
        'REVERSAL',
        'REVERSAL',
        'USED',
      ]);
    });

    it("refuses to cancel somebody else's request, through the API too", async () => {
      const owner = await makeUser();
      const other = await makeUser();
      const filed = await file(owner.id, fx.casual, mondayOf(3));
      await fx.leave.approve(filed.id, hrActor());

      await expect(fx.leave.cancel(filed.id, other.id)).rejects.toThrow(/your own/);
      await http()
        .post(`/api/v1/leave/requests/${filed.id}/cancel`)
        .set('Authorization', `Bearer ${fx.hr.token}`)
        .expect(403);
    });

    it('lets HR cancel approved leave only with the employee’s agreement', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      const filed = await file(employee.id, fx.annual, monday);
      await fx.leave.approve(filed.id, hrActor());

      const asked = await fx.leave.proposeCancellation(filed.id, hrActor(), 'Audit week');

      // Asking changes nothing: still approved, still spent.
      expect(asked.status).toBe('APPROVED');
      expect((await balance(employee.id, fx.annual, year))?.used).toBe(1);

      // Only the employee can give the agreement.
      await expect(fx.leave.respondToProposal(filed.id, fx.hr.id, true)).rejects.toThrow(
        /Only the employee/,
      );

      const agreed = await fx.leave.respondToProposal(filed.id, employee.id, true);
      expect(agreed.status).toBe('CANCELLED');
      expect((await balance(employee.id, fx.annual, year))?.used).toBe(0);

      // A second answer finds nothing to agree to and refunds nothing.
      await expect(fx.leave.respondToProposal(filed.id, employee.id, true)).rejects.toThrow();
      expect((await ledger(filed.id)).filter((row) => row.type === 'REVERSAL')).toHaveLength(2);
    });

    it('makes past leave read-only: no cancel, no HR cancellation, no change', async () => {
      const employee = await makeUser();
      const pastId = await pastApproved(employee.id, fx.annual, addDays(today(), -1));

      await expect(fx.leave.cancel(pastId, employee.id)).rejects.toMatchObject({
        response: { code: 'LEAVE_HISTORICAL' },
      });
      await expect(fx.leave.proposeCancellation(pastId, hrActor(), 'x')).rejects.toMatchObject({
        response: { code: 'LEAVE_HISTORICAL' },
      });
      await expect(fx.leave.requestCancellation(pastId, employee.id)).rejects.toMatchObject({
        response: { code: 'LEAVE_HISTORICAL' },
      });

      const shown = await fx.leave.findOne(pastId);
      expect(shown.lockState).toBe('HISTORICAL');
      expect(shown.status).toBe('APPROVED');
    });

    it('refuses to approve or reject a pending request whose dates have passed', async () => {
      const employee = await makeUser();
      const pastId = await pastApproved(employee.id, fx.casual, addDays(today(), -2));
      await fx.dataSource.query(`UPDATE leave_requests SET status = 'PENDING' WHERE id = $1`, [
        pastId,
      ]);

      await expect(fx.leave.approve(pastId, hrActor())).rejects.toMatchObject({
        response: { code: 'LEAVE_HISTORICAL' },
      });
      await expect(fx.leave.reject(pastId, hrActor(), 'late')).rejects.toMatchObject({
        response: { code: 'LEAVE_HISTORICAL' },
      });
    });

    it('refuses to cancel a multi-day leave that has started, so past days are never refunded', async () => {
      const employee = await makeUser();
      const start = addDays(today(), -1);
      const id = await pastApproved(employee.id, fx.annual, start);
      await fx.dataSource.query(`UPDATE leave_requests SET end_date = $2 WHERE id = $1`, [
        id,
        addDays(today(), 3),
      ]);

      expect((await fx.leave.findOne(id)).lockState).toBe('IN_PROGRESS');
      await expect(fx.leave.cancel(id, employee.id)).rejects.toMatchObject({
        response: { code: 'LEAVE_IN_PROGRESS' },
      });
    });
  });

  describe('C. score', () => {
    it('costs nothing in policy, ten for a late request, and nothing once cancelled', async () => {
      const employee = await makeUser();
      // Two days of casual leave with five days' notice: the band wants ten.
      const start = addDays(today(), 5);
      const end = addDays(start, isoWeekday(start) >= 5 ? 3 : 1);
      const late = await file(employee.id, fx.casual, start, end);
      expect(late.policyVerdict).toBe('OUT_OF_POLICY');

      const month = start.slice(0, 7);
      const scores = fx.app.get(LeaveScoreService);
      expect((await scores.scoreFor(employee.id, month)).score).toBe(90);

      await fx.leave.cancel(late.id, employee.id);
      const after = await scores.scoreFor(employee.id, month);
      expect(after.score).toBe(100);
      expect(after.missingHandoverCount).toBe(0);
    });

    it('refuses to record a handover: the deduction is disabled', async () => {
      const employee = await makeUser();
      const filed = await file(employee.id, fx.casual, mondayOf(3));
      await fx.leave.approve(filed.id, hrActor());

      await http()
        .put(`/api/v1/leave/requests/${filed.id}/handover`)
        .set('Authorization', `Bearer ${fx.admin.token}`)
        .send({ done: false })
        .expect(400);
      expect((await fx.leave.findOne(filed.id)).handover).toBeNull();
    });
  });

  describe('D. the monthly casual-leave allowance', () => {
    it('counts half days as half, pending included, and refuses past 2 days', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);

      await file(employee.id, fx.casual, monday);
      await file(employee.id, fx.casual, addDays(monday, 1), addDays(monday, 1), {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
      });
      const third = await file(employee.id, fx.casual, addDays(monday, 2), addDays(monday, 2), {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'SECOND_HALF',
      });

      // 1 + 0.5 + 0.5 = 2: the allowance is used, pending though all three are.
      await expect(file(employee.id, fx.casual, addDays(monday, 3))).rejects.toMatchObject({
        response: { code: 'LEAVE_MONTHLY_LIMIT_EXCEEDED' },
      });

      // Rejecting one releases its share.
      await fx.leave.reject(third.id, hrActor(), 'No');
      const refiled = await file(employee.id, fx.casual, addDays(monday, 3), addDays(monday, 3), {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
      });
      expect(refiled.status).toBe('PENDING');

      // A different month starts from nothing.
      expect((await file(employee.id, fx.casual, mondayOf(4))).status).toBe('PENDING');
    });

    it('cannot be exceeded by simultaneous submissions', async () => {
      const employee = await makeUser();
      const monday = mondayOf(5);

      await file(employee.id, fx.casual, monday);
      // 1 day used; each of these fits alone, both together would make 3.
      const results = await settle([
        file(employee.id, fx.casual, addDays(monday, 1)),
        file(employee.id, fx.casual, addDays(monday, 2)),
        file(employee.id, fx.casual, addDays(monday, 3)),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(
        results.filter((result) => codeOf(result) === 'LEAVE_MONTHLY_LIMIT_EXCEEDED'),
      ).toHaveLength(2);
    });

    it('cannot overdraw a balance through simultaneous submissions', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      await fx.leave.setAllocation(employee.id, fx.annual, 2, fx.admin.id, year);

      const results = await settle([
        file(employee.id, fx.annual, monday, addDays(monday, 1)),
        file(employee.id, fx.annual, addDays(monday, 2), addDays(monday, 3)),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(codeOf(results.find((result) => result.status === 'rejected')!)).toBe(
        'INSUFFICIENT_LEAVE_BALANCE',
      );
    });
  });

  describe('E. half days', () => {
    it('pays a half day from casual leave, and falls back to annual leave without splitting', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      const half = { durationType: 'HALF_DAY', halfDayPeriod: 'FIRST_HALF' } as const;

      const fromCasual = await file(employee.id, fx.annual, monday, monday, half);
      expect(fromCasual.chargedLeaveType.code).toBe('CASUAL');
      expect(fromCasual.requestedDays).toBe(0.5);

      // Casual leave down to 0.25: not enough for half a day, so the whole half is annual.
      await fx.leave.setAllocation(employee.id, fx.casual, 0.75, fx.admin.id, year);
      const fromAnnual = await file(
        employee.id,
        fx.casual,
        addDays(monday, 7),
        addDays(monday, 7),
        half,
      );
      expect(fromAnnual.chargedLeaveType.code).toBe('ANNUAL');
      expect(fromAnnual.projectedChargedLeaveType?.code).toBe('ANNUAL');

      const preview = await fx.leave.preview(employee.id, {
        leaveTypeId: fx.casual,
        startDate: addDays(monday, 14),
        endDate: addDays(monday, 14),
        durationType: 'HALF_DAY',
        halfDayPeriod: 'SECOND_HALF',
      });
      expect(preview.chargedLeaveType?.code).toBe('ANNUAL');
      expect(preview.deductionMessage).toContain('You do not have sufficient Casual Leave balance');
    });

    it('refuses a half day when neither balance can pay', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      await fx.leave.setAllocation(employee.id, fx.casual, 0, fx.admin.id, year);
      await fx.leave.setAllocation(employee.id, fx.annual, 0, fx.admin.id, year);

      await expect(
        file(employee.id, fx.casual, monday, monday, {
          durationType: 'HALF_DAY',
          halfDayPeriod: 'FIRST_HALF',
        }),
      ).rejects.toMatchObject({ response: { code: 'INSUFFICIENT_LEAVE_BALANCE' } });
    });

    it('re-chooses the source at approval and tells the employee it changed', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      const filed = await file(employee.id, fx.casual, monday, monday, {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
      });
      expect(filed.chargedLeaveType.code).toBe('CASUAL');

      // Casual leave is spent elsewhere before HR gets to it.
      await fx.leave.setAllocation(employee.id, fx.casual, 0, fx.admin.id, year);

      const decided = new Promise<{ deductionNote?: string | null }>((resolve) => {
        fx.events.once('notify.leave.decided', resolve);
      });
      const approved = await fx.leave.approve(filed.id, hrActor());

      expect(approved.chargedLeaveType.code).toBe('ANNUAL');
      expect(approved.projectedChargedLeaveType?.code).toBe('CASUAL');
      expect((await decided).deductionNote).toMatch(/Annual Leave instead of Casual Leave/);
      expect(await balance(employee.id, fx.annual, year)).toMatchObject({
        used: 0.5,
        remaining: 14.5,
      });
      expect((await balance(employee.id, fx.casual, year))?.used).toBe(0);

      const rows = await ledger(filed.id);
      // Reserved against casual, released from casual, charged to annual.
      expect(rows).toEqual([
        { type: 'RESERVED', amount: -0.5, leaveTypeId: fx.casual },
        { type: 'REVERSAL', amount: 0.5, leaveTypeId: fx.casual },
        { type: 'USED', amount: -0.5, leaveTypeId: fx.annual },
      ]);
    });

    it('adds two half days up to exactly one day, and counts usage correctly', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const year = Number(monday.slice(0, 4));
      const a = await file(employee.id, fx.casual, monday, monday, {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
      });
      // The same date's other half is not an overlap.
      const b = await file(employee.id, fx.casual, monday, monday, {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'SECOND_HALF',
      });
      const pending = await file(employee.id, fx.annual, addDays(monday, 7));
      const rejected = await file(employee.id, fx.annual, addDays(monday, 8));
      await fx.leave.approve(a.id, hrActor());
      await fx.leave.approve(b.id, hrActor());
      await fx.leave.reject(rejected.id, hrActor(), 'no');

      expect((await balance(employee.id, fx.casual, year))?.used).toBe(1);

      const usage = await fx.leave.usage(employee.id, year);
      expect(usage).toMatchObject({
        halfDayCount: 2,
        fullDayCount: 0,
        consumedDays: 1,
        pendingDays: 1,
      });
      expect(usage.byType.find((row) => row.leaveTypeCode === 'CASUAL')?.consumedDays).toBe(1);
      expect(usage.records.find((row) => row.requestId === rejected.id)?.status).toBe('REJECTED');
      expect(usage.records.some((row) => row.requestId === pending.id)).toBe(true);

      // And cancelling one half refunds exactly half a day.
      await fx.leave.cancel(b.id, employee.id);
      expect((await balance(employee.id, fx.casual, year))?.used).toBe(0.5);
    });
  });

  describe('F. teams and conflicts', () => {
    it('warns the employee, lets everybody submit, and groups the clash for HR', async () => {
      const team = await makeTeam();
      const [a, b, c] = [
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
      ];
      const outsider = await makeUser('EMPLOYEE', await makeTeam());
      const date = mondayOf(3);

      const first = await file(a.id, fx.annual, date);
      await fx.leave.approve(first.id, hrActor());

      const preview = await fx.leave.preview(b.id, {
        leaveTypeId: fx.annual,
        startDate: date,
        endDate: date,
        durationType: 'FULL_DAY',
      });
      expect(preview.teamConflict?.message).toBe(
        'One of your team members is already on leave on your selected date. Please coordinate with your team before submitting your request.',
      );
      expect(preview.teamConflict?.approved[0]?.employeeName).toBe(a.name);
      expect(preview.blockers).toEqual([]);

      const second = await file(b.id, fx.annual, date);
      const third = await file(c.id, fx.casual, date, date, {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
      });
      await file(outsider.id, fx.annual, date);

      const groups = await fx.leave.teamConflicts({ teamId: team });
      expect(groups).toHaveLength(1);
      expect(groups[0]).toMatchObject({ approvedCount: 1, pendingCount: 2, dates: [date] });
      expect(groups[0]?.requests.map((entry) => entry.requestId).sort()).toEqual(
        [first.id, second.id, third.id].sort(),
      );
      expect(groups[0]?.requests[0]?.requestId).toBe(first.id);
    });

    it('lets one approval through per team and date, even when approved at the same moment', async () => {
      const team = await makeTeam();
      const [a, b] = [await makeUser('EMPLOYEE', team), await makeUser('EMPLOYEE', team)];
      const date = mondayOf(3);
      const ra = await file(a.id, fx.annual, date);
      const rb = await file(b.id, fx.casual, date, date, {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'SECOND_HALF',
      });

      const results = await settle([
        fx.leave.approve(ra.id, hrActor()),
        fx.leave.approve(rb.id, hrActor()),
      ]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(codeOf(results.find((result) => result.status === 'rejected')!)).toBe(
        'TEAM_CAPACITY_REACHED',
      );
    });

    it('allows opposite half days, and an explicit, audited HR exception', async () => {
      const team = await makeTeam();
      const [a, b, c] = [
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
      ];
      const date = mondayOf(3);
      const morning = await file(a.id, fx.casual, date, date, {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
      });
      const afternoon = await file(b.id, fx.casual, date, date, {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'SECOND_HALF',
      });
      await fx.leave.approve(morning.id, hrActor());
      // Morning and afternoon never leave the team two short at once.
      await fx.leave.approve(afternoon.id, hrActor());

      const full = await file(c.id, fx.annual, date);
      await expect(fx.leave.approve(full.id, hrActor())).rejects.toMatchObject({
        response: { code: 'TEAM_CAPACITY_REACHED' },
      });
      await expect(
        fx.leave.approve(full.id, hrActor(), { overrideTeamCapacity: true }),
      ).rejects.toThrow(/reason is required/);

      const approved = await fx.leave.approve(full.id, hrActor(), {
        overrideTeamCapacity: true,
        overrideReason: 'Client freeze lifted; cover arranged.',
      });
      expect(approved.capacityOverride?.reason).toBe('Client freeze lifted; cover arranged.');

      const [audit] = await fx.dataSource.query<
        { new_values: { conflictingRequestIds: string[]; teamId: string } }[]
      >(
        `SELECT new_values FROM audit_logs WHERE action = 'LEAVE_TEAM_CAPACITY_OVERRIDDEN' AND entity_id = $1`,
        [full.id],
      );
      expect(audit?.new_values.teamId).toBe(team);
      expect(audit?.new_values.conflictingRequestIds.sort()).toEqual(
        [morning.id, afternoon.id].sort(),
      );

      expect((await fx.leave.teamConflicts({ teamId: team }))[0]?.capacityExceeded).toBe(true);
    });

    it('rejects exactly the conflicting pending requests, atomically, and nothing else', async () => {
      const team = await makeTeam();
      const [a, b, c, d] = [
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
      ];
      const outsider = await makeUser('EMPLOYEE', await makeTeam());
      const date = mondayOf(3);
      const kept = await file(a.id, fx.annual, date);
      const pendingB = await file(b.id, fx.annual, date, addDays(date, 1));
      const pendingC = await file(c.id, fx.casual, date);
      const otherDate = await file(d.id, fx.annual, addDays(date, 2));
      const otherTeam = await file(outsider.id, fx.annual, date);

      // Nothing to keep yet: the action refuses until HR approves one.
      await expect(
        fx.leave.resolveTeamConflict(hrActor(), {
          retainedRequestId: kept.id,
          rejectRequestIds: [pendingB.id],
        }),
      ).rejects.toMatchObject({ response: { code: 'TEAM_CONFLICT_RETAINED_NOT_APPROVED' } });

      await fx.leave.approve(kept.id, hrActor());

      // One unrelated request in the list and nothing at all is rejected.
      for (const stray of [otherDate.id, otherTeam.id, kept.id]) {
        await expect(
          fx.leave.resolveTeamConflict(hrActor(), {
            retainedRequestId: kept.id,
            rejectRequestIds: [pendingB.id, stray],
          }),
        ).rejects.toMatchObject({ response: { code: 'TEAM_CONFLICT_REFUSED' } });
        expect((await fx.leave.findOne(pendingB.id)).status).toBe('PENDING');
      }

      const notified: string[] = [];
      const listener = (event: { requestId: string }) => notified.push(event.requestId);
      fx.events.on('notify.leave.decided', listener);

      const result = await fx.leave.resolveTeamConflict(hrActor(), {
        retainedRequestId: kept.id,
        rejectRequestIds: [pendingB.id, pendingC.id],
      });

      expect(result.retained.status).toBe('APPROVED');
      expect(result.rejected.map((row) => row.status)).toEqual(['REJECTED', 'REJECTED']);
      expect(result.rejected[0]?.reviewComment).toBe(
        "Team leave capacity reached; another team member's leave was approved.",
      );
      expect((await fx.leave.findOne(otherDate.id)).status).toBe('PENDING');
      expect((await fx.leave.findOne(otherTeam.id)).status).toBe('PENDING');

      // A retry changes nothing and tells nobody twice.
      await expect(
        fx.leave.resolveTeamConflict(hrActor(), {
          retainedRequestId: kept.id,
          rejectRequestIds: [pendingB.id, pendingC.id],
        }),
      ).rejects.toThrow();
      fx.events.off('notify.leave.decided', listener);
      expect(notified.sort()).toEqual([pendingB.id, pendingC.id].sort());
    });

    it('keeps one team per employee and recalculates conflicts when somebody moves', async () => {
      const teamA = await makeTeam();
      const teamB = await makeTeam();
      const [a, b] = [await makeUser('EMPLOYEE', teamA), await makeUser('EMPLOYEE', teamA)];
      const date = mondayOf(3);
      await file(a.id, fx.annual, date);
      const rb = await file(b.id, fx.annual, date);

      expect(await fx.leave.teamConflicts({ teamId: teamA })).toHaveLength(1);

      await http()
        .put(`/api/v1/teams/${teamB}/members/${b.id}`)
        .set('Authorization', `Bearer ${fx.hr.token}`)
        .expect(200);

      const [row] = await fx.dataSource.query<{ team_id: string }[]>(
        `SELECT team_id FROM users WHERE id = $1`,
        [b.id],
      );
      expect(row?.team_id).toBe(teamB);
      expect(await fx.leave.teamConflicts({ teamId: teamA })).toHaveLength(0);
      expect((await fx.leave.findOne(rb.id)).team?.id).toBe(teamB);

      // Ordinary employees cannot manage teams.
      await http()
        .post('/api/v1/teams')
        .set('Authorization', `Bearer ${a.token}`)
        .send({ name: 'Nope' })
        .expect(403);
    });
  });
  describe('G. administrators can do everything HR can', () => {
    const as = (token: string) => ({ Authorization: `Bearer ${token}` });

    it('approves, rejects, and asks to cancel through the API', async () => {
      const employee = await makeUser();
      const monday = mondayOf(3);
      const toApprove = await file(employee.id, fx.annual, monday);
      const toReject = await file(employee.id, fx.annual, addDays(monday, 1));

      await http()
        .post(`/api/v1/leave/requests/${toApprove.id}/approve`)
        .set(as(fx.admin.token))
        .send({})
        .expect(200);
      await http()
        .post(`/api/v1/leave/requests/${toReject.id}/reject`)
        .set(as(fx.admin.token))
        .send({ comment: 'Release week' })
        .expect(200);
      await http()
        .post(`/api/v1/leave/requests/${toApprove.id}/propose-cancel`)
        .set(as(fx.admin.token))
        .send({ reason: 'Audit week' })
        .expect(200);

      expect((await fx.leave.findOne(toApprove.id)).proposal?.kind).toBe('CANCEL');
      expect((await fx.leave.findOne(toReject.id)).status).toBe('REJECTED');
    });

    it('sees team conflicts, authorises an exception, and rejects the rest of a group', async () => {
      const team = await makeTeam();
      const [a, b, c] = [
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
        await makeUser('EMPLOYEE', team),
      ];
      const date = mondayOf(3);
      const first = await file(a.id, fx.annual, date);
      const second = await file(b.id, fx.annual, date);
      const third = await file(c.id, fx.annual, date);

      await http()
        .post(`/api/v1/leave/requests/${first.id}/approve`)
        .set(as(fx.admin.token))
        .send({})
        .expect(200);

      const conflicts = await http()
        .get('/api/v1/leave/team-conflicts')
        .query({ teamId: team })
        .set(as(fx.admin.token))
        .expect(200);
      expect((conflicts.body as unknown[]).length).toBe(1);

      // The rule binds an administrator too, until they authorise an exception.
      await http()
        .post(`/api/v1/leave/requests/${second.id}/approve`)
        .set(as(fx.admin.token))
        .send({})
        .expect(409);
      await http()
        .post(`/api/v1/leave/requests/${second.id}/approve`)
        .set(as(fx.admin.token))
        .send({ overrideTeamCapacity: true, overrideReason: 'Cover arranged.' })
        .expect(200);

      await http()
        .post('/api/v1/leave/team-conflicts/resolve')
        .set(as(fx.admin.token))
        .send({ retainedRequestId: first.id, rejectRequestIds: [third.id] })
        .expect(200);
      expect((await fx.leave.findOne(third.id)).status).toBe('REJECTED');
    });

    it('creates teams and moves members', async () => {
      const employee = await makeUser();
      const created = await http()
        .post('/api/v1/teams')
        .set(as(fx.admin.token))
        .send({ name: `Admin Team ${randomUUID().slice(0, 8)}` })
        .expect(201);
      const teamId = (created.body as { id: string }).id;

      await http()
        .put(`/api/v1/teams/${teamId}/members/${employee.id}`)
        .set(as(fx.admin.token))
        .expect(200);
      await http()
        .patch(`/api/v1/teams/${teamId}`)
        .set(as(fx.admin.token))
        .send({ description: 'Platform' })
        .expect(200);
      await http()
        .delete(`/api/v1/teams/${teamId}/members/${employee.id}`)
        .set(as(fx.admin.token))
        .expect(200);
    });

    it('decides leave for an employee named as their own manager, as HR can', async () => {
      // Such an employee holds no approval rights; their request must still reach HR.
      const selfManaged = await makeUser();
      await fx.dataSource.query(`UPDATE users SET manager_user_id = id WHERE id = $1`, [
        selfManaged.id,
      ]);
      const forAdmin = await file(selfManaged.id, fx.casual, mondayOf(3), mondayOf(3), {
        durationType: 'HALF_DAY',
        halfDayPeriod: 'FIRST_HALF',
      });
      const forHr = await file(selfManaged.id, fx.annual, mondayOf(4));

      await http()
        .post(`/api/v1/leave/requests/${forAdmin.id}/approve`)
        .set(as(selfManaged.token))
        .send({})
        .expect(403);
      await http()
        .post(`/api/v1/leave/requests/${forAdmin.id}/approve`)
        .set(as(fx.admin.token))
        .send({})
        .expect(200);
      await http()
        .post(`/api/v1/leave/requests/${forHr.id}/approve`)
        .set(as(fx.hr.token))
        .send({})
        .expect(200);
    });

    it('decides an HR user’s own leave, which no HR colleague may', async () => {
      const colleague = await makeUser('HR');
      const hrRequest = await file(colleague.id, fx.casual, mondayOf(4));

      await http()
        .post(`/api/v1/leave/requests/${hrRequest.id}/approve`)
        .set(as(fx.hr.token))
        .send({})
        .expect(403);
      await http()
        .post(`/api/v1/leave/requests/${hrRequest.id}/approve`)
        .set(as(fx.admin.token))
        .send({})
        .expect(200);
    });
  });
});
