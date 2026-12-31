import type {
  AttendanceMonth,
  AttendanceScore,
  ClockRow,
  AttendanceExport,
  AttendanceWarning,
  LateOverview,
  LateRecord,
  MonthlyAttendance,
  RosterResponse,
  WhereaboutsRow,
} from '@repo/types';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';

import { JOB_LOCK, runExclusive } from '../../src/common/jobs';
import {
  ApiKeyEntity,
  AttendanceCorrectionEntity,
  AuditLogEntity,
  MonthlyAwardEntity,
  type UserEntity,
} from '../../src/database/entities';
import { mintApiKey } from '../../src/modules/api-keys/api-key-format';
import { AttendanceQueryService } from '../../src/modules/attendance/attendance-query.service';
import { AwardsService } from '../../src/modules/attendance/awards.service';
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
import { clockDay } from './helpers';

const TODAY = '2026-12-10';

describe('attendance: team views, awards, scores (integration)', () => {
  let t: TestApp;
  let http: Parameters<typeof request>[0];
  let hr: UserEntity;
  let lead: UserEntity;
  let late: UserEntity; // Design, four late days
  let steady: UserEntity; // Design, on time
  let away: UserEntity; // Engineering, on leave today
  let loner: UserEntity; // no department, not a lead
  let owner: UserEntity;
  let as: Record<'hr' | 'lead' | 'loner' | 'owner', TestAgent>;

  beforeAll(async () => {
    t = await createTestApp();
    http = t.app.getHttpServer() as Parameters<typeof request>[0];
    const design = await makeDepartment(t.dataSource, { name: 'Design' });
    const eng = await makeDepartment(t.dataSource, { name: 'Engineering' });
    lead = await makeUser(t.dataSource, { departmentId: design.id, firstName: 'Lena' });
    await setLead(t.dataSource, design.id, lead.id);
    late = await makeUser(t.dataSource, { departmentId: design.id, firstName: 'Lars' });
    steady = await makeUser(t.dataSource, { departmentId: design.id, firstName: 'Sara' });
    away = await makeUser(t.dataSource, { departmentId: eng.id, firstName: 'Ava' });
    loner = await makeUser(t.dataSource, { firstName: 'Lou' });
    hr = await makeUser(t.dataSource, { role: 'HR', firstName: 'Hana' });
    owner = await makeUser(t.dataSource, { role: 'OWNER', firstName: 'Omar' });

    for (const [date, m] of [
      ['2026-12-01', 500],
      ['2026-12-02', 540],
      ['2026-12-03', 545],
      ['2026-12-04', 600],
      ['2026-12-07', 500],
      ['2026-12-09', 500],
    ] as const) {
      await clockDay(t.dataSource, late.id, date, m);
    }
    await clockDay(t.dataSource, late.id, TODAY, 600, null); // live, after the latest arrival
    await clockDay(t.dataSource, steady.id, '2026-12-09', 505);
    await clockDay(t.dataSource, steady.id, TODAY, 505, 700); // left already
    await makeLeaveRequest(t.dataSource, { userId: away.id, startDate: TODAY, status: 'APPROVED' });

    as = {
      hr: await login(t.app, hr),
      lead: await login(t.app, lead),
      loner: await login(t.app, loner),
      owner: await login(t.app, owner),
    };
  });

  beforeEach(() => {
    freezeToday(t.app, TODAY, 600);
  });

  afterAll(async () => {
    await t.close();
  });

  describe('roster', () => {
    it('canManage: everyone on the date, filters, KPIs, working-day navigation', async () => {
      const res = await as.hr.get('/api/v1/attendance/roster?date=2026-12-09').expect(200);
      const roster = res.body as RosterResponse;
      expect(roster).toMatchObject({
        date: '2026-12-09',
        previousWorkingDay: '2026-12-08',
        nextWorkingDay: TODAY,
        isWorkingDay: true,
        poolSize: 7,
      });
      expect(roster.rows.map((r) => r.person.id)).toContain(hr.id);
      expect(roster.kpis).toEqual({
        clockedIn: 2,
        total: 7,
        onTime: 2,
        grace: 0,
        late: 0,
        onLeave: 0,
        notClockedIn: 5,
      });

      const design = await as.hr
        .get(`/api/v1/attendance/roster?date=${TODAY}&departmentId=${lead.departmentId ?? ''}`)
        .expect(200);
      expect(
        (design.body as RosterResponse).rows.map((r) => r.person.fullName.split(' ')[0]),
      ).toEqual(['Sara', 'Lars', 'Lena']); // on time, late, not in yet
      const one = await as.hr
        .get(
          `/api/v1/attendance/roster?departmentId=${lead.departmentId ?? ''}&userId=${steady.id}`,
        )
        .expect(200);
      expect((one.body as RosterResponse).rows).toHaveLength(1);
      const ignored = await as.hr
        .get(`/api/v1/attendance/roster?departmentId=${lead.departmentId ?? ''}&userId=${away.id}`)
        .expect(200);
      expect((ignored.body as RosterResponse).rows).toHaveLength(3);

      const todayRoster = (await as.hr.get('/api/v1/attendance/roster').expect(200))
        .body as RosterResponse;
      expect(todayRoster.kpis).toEqual({
        clockedIn: 2,
        total: 7,
        onTime: 1,
        grace: 0,
        late: 1,
        onLeave: 1,
        notClockedIn: 4,
      });
      expect(todayRoster.nextWorkingDay).toBeNull();
      const lars = todayRoster.rows.find((r) => r.person.id === late.id);
      expect(lars).toMatchObject({ lateThisMonth: 4, lateAction: 'WARN' });
      expect(lars?.day).toMatchObject({
        live: true,
        result: 'LATE_REVIEW',
        lateNo: 4,
        lateStep: 'Coaching notice to employee, lead and HR',
      });

      const weekend = (await as.hr.get('/api/v1/attendance/roster?date=2026-12-06').expect(200))
        .body as RosterResponse;
      expect(weekend).toMatchObject({ isWorkingDay: false, rows: [] });
    });

    it('a lead sees their team without themselves; filters ignored; others refused', async () => {
      const res = await as.lead
        .get(`/api/v1/attendance/roster?departmentId=${away.departmentId ?? ''}`)
        .expect(200);
      const roster = res.body as RosterResponse;
      expect(roster.rows.map((r) => r.person.id).sort()).toEqual([late.id, steady.id].sort());
      expect(roster.rows.every((r) => !r.day.canMarkException)).toBe(true);
      expect(roster.rows.find((r) => r.person.id === late.id)?.lateAction).toBe('VIEW');
      await as.loner.get('/api/v1/attendance/roster').expect(403);
      const future = await as.hr.get('/api/v1/attendance/roster?date=2026-12-11').expect(400);
      expect(future.body.details).toEqual({ date: ['Choose today or an earlier date.'] });
    });
  });

  it('late arrivals: everyone, the step of each person and the record of one', async () => {
    const res = (await as.hr.get('/api/v1/attendance/late').expect(200)).body as LateOverview;
    expect(res).toMatchObject({ limit: 2, warnFrom: 5, warnings: [] });
    expect(res.rows[0]).toMatchObject({
      person: { id: late.id },
      lateThisMonth: 4,
      lateThisYear: 4,
      lastLateDay: TODAY,
      step: { kind: 'warn', text: 'Coaching notice sent' },
      warningDue: false,
      lateAction: 'WARN',
    });
    expect(res.rows.map((r) => r.person.id)).not.toContain(owner.id);
    const mine = (await as.lead.get('/api/v1/attendance/late').expect(200)).body as LateOverview;
    expect(mine.rows.map((r) => r.person.id).sort()).toEqual([late.id, steady.id].sort());
    await as.loner.get('/api/v1/attendance/late').expect(403);

    const record = (await as.lead.get(`/api/v1/attendance/late/${late.id}`).expect(200))
      .body as LateRecord;
    expect(record).toMatchObject({
      lateThisMonth: 4,
      canWarn: false,
      managerName: `${lead.firstName} ${lead.lastName}`,
    });
    expect(record.days.map((d) => [d.day.date, d.lateBy, d.day.lateNo])).toEqual([
      [TODAY, 90, 4],
      ['2026-12-04', 90, 3],
      ['2026-12-03', 35, 2],
      ['2026-12-02', 30, 1],
    ]);
    await as.lead.get(`/api/v1/attendance/late/${away.id}`).expect(404);
    await as.hr.get(`/api/v1/attendance/late/${owner.id}`).expect(404);
  });

  it('a warning: issued, answered, decided and read, with every step kept', async () => {
    const asLate = await login(t.app, late);
    const issue = (agent: TestAgent, userId: string, message = 'Please be on time.') =>
      agent.post('/api/v1/attendance/warnings').send({ userId, message });
    await issue(as.lead, late.id).expect(403);
    await issue(as.hr, late.id, '  ').expect(400);
    await issue(as.hr, steady.id).expect(409); // nothing late
    await issue(as.hr, hr.id).expect(403);
    const record = (await issue(as.hr, late.id).expect(201)).body as LateRecord;
    const id = record.warnings[0]!.id;
    expect(record).toMatchObject({ canWarn: false, warnings: [{ status: 'ISSUED', lateDays: 4 }] });
    expect(record.warnings[0]?.days).toHaveLength(4);
    await issue(as.hr, late.id).expect(409);

    const mine = (await asLate.get('/api/v1/attendance/warnings/mine').expect(200))
      .body as AttendanceWarning[];
    expect(mine).toMatchObject([{ id, status: 'ISSUED', acknowledged: false, canDecide: false }]);
    expect((await asLate.get('/api/v1/notifications').expect(200)).body.items).toContainEqual(
      expect.objectContaining({ key: `w:${id}:ISSUED`, cta: 'Respond' }),
    );
    const steadyAgent = await login(t.app, steady);
    await steadyAgent
      .post(`/api/v1/attendance/warnings/${id}/response`)
      .send({ text: 'Not mine.' })
      .expect(404);
    await asLate
      .post(`/api/v1/attendance/warnings/${id}/response`)
      .send({ text: 'Road work on my route.' })
      .expect(200);
    await asLate
      .post(`/api/v1/attendance/warnings/${id}/response`)
      .send({ text: 'Again.' })
      .expect(409);
    expect((await as.hr.get('/api/v1/nav-counts').expect(200)).body).toMatchObject({
      teamattendance: 1,
    });

    const decide = (agent: TestAgent, body: object) =>
      agent.post(`/api/v1/attendance/warnings/${id}/decision`).send(body);
    await decide(as.lead, { confirm: true, note: null }).expect(403);
    await decide(as.hr, { confirm: false, note: '' }).expect(400);
    await decide(as.hr, { confirm: true, note: 'Explanation noted.' }).expect(200);
    await decide(as.hr, { confirm: false, note: 'Changed my mind.' }).expect(409);
    const read = (await asLate.post(`/api/v1/attendance/warnings/${id}/read`).expect(200))
      .body as AttendanceWarning[];
    expect(read[0]).toMatchObject({ status: 'CONFIRMED', acknowledged: true });
    expect(read[0]?.events.map((e) => [e.kind, e.byName.split(' ')[0]])).toEqual([
      ['ISSUED', 'Hana'],
      ['RESPONDED', 'Lars'],
      ['CONFIRMED', 'Hana'],
      ['READ', 'Lars'],
    ]);
    const after = (await as.hr.get('/api/v1/attendance/late').expect(200)).body as LateOverview;
    expect(after.warnings).toHaveLength(1);
    expect(after.rows[0]).toMatchObject({
      lateAction: 'VIEW',
      step: { text: 'Warning confirmed' },
    });
  });

  it('monthly counts of everyone, and the export for the CSV', async () => {
    const m = (await as.hr.get('/api/v1/attendance/monthly').expect(200)).body as MonthlyAttendance;
    expect(m).toMatchObject({ month: '2026-12', lastMonth: '2026-12', lateLimit: 2 });
    expect(m.rows.map((r) => r.person.id)).not.toContain(hr.id);
    expect(m.rows.find((r) => r.person.id === late.id)?.counts).toEqual({
      onTime: 3,
      grace: 0,
      late: 4,
      noClockIn: 1,
      onLeave: 0,
    });
    expect(m.rows.find((r) => r.person.id === away.id)?.counts?.onLeave).toBe(1);
    const team = (await as.lead.get('/api/v1/attendance/monthly').expect(200))
      .body as MonthlyAttendance;
    expect(team.rows).toHaveLength(2);
    await as.loner.get('/api/v1/attendance/monthly').expect(403);

    const csv = (await as.hr.get('/api/v1/attendance/export?month=2026-12').expect(200))
      .body as AttendanceExport;
    expect(csv.rows).toContainEqual([
      late.firstName + ' ' + late.lastName,
      late.employeeCode,
      'Design',
      '2026-12-02',
      '9:00 AM',
      '5:00 PM',
      '6h 45m',
      'Late',
    ]);
    await as.lead.get('/api/v1/attendance/export?month=2026-12').expect(403);
    await as.hr.get('/api/v1/attendance/export').expect(400);
  });

  it('workforce: whereabouts without times; clock list only for canManage', async () => {
    const res = await as.lead.get('/api/v1/attendance/workforce').expect(200);
    const rows = res.body as WhereaboutsRow[];
    // Me, my department first, then in office, then name.
    expect(rows[0]?.person.id).toBe(lead.id);
    expect(rows.slice(1, 3).map((r) => [r.person.id, r.where])).toEqual([
      [late.id, 'IN_OFFICE'],
      [steady.id, 'LEFT'],
    ]);
    expect(rows.find((r) => r.person.id === away.id)?.where).toBe('ON_LEAVE');
    expect(JSON.stringify(rows)).not.toContain('clockIn');

    await as.loner.get('/api/v1/attendance/workforce/clock').expect(403);
    const clock = (await as.hr.get('/api/v1/attendance/workforce/clock').expect(200))
      .body as ClockRow[];
    expect(clock.map((r) => r.person.id).slice(0, 2)).toEqual([steady.id, late.id]);
    expect(clock.at(-1)?.person.id).toBe(away.id);
  });

  it('query service for other modules', async () => {
    const query = t.app.get(AttendanceQueryService);
    expect(await query.todayFor(late.id)).toMatchObject({
      result: 'LATE_REVIEW',
      canRequestCorrection: false,
    });
    const created = await (
      await login(t.app, late)
    )
      .post('/api/v1/attendance/corrections')
      .send({ date: TODAY, kind: 'TIME', clockIn: 505, reason: 'Gate scanner down.' })
      .expect(201);
    const hrActor = { id: hr.id, role: 'HR' as const, departmentId: null, leadsDepartmentId: null };
    expect((await query.correctionsReviewableBy(hrActor)).map((r) => r.id)).toEqual([
      created.body.id,
    ]);
    const leadActor = {
      id: lead.id,
      role: 'EMPLOYEE' as const,
      departmentId: lead.departmentId,
      leadsDepartmentId: lead.departmentId,
    };
    expect(await query.correctionsReviewableBy(leadActor)).toEqual([]);
    await as.hr
      .post(`/api/v1/attendance/corrections/${created.body.id as string}/reject`)
      .send({ reason: 'No.' })
      .expect(201);
    expect(await query.myDecidedCorrections(late.id, 30)).toEqual([
      { id: created.body.id, date: TODAY, status: 'REJECTED', appliedOn: expect.any(String) },
    ]);
  });

  describe('GET /attendance/scores (frozen integration)', () => {
    let key: string;
    let leaveOnlyKey: string;

    beforeAll(async () => {
      const repo = t.dataSource.getRepository(ApiKeyEntity);
      const a = mintApiKey();
      const b = mintApiKey();
      await repo.save({
        name: 'Scores',
        keyPrefix: a.prefix,
        keyHash: a.hash,
        scopes: ['attendance:read:any'],
      });
      await repo.save({
        name: 'Leave',
        keyPrefix: b.prefix,
        keyHash: b.hash,
        scopes: ['leave:read:any'],
      });
      key = a.secret;
      leaveOnlyKey = b.secret;
    });

    it('returns the V1 shape with V2 values, worst first', async () => {
      const res = await request(http)
        .get('/api/v1/attendance/scores?month=2026-12')
        .set('Authorization', `Bearer ${key}`)
        .expect(200);
      const scores = res.body as AttendanceScore[];
      expect(scores).toHaveLength(7); // owner included
      const lars = scores.find((s) => s.employee.id === late.id);
      expect(lars).toEqual({
        employee: {
          id: late.id,
          employeeId: null,
          employeeCode: late.employeeCode,
          firstName: 'Lars',
          lastName: late.lastName,
          fullName: `Lars ${late.lastName}`,
          designation: null,
          department: 'Design',
          avatarUrl: null,
        },
        month: '2026-12',
        score: 38,
        calculatedScore: 38,
        adjusted: false,
        criteria: [
          {
            criterion: 'EXCESS_LATE',
            calculatedDeduction: 0,
            deduction: 0,
            calculatedCount: 2,
            count: 2,
            pointsEach: 0,
            adjusted: false,
          },
          {
            criterion: 'UNAUTHORIZED_ABSENCE',
            calculatedDeduction: 0,
            deduction: 0,
            calculatedCount: 1,
            count: 1,
            pointsEach: 0,
            adjusted: false,
          },
        ],
        lateCount: 4,
        excessLateCount: 2,
        unauthorizedAbsenceCount: 1,
        freeLateAllowance: 2,
        countedFrom: '2026-12-01',
      });
      const order = scores.map((s) => s.score);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it('humans need canManage; keys need the scope; month is validated', async () => {
      await as.hr.get('/api/v1/attendance/scores').expect(200);
      await as.loner.get('/api/v1/attendance/scores').expect(403);
      await as.lead.get('/api/v1/attendance/scores').expect(403);
      await request(http)
        .get('/api/v1/attendance/scores')
        .set('Authorization', `Bearer ${leaveOnlyKey}`)
        .expect(403);
      await request(http)
        .get('/api/v1/attendance/today')
        .set('Authorization', `Bearer ${key}`)
        .expect(403);
      const bad = await as.hr.get('/api/v1/attendance/scores?month=2026-13').expect(400);
      expect(bad.body.details).toEqual({ month: ['month must look like 2026-09.'] });
      const future = await as.hr.get('/api/v1/attendance/scores?month=2027-02').expect(200);
      expect(
        (future.body as AttendanceScore[]).every((s) => s.score === 100 && s.lateCount === 0),
      ).toBe(true);
    });
  });

  describe('award-close job', () => {
    let fresh: UserEntity;
    let champion: UserEntity;
    let gone: UserEntity;
    let longGone: UserEntity;

    beforeAll(async () => {
      fresh = await makeUser(t.dataSource, { joinedOn: '2026-12-28', firstName: 'Fay' });
      champion = await makeUser(t.dataSource, { joinedOn: '2026-12-28', firstName: 'Cal' });
      for (const date of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']) {
        await clockDay(t.dataSource, fresh.id, date, 505);
        await clockDay(t.dataSource, champion.id, date, date === '2026-12-29' ? 540 : 505);
      }
      // L10: offboarded during December → still closed; offboarded in November → not.
      gone = await makeUser(t.dataSource, { joinedOn: '2026-12-28', status: 'SUSPENDED' });
      longGone = await makeUser(t.dataSource, { joinedOn: '2026-01-01', status: 'SUSPENDED' });
      for (const [user, at] of [
        [gone, '2026-12-30T12:00:00Z'],
        [longGone, '2026-11-20T12:00:00Z'],
      ] as const) {
        await t.dataSource.query(
          `INSERT INTO audit_logs (action, entity_type, entity_id, created_at)
           VALUES ('MEMBER_SUSPENDED_BY_SCRIPT', 'user', $1, $2)`,
          [user.id, at],
        );
      }
      await t.dataSource.getRepository(AttendanceCorrectionEntity).save({
        userId: steady.id,
        attendanceDate: '2026-12-31',
        kind: 'EXCEPTION',
        reason: 'Pending at month end.',
        status: 'PENDING',
      });
    });

    const close = () =>
      runExclusive(t.dataSource, JOB_LOCK.AWARD_CLOSE, (m) =>
        t.app.get(AwardsService).closePreviousMonth(m),
      );

    it('waits for the 3rd working day and no pending December correction, or the 10th', async () => {
      freezeToday(t.app, '2027-01-04', 600); // 2nd working day
      expect(await close()).toEqual({ ran: true, result: null });
      freezeToday(t.app, '2027-01-05', 600); // 3rd working day, but a correction is pending
      expect(await close()).toEqual({ ran: true, result: null });

      freezeToday(t.app, '2027-01-11', 600); // the 10th has passed
      expect(await close()).toEqual({ ran: true, result: { month: '2026-12', inserted: 9 } });
      expect(await close()).toEqual({ ran: true, result: { month: '2026-12', inserted: 0 } });

      const rows = await t.dataSource
        .getRepository(MonthlyAwardEntity)
        .findBy({ month: '2026-12' });
      const by = new Map(rows.map((r) => [r.userId, r]));
      expect(by.has(owner.id)).toBe(false);
      expect(by.get(fresh.id)).toMatchObject({
        award: 'PERFECT_ATTENDANT',
        lateCount: 0,
        lateLimit: 2,
        workingDays: 4,
        daysAttended: 4,
      });
      expect(by.get(champion.id)).toMatchObject({ award: 'TIME_CHAMPION', lateCount: 1 });
      expect(by.get(late.id)?.award).toBe('NONE');
      expect(by.get(gone.id)).toMatchObject({ award: 'NONE', workingDays: 4, daysAttended: 0 });
      expect(by.has(longGone.id)).toBe(false);
      expect(
        await t.dataSource.getRepository(AuditLogEntity).countBy({ action: 'AWARDS_CLOSED' }),
      ).toBe(1);

      const month = await (
        await login(t.app, fresh)
      )
        .get('/api/v1/attendance/users/me/month?month=2026-12')
        .expect(200);
      expect((month.body as AttendanceMonth).award).toMatchObject({
        award: 'PERFECT_ATTENDANT',
        closed: true,
        left: 0,
      });
      const january = await (
        await login(t.app, fresh)
      )
        .get('/api/v1/attendance/users/me/month')
        .expect(200);
      expect((january.body as AttendanceMonth).award).toMatchObject({
        closed: false,
        lastMonth: 'PERFECT_ATTENDANT',
      });
    });

    it('skips while another instance holds the advisory lock', async () => {
      const runner = t.dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();

      try {
        await runner.query('SELECT pg_advisory_xact_lock($1)', [JOB_LOCK.AWARD_CLOSE]);
        expect(await close()).toEqual({ ran: false });
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });
  });
});
