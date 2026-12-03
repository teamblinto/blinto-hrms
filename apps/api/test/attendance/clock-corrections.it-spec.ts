import type { AttendanceDay, AttendanceMonth, CorrectionRow, TodayStatus } from '@repo/types';
import type TestAgent from 'supertest/lib/agent';

import {
  AttendanceRecordEntity,
  AuditLogEntity,
  type UserEntity,
} from '../../src/database/entities';
import {
  createTestApp,
  freezeToday,
  login,
  makeDepartment,
  makeLeaveRequest,
  makeUser,
  setLead,
  type TestApp,
} from '../support';
import { clockDay, PDF } from './helpers';

const TODAY = '2026-12-10'; // Thursday; FIX_DAYS = Dec 10, Dec 9

describe('attendance: clock, day records, corrections, exceptions (integration)', () => {
  let t: TestApp;
  let hr: UserEntity;
  let hr2: UserEntity;
  let admin: UserEntity;
  let owner: UserEntity;
  let lead: UserEntity;
  let as: Record<'hr' | 'hr2' | 'admin' | 'owner' | 'lead', TestAgent>;

  const dayOf = async (agent: TestAgent, userId: string, date: string): Promise<AttendanceDay> => {
    const res = await agent
      .get(`/api/v1/attendance/users/${userId}/month?month=${date.slice(0, 7)}`)
      .expect(200);
    const day = (res.body as AttendanceMonth).days.find((d) => d.date === date);

    if (!day) throw new Error(`no day ${date}`);

    return day;
  };

  beforeAll(async () => {
    t = await createTestApp();
    const design = await makeDepartment(t.dataSource, { name: 'Design' });
    lead = await makeUser(t.dataSource, { departmentId: design.id, firstName: 'Lead' });
    await setLead(t.dataSource, design.id, lead.id);
    hr = await makeUser(t.dataSource, { role: 'HR', firstName: 'Hana' });
    hr2 = await makeUser(t.dataSource, { role: 'HR' });
    admin = await makeUser(t.dataSource, { role: 'ADMIN' });
    owner = await makeUser(t.dataSource, { role: 'OWNER' });
    as = {
      hr: await login(t.app, hr),
      hr2: await login(t.app, hr2),
      admin: await login(t.app, admin),
      owner: await login(t.app, owner),
      lead: await login(t.app, lead),
    };
  });

  // restoreMocks undoes spies before each test, so freeze per test.
  beforeEach(() => {
    freezeToday(t.app, TODAY, 600);
  });

  afterAll(async () => {
    await t.close();
  });

  describe('clock in / out', () => {
    it('clocks in once, out once, with audit rows', async () => {
      const me = await makeUser(t.dataSource);
      const agent = await login(t.app, me);

      const first = await agent.post('/api/v1/attendance/clock-in').expect(201);
      const status = first.body as TodayStatus;
      expect(status.day.clockIn).not.toBeNull();
      expect(status).toMatchObject({ canClockIn: false, canClockOut: true });
      expect(status.officeTime).toMatchObject({ start: 510, graceMinutes: 15 });

      const again = await agent.post('/api/v1/attendance/clock-in').expect(409);
      expect(again.body).toMatchObject({
        code: 'ALREADY_CLOCKED_IN',
        message: 'You have already clocked in today.',
      });

      const out = await agent.post('/api/v1/attendance/clock-out').expect(201);
      expect(out.body).toMatchObject({
        canClockIn: false,
        canClockOut: false,
        day: { live: false },
      });
      const twice = await agent.post('/api/v1/attendance/clock-out').expect(409);
      expect(twice.body.code).toBe('ALREADY_CLOCKED_OUT');

      const row = await t.dataSource
        .getRepository(AttendanceRecordEntity)
        .findOneByOrFail({ userId: me.id, attendanceDate: TODAY });
      expect(row).toMatchObject({ clockInSource: 'WEB', clockOutSource: 'WEB' });
      const audit = await t.dataSource.getRepository(AuditLogEntity).findBy({ actorUserId: me.id });
      expect(audit.map((a) => a.action).sort()).toEqual([
        'CLOCKED_IN',
        'CLOCKED_OUT',
        'LOGIN_SUCCEEDED',
      ]);
    });

    it('refuses clock-out before clock-in', async () => {
      const agent = await login(t.app, await makeUser(t.dataSource));
      const res = await agent.post('/api/v1/attendance/clock-out').expect(409);
      expect(res.body.code).toBe('NOT_CLOCKED_IN');
    });

    it('refuses clock-in on approved full-day leave, allows it on half-day leave', async () => {
      const onLeave = await makeUser(t.dataSource);
      await makeLeaveRequest(t.dataSource, {
        userId: onLeave.id,
        startDate: TODAY,
        status: 'APPROVED',
      });
      const agent = await login(t.app, onLeave);
      const today = await agent.get('/api/v1/attendance/today').expect(200);
      expect(today.body).toMatchObject({
        canClockIn: false,
        day: { status: 'leave', result: 'ON_LEAVE' },
      });
      const res = await agent.post('/api/v1/attendance/clock-in').expect(409);
      expect(res.body).toMatchObject({
        code: 'ON_LEAVE_TODAY',
        message: 'You are on leave today.',
      });

      const half = await makeUser(t.dataSource);
      await makeLeaveRequest(t.dataSource, {
        userId: half.id,
        startDate: TODAY,
        status: 'APPROVED',
        half: 'AM',
        leaveType: 'CASUAL',
        requestedDays: 0.5,
      });
      await (await login(t.app, half)).post('/api/v1/attendance/clock-in').expect(201);
    });

    it('a full-day approval committing during clock-in wins: 409, no row (ENGINEERING L11)', async () => {
      const me = await makeUser(t.dataSource);
      const pending = await makeLeaveRequest(t.dataSource, {
        userId: me.id,
        startDate: TODAY,
        status: 'PENDING_FINAL',
      });
      const agent = await login(t.app, me);

      // The approval: holds the person lock and approves before committing.
      const decision = t.dataSource.createQueryRunner();
      await decision.connect();
      await decision.startTransaction();
      await decision.query('SELECT pg_advisory_xact_lock(7102, hashtext($1))', [me.id]);
      await decision.query(`UPDATE leave_requests SET status = 'APPROVED' WHERE id = $1`, [
        pending.id,
      ]);
      const clocking = Promise.resolve(agent.post('/api/v1/attendance/clock-in'));
      await new Promise((r) => setTimeout(r, 400));
      await decision.commitTransaction();
      await decision.release();

      expect((await clocking).body.code).toBe('ON_LEAVE_TODAY');
      expect(
        await t.dataSource
          .getRepository(AttendanceRecordEntity)
          .existsBy({ userId: me.id, attendanceDate: TODAY }),
      ).toBe(false);
    });
  });

  describe('day records through the month endpoint', () => {
    it('derives results, late numbers, steps, leave and KPIs', async () => {
      const p = await makeUser(t.dataSource, { joinedOn: '2026-12-02' });
      await clockDay(t.dataSource, p.id, '2026-12-02', 520); // grace
      await clockDay(t.dataSource, p.id, '2026-12-03', 540); // late #1
      await clockDay(t.dataSource, p.id, '2026-12-04', 600); // after latest: late #2 review
      await clockDay(t.dataSource, p.id, '2026-12-07', 545); // late #3 → plain Late
      await makeLeaveRequest(t.dataSource, {
        userId: p.id,
        startDate: '2026-12-08',
        status: 'APPROVED',
      });
      await makeLeaveRequest(t.dataSource, {
        userId: p.id,
        startDate: '2026-12-09',
        status: 'APPROVED',
        half: 'PM',
        leaveType: 'CASUAL',
        requestedDays: 0.5,
      });
      await clockDay(t.dataSource, p.id, '2026-12-09', 500, 780);
      const agent = await login(t.app, p);

      const res = await agent.get('/api/v1/attendance/users/me/month').expect(200);
      const month = res.body as AttendanceMonth;
      expect(month).toMatchObject({
        month: '2026-12',
        firstMonth: '2026-12',
        lastMonth: '2026-12',
        start: '2026-12-02',
        end: TODAY,
      });
      expect(month.days.map((d) => [d.date, d.result, d.lateNo, d.lateStep])).toEqual([
        ['2026-12-02', 'GRACE', null, null],
        ['2026-12-03', 'LATE_ALLOWANCE', 1, 'Allowance used'],
        ['2026-12-04', 'LATE_REVIEW', 2, 'After 9:30, HR review'],
        ['2026-12-07', 'LATE', 3, 'Reminder sent'],
        ['2026-12-08', 'ON_LEAVE', null, null],
        ['2026-12-09', 'HALF_DAY_LEAVE', null, null],
        ['2026-12-10', 'NOT_CLOCKED_IN', null, null],
      ]);
      expect(month.kpis).toMatchObject({
        lateCount: 3,
        limit: 2,
        daysWithClockIn: 5,
        onTimeDays: 2,
        leaveDays: 1.5,
        correctionsWaiting: 0,
      });
      expect(month.award).toMatchObject({
        award: 'NONE',
        over: true,
        late: 3,
        limit: 2,
        closed: false,
      });
      expect(month.days.find((d) => d.date === TODAY)?.canRequestCorrection).toBe(true);
      expect(month.days.find((d) => d.date === '2026-12-09')?.canRequestCorrection).toBe(false); // half-day leave

      // Month is clamped to the joining month; another person's month is 404 for an employee.
      const clamped = await agent
        .get('/api/v1/attendance/users/me/month?month=2020-01')
        .expect(200);
      expect(clamped.body.month).toBe('2026-12');
      await agent.get(`/api/v1/attendance/users/${hr.id}/month`).expect(404);
      await agent.get('/api/v1/attendance/users/me/month?month=2026-13').expect(400);
      // The owner has no award or corrections KPI.
      const own = await as.owner.get('/api/v1/attendance/users/me/month').expect(200);
      expect(own.body).toMatchObject({ award: null, kpis: { correctionsWaiting: null } });
    });
  });

  describe('corrections', () => {
    it('one request per day, within the latest 2 working days, validated', async () => {
      const p = await makeUser(t.dataSource);
      await clockDay(t.dataSource, p.id, '2026-12-09', 560);
      const agent = await login(t.app, p);
      const send = (body: object) => agent.post('/api/v1/attendance/corrections').send(body);

      const bad = await send({
        date: '2026-12-09',
        kind: 'TIME',
        clockIn: 600,
        clockOut: 590,
        reason: 'Scan missed.',
      }).expect(400);
      expect(bad.body.details).toEqual({ clockOut: ['Clock out must be after clock in.'] });
      const future = await send({ date: TODAY, kind: 'TIME', clockIn: 610, reason: 'x' }).expect(
        400,
      );
      expect(future.body.details).toEqual({ clockIn: ['Use a time that has already passed.'] });
      const old = await send({
        date: '2026-12-08',
        kind: 'TIME',
        clockIn: 500,
        clockOut: 1020,
        reason: 'x',
      }).expect(409);
      expect(old.body.message).toBe(
        'Corrections can only be requested for the latest 2 working days',
      );

      const ok = await send({
        date: '2026-12-09',
        kind: 'TIME',
        clockIn: 505,
        clockOut: 1020,
        reason: 'Scan missed.',
      }).expect(201);
      expect(ok.body).toMatchObject({
        kind: 'TIME',
        status: 'PENDING',
        requestedIn: 505,
        requestedOut: 1020,
      });
      const dup = await send({ date: '2026-12-09', kind: 'EXCEPTION', reason: 'again' }).expect(
        409,
      );
      expect(dup.body).toMatchObject({
        code: 'CORRECTION_EXISTS',
        message: 'You have already requested a correction for this day',
      });

      await as.owner
        .post('/api/v1/attendance/corrections')
        .send({ date: TODAY, kind: 'EXCEPTION', reason: 'x' })
        .expect(403);
    });

    it('HR approves a TIME correction: record rewritten, "Corrected", audited with the original', async () => {
      const p = await makeUser(t.dataSource);
      await clockDay(t.dataSource, p.id, '2026-12-09', 600, 1020);
      const agent = await login(t.app, p);
      const created = await agent
        .post('/api/v1/attendance/corrections')
        .send({
          date: '2026-12-09',
          kind: 'TIME',
          clockIn: 505,
          clockOut: 1030,
          reason: 'Scanner was down.',
        })
        .expect(201);

      await as.lead.get('/api/v1/attendance/corrections').expect(403);
      const list = await as.hr.get('/api/v1/attendance/corrections').expect(200);
      const row = (list.body as CorrectionRow[]).find((r) => r.id === created.body.id);
      expect(row).toMatchObject({
        recordedIn: 600,
        recordedOut: 1020,
        requestedIn: 505,
        canReview: true,
        reviewerLabel: 'HR',
        canMarkAsException: true,
      });

      const approved = await as.hr
        .post(`/api/v1/attendance/corrections/${created.body.id as string}/approve`)
        .send({})
        .expect(201);
      expect(approved.body).toMatchObject({ canReview: false });
      await as.admin
        .post(`/api/v1/attendance/corrections/${created.body.id as string}/approve`)
        .send({})
        .expect(409);

      const day = await dayOf(agent, 'me', '2026-12-09');
      expect(day).toMatchObject({
        clockIn: 505,
        clockOut: 1030,
        result: 'ON_TIME',
        corrected: true,
        correction: { status: 'APPROVED' },
      });
      const record = await t.dataSource
        .getRepository(AttendanceRecordEntity)
        .findOneByOrFail({ userId: p.id, attendanceDate: '2026-12-09' });
      expect(record).toMatchObject({ clockInSource: 'CORRECTION', clockOutSource: 'CORRECTION' });
      const audit = await t.dataSource
        .getRepository(AuditLogEntity)
        .findOneByOrFail({ action: 'CORRECTION_APPROVED', entityId: created.body.id as string });
      expect(audit).toMatchObject({ actorUserId: hr.id, newValues: { status: 'APPROVED' } });
      expect(audit.oldValues).toMatchObject({
        status: 'PENDING',
        date: '2026-12-09',
        requestedIn: 505,
        reason: 'Scanner was down.',
      });
      expect(audit.oldValues?.clockInAt).not.toBeNull();
    });

    it('review rights follow "above": HR cannot review HR, Admin can', async () => {
      await clockDay(t.dataSource, hr2.id, TODAY, 600, null);
      const created = await as.hr2
        .post('/api/v1/attendance/corrections')
        .send({ date: TODAY, kind: 'TIME', clockIn: 505, reason: 'Forgot.' })
        .expect(201);
      const id = created.body.id as string;

      const forHr = await as.hr.get('/api/v1/attendance/corrections').expect(200);
      expect((forHr.body as CorrectionRow[]).find((r) => r.id === id)).toMatchObject({
        canReview: false,
        reviewerLabel: 'Admin',
      });
      await as.hr.post(`/api/v1/attendance/corrections/${id}/approve`).send({}).expect(403);
      await as.hr2.post(`/api/v1/attendance/corrections/${id}/approve`).send({}).expect(403);
      await as.lead.post(`/api/v1/attendance/corrections/${id}/approve`).send({}).expect(404);

      const rejected = await as.admin
        .post(`/api/v1/attendance/corrections/${id}/reject`)
        .send({ reason: '  ' })
        .expect(400);
      expect(rejected.body.details).toEqual({ reason: ['This field is required.'] });
      await as.admin
        .post(`/api/v1/attendance/corrections/${id}/reject`)
        .send({ reason: 'No proof.' })
        .expect(201);
      const day = await dayOf(as.hr2, 'me', TODAY);
      expect(day).toMatchObject({
        correction: { status: 'REJECTED', decisionNote: 'No proof.' },
        canRequestCorrection: false,
        corrected: false,
      });
    });

    it('approve as exception keeps the time and counts the day on time; note visibility', async () => {
      const p = await makeUser(t.dataSource, { firstName: 'Ola' });
      await clockDay(t.dataSource, p.id, '2026-12-09', 600, 1020);
      const agent = await login(t.app, p);
      const created = await agent
        .post('/api/v1/attendance/corrections')
        .send({
          date: '2026-12-09',
          kind: 'TIME',
          clockIn: 505,
          clockOut: 1020,
          reason: 'Client visit.',
        })
        .expect(201);

      await as.hr
        .post(`/api/v1/attendance/corrections/${created.body.id as string}/approve`)
        .send({ asException: true, note: 'Confirmed.' })
        .expect(201);

      const own = await dayOf(agent, 'me', '2026-12-09');
      expect(own).toMatchObject({
        clockIn: 600,
        result: 'EXCEPTION',
        status: 'ok',
        corrected: false,
        exception: { note: 'Allowed by HR.' },
        correction: { approvedAsException: true },
      });
      const seen = await dayOf(as.hr, p.id, '2026-12-09');
      expect(seen.exception?.note).toBe(`Allowed by Hana ${hr.lastName}: Client visit. Confirmed.`);
    });

    it('an exception request carries evidence; approving stores an exception', async () => {
      const p = await makeUser(t.dataSource);
      const agent = await login(t.app, p);
      const file = await agent
        .post('/api/v1/files')
        .field('purpose', 'CORRECTION_EVIDENCE')
        .attach('file', PDF, 'pass.pdf')
        .expect(201);
      const created = await agent
        .post('/api/v1/attendance/corrections')
        .send({
          date: '2026-12-09',
          kind: 'EXCEPTION',
          reason: 'Off-site work.',
          evidenceFileId: file.body.id,
        })
        .expect(201);
      expect(created.body).toMatchObject({ kind: 'EXCEPTION', requestedIn: null });

      const rows = await as.hr.get('/api/v1/attendance/corrections').expect(200);
      expect((rows.body as CorrectionRow[]).find((r) => r.id === created.body.id)).toMatchObject({
        evidence: { name: 'pass.pdf' },
        canMarkAsException: false,
        recordedIn: null,
      });
      await as.hr
        .post(`/api/v1/attendance/corrections/${created.body.id as string}/approve`)
        .send({})
        .expect(201);
      const seen = await dayOf(as.hr, p.id, '2026-12-09');
      expect(seen).toMatchObject({
        result: 'EXCEPTION',
        exception: { evidence: { name: 'pass.pdf' } },
      });
      expect(seen.exception?.note).toContain('(pass.pdf): Off-site work.');
    });
  });

  describe('mark as exception', () => {
    it('HR excuses a missed day for someone below; refuses repeats, peers and on-time days', async () => {
      const p = await makeUser(t.dataSource);
      await clockDay(t.dataSource, p.id, '2026-12-08', 500);
      const mark = (agent: TestAgent, body: object) =>
        agent.post('/api/v1/attendance/exceptions').send(body);

      const before = await dayOf(as.hr, p.id, '2026-12-07');
      expect(before).toMatchObject({ result: 'NOT_CLOCKED_IN', canMarkException: true });

      const res = await mark(as.hr, {
        userId: p.id,
        date: '2026-12-07',
        reason: 'HRMS fault.',
      }).expect(201);
      expect(res.body).toMatchObject({
        date: '2026-12-07',
        result: 'EXCEPTION',
        canMarkException: false,
      });
      expect(
        (await mark(as.hr, { userId: p.id, date: '2026-12-07', reason: 'again' }).expect(409)).body
          .code,
      ).toBe('ALREADY_EXCUSED');
      expect(
        (await mark(as.hr, { userId: p.id, date: '2026-12-08', reason: 'x' }).expect(400)).body
          .code,
      ).toBe('NOT_EXCUSABLE');
      await mark(as.hr, { userId: hr2.id, date: '2026-12-07', reason: 'x' }).expect(403);
      await mark(as.lead, { userId: p.id, date: '2026-12-04', reason: 'x' }).expect(403);
      await mark(as.hr, { userId: p.id, date: '2026-12-04', reason: '' }).expect(400);

      const audit = await t.dataSource
        .getRepository(AuditLogEntity)
        .findOneByOrFail({ action: 'ATTENDANCE_EXCEPTION_MARKED', actorUserId: hr.id });
      expect(audit.oldValues).toMatchObject({
        userId: p.id,
        date: '2026-12-07',
        result: 'NOT_CLOCKED_IN',
      });
    });
  });
});
