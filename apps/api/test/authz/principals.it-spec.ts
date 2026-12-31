import type { AttendanceScore, LeaveScore } from '@repo/types';
import request from 'supertest';

import { UserEntity } from '../../src/database/entities';
import { createTestApp, freezeToday, makeUser, TEST_PASSWORD, type TestApp } from '../support';
import { buildWorld, TODAY, type World } from './fixtures';

/** Principals outside the matrix rows: public routes, sign-in refusals, integration shapes. */
describe('authorization: principals and integration shapes (integration)', () => {
  let t: TestApp;
  let w: World;
  let http: Parameters<typeof request>[0];

  beforeAll(async () => {
    t = await createTestApp();
    http = t.app.getHttpServer() as Parameters<typeof request>[0];
    w = await buildWorld(t);
    await t.dataSource
      .getRepository(UserEntity)
      .update({ id: w.formerMember.id }, { status: 'SUSPENDED' });
  });

  beforeEach(() => freezeToday(t.app, TODAY, 600));

  afterAll(async () => {
    await t.close();
  });

  const signIn = (email: string) =>
    request(http).post('/api/v1/auth/login').send({ email, password: TEST_PASSWORD });

  it('public routes need no principal', async () => {
    await request(http).get('/api/v1/health').expect(200);
    await request(http).post('/api/v1/auth/logout').expect(200);
  });

  it('a former (suspended) member cannot sign in', async () => {
    const former = await makeUser(t.dataSource, { status: 'SUSPENDED' });
    const res = await signIn(former.email);

    expect(res.status).toBe(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('a session dies when the member is suspended', async () => {
    const member = await makeUser(t.dataSource);
    const agent = request.agent(http);
    await agent.post('/api/v1/auth/login').send({ email: member.email, password: TEST_PASSWORD });
    await agent.get('/api/v1/auth/me').expect(200);
    await t.dataSource.getRepository(UserEntity).update({ id: member.id }, { status: 'SUSPENDED' });

    expect((await agent.get('/api/v1/attendance/today').expect(403)).body.code).toBe(
      'ACCOUNT_SUSPENDED',
    );
  });

  it('a system account may sign in but is hidden from people lists and rosters', async () => {
    await signIn(w.systemMember.email).expect(200);
    const hr = await w.as(w.users.hr);

    const people = (await hr.get('/api/v1/people').expect(200)).body as {
      id: string;
      former: boolean;
    }[];
    const roster = (await hr.get(`/api/v1/attendance/roster?date=${TODAY}`).expect(200)).body;
    const ids = people.map((p) => p.id);

    expect(ids).toContain(w.users.emp.id);
    expect(ids).not.toContain(w.systemMember.id);
    expect(people.find((p) => p.id === w.formerMember.id)).toMatchObject({
      former: true,
      canEdit: false,
    });
    expect(JSON.stringify(roster)).not.toContain(w.systemMember.id);
    expect(JSON.stringify(roster)).not.toContain(w.formerMember.id);
  });

  it('a garbage bearer token is unauthenticated, not an API key', async () => {
    await request(http)
      .get('/api/v1/attendance/scores')
      .set('Authorization', 'Bearer not-a-real-key')
      .expect(401);
  });

  const person = {
    id: expect.any(String),
    employeeCode: expect.stringMatching(/^[A-Z]+-\d{4,}$/),
    firstName: expect.any(String),
    lastName: expect.any(String),
    fullName: expect.any(String),
    avatarUrl: null,
  };
  const keysOf = (o: object) => Object.keys(o).sort();

  it('GET /attendance/scores with an attendance key: frozen shape', async () => {
    const res = await request(http)
      .get('/api/v1/attendance/scores?month=2026-12')
      .set('Authorization', `Bearer ${w.keys.keyAttendance}`)
      .expect(200);
    const rows = res.body as AttendanceScore[];

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r.employee.id)).not.toContain(w.systemMember.id);
    expect(rows.map((r) => r.employee.id)).not.toContain(w.formerMember.id);
    for (const row of rows) {
      expect(keysOf(row)).toEqual(
        keysOf({
          employee: 0,
          month: 0,
          score: 0,
          calculatedScore: 0,
          adjusted: 0,
          criteria: 0,
          lateCount: 0,
          excessLateCount: 0,
          unauthorizedAbsenceCount: 0,
          freeLateAllowance: 0,
          countedFrom: 0,
        }),
      );
      expect(keysOf(row.employee)).toEqual(
        keysOf({
          id: 0,
          employeeId: 0,
          employeeCode: 0,
          firstName: 0,
          lastName: 0,
          fullName: 0,
          designation: 0,
          department: 0,
          avatarUrl: 0,
        }),
      );
      expect(row.employee).toMatchObject(person);
      expect(row).toMatchObject({ month: '2026-12', adjusted: false });
      expect(row.criteria.map((c) => c.criterion)).toEqual(['EXCESS_LATE', 'UNAUTHORIZED_ABSENCE']);
      for (const c of row.criteria) {
        expect(c).toMatchObject({ pointsEach: 0, calculatedDeduction: 0, deduction: 0 });
      }
    }
    const scores = rows.map((r) => r.score);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
  });

  it('GET /leave/scores with a leave key: frozen shape', async () => {
    const res = await request(http)
      .get('/api/v1/leave/scores?month=2026-12')
      .set('Authorization', `Bearer ${w.keys.keyLeave}`)
      .expect(200);
    const rows = res.body as LeaveScore[];

    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(keysOf(row)).toEqual(
        keysOf({
          employee: 0,
          month: 0,
          score: 0,
          calculatedScore: 0,
          adjusted: 0,
          criteria: 0,
          outOfPolicyRequestCount: 0,
          missingHandoverCount: 0,
          unapprovedLeaveCount: 0,
          approvedDays: 0,
        }),
      );
      expect(row.employee).toMatchObject(person);
      expect(row.criteria.map((c) => c.criterion)).toEqual([
        'OUT_OF_POLICY_REQUEST',
        'MISSING_HANDOVER',
        'UNAPPROVED_LEAVE',
      ]);
    }
  });

  it('integration endpoints validate the month for keys too', async () => {
    const res = await request(http)
      .get('/api/v1/leave/scores?month=2026-13')
      .set('Authorization', `Bearer ${w.keys.keyBoth}`)
      .expect(400);

    expect(JSON.stringify(res.body)).toContain('month must look like 2026-09.');
  });
});
