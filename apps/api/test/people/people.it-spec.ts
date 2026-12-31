import type { DepartmentRow } from '@repo/types';
import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import { type EntityManager, IsNull } from 'typeorm';

import {
  AuditLogEntity,
  DepartmentLeadChangeEntity,
  EmploymentTypeChangeEntity,
  FileEntity,
  LeaveRequestEntity,
  SessionEntity,
  UserEntity,
  type DepartmentEntity,
} from '../../src/database/entities';
import { GoogleAuthService } from '../../src/modules/auth/google-auth.service';
import { OffboardingService } from '../../src/modules/people/offboarding.service';
import {
  addDepartment,
  AdminError,
  setPassword,
  setRole,
  suspendMember,
} from '../../src/modules/people/people-admin';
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

const TODAY = '2026-12-02';

function png(width: number, height: number): Buffer {
  const buf = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('people (integration)', () => {
  let t: TestApp;
  let eng: DepartmentEntity;
  let ops: DepartmentEntity;
  let lead: UserEntity;
  let worker: UserEntity;
  let trialee: UserEntity;
  let hr: UserEntity;
  let admin: UserEntity;
  let owner: UserEntity;
  let as: Record<'lead' | 'worker' | 'hr' | 'admin' | 'owner', TestAgent>;

  beforeAll(async () => {
    t = await createTestApp();
    const ds = t.dataSource;
    eng = await makeDepartment(ds, { name: 'Engineering IT' });
    ops = await makeDepartment(ds, { name: 'Operations IT' });
    lead = await makeUser(ds, { departmentId: eng.id, firstName: 'Lena', lastName: 'Lead' });
    await setLead(ds, eng.id, lead.id);
    worker = await makeUser(ds, { departmentId: eng.id, firstName: 'Walt', lastName: 'Worker' });
    trialee = await makeUser(ds, {
      departmentId: eng.id,
      employmentType: 'PROBATION',
      joinedOn: '2026-10-01',
      trialEndsOn: '2026-12-31',
      firstName: 'Tess',
      lastName: 'Trial',
    });
    hr = await makeUser(ds, {
      role: 'HR',
      departmentId: ops.id,
      firstName: 'Hana',
      lastName: 'Hr',
    });
    admin = await makeUser(ds, {
      role: 'ADMIN',
      departmentId: ops.id,
      firstName: 'Adam',
      lastName: 'Admin',
    });
    owner = await makeUser(ds, {
      role: 'OWNER',
      departmentId: ops.id,
      firstName: 'Olga',
      lastName: 'Owner',
    });
    await makeUser(ds, { isSystemAccount: true, firstName: 'System', lastName: 'Account' });
    await makeUser(ds, {
      status: 'SUSPENDED',
      departmentId: eng.id,
      firstName: 'Sam',
      lastName: 'Former',
    });
    await makeUser(ds, {
      departmentId: eng.id,
      joinedOn: '2027-01-04',
      firstName: 'Fay',
      lastName: 'Future',
    });

    as = {
      lead: await login(t.app, lead),
      worker: await login(t.app, worker),
      hr: await login(t.app, hr),
      admin: await login(t.app, admin),
      owner: await login(t.app, owner),
    };
  });

  beforeEach(() => {
    freezeToday(t.app, TODAY);
  });

  afterAll(async () => {
    await t.close();
  });

  const auditCount = (action: string, entityId: string) =>
    t.dataSource.getRepository(AuditLogEntity).countBy({ action, entityId });

  describe('GET /people', () => {
    it('lists members incl. owner, future joiners and former members, never system accounts', async () => {
      const res = await as.hr.get('/api/v1/people').expect(200);
      const names = (res.body as { fullName: string }[]).map((p) => p.fullName);

      expect(names).toEqual(expect.arrayContaining(['Olga Owner', 'Fay Future', 'Walt Worker']));
      expect(names).not.toContain('System Account');
      const former = (res.body as { fullName: string; former: boolean; canEdit: boolean }[]).filter(
        (p) => p.former,
      );
      expect(former).toMatchObject([{ fullName: 'Sam Former', canEdit: false }]);
      expect([...names].sort((a, b) => a.localeCompare(b))).toEqual(names);
    });

    it('gives the line manager (not oneself) and canEdit per actor', async () => {
      const res = await as.hr.get('/api/v1/people').expect(200);
      const by = (name: string) =>
        (
          res.body as { fullName: string; lineManager: { id: string } | null; canEdit: boolean }[]
        ).find((p) => p.fullName === name)!;

      expect(by('Walt Worker').lineManager?.id).toBe(lead.id);
      expect(by('Lena Lead').lineManager).toBeNull();
      expect(by('Walt Worker').canEdit).toBe(true);
      expect(by('Hana Hr').canEdit).toBe(true); // self
      expect(by('Adam Admin').canEdit).toBe(false);
    });

    it('refuses employees and leads', async () => {
      await as.worker.get('/api/v1/people').expect(403);
      await as.lead.get('/api/v1/people').expect(403);
    });
  });

  describe('GET /people/reports', () => {
    it('lead → own department; manager → everyone joined but me; employee → []', async () => {
      const ids = async (agent: TestAgent) =>
        ((await agent.get('/api/v1/people/reports').expect(200)).body as { id: string }[]).map(
          (p) => p.id,
        );

      expect(await ids(as.lead)).toEqual(expect.arrayContaining([worker.id, trialee.id]));
      expect(await ids(as.lead)).toHaveLength(2);
      const forHr = await ids(as.hr);
      expect(forHr).not.toContain(hr.id);
      expect(forHr).toEqual(expect.arrayContaining([owner.id, admin.id, worker.id]));
      expect(await ids(as.worker)).toEqual([]);
    });
  });

  describe('Employee ID, access, offboarding and departments (people.js)', () => {
    const member = async (over: object = {}) =>
      makeUser(t.dataSource, { departmentId: ops.id, firstName: 'Mira', ...over });
    const body = (u: UserEntity, over: object = {}) => ({
      fullName: `${u.firstName} ${u.lastName}`,
      email: u.email,
      phone: null,
      jobTitle: 'Specialist',
      departmentId: u.departmentId,
      ...over,
    });

    it('suggests the next Employee ID and keeps every ID unique', async () => {
      const u = await member();
      const { code } = (await as.hr.get('/api/v1/people/next-code').expect(200)).body as {
        code: string;
      };
      expect(code).toMatch(/^BLT-\d{4,}$/);
      const url = `/api/v1/people/${u.id}`;
      const changed = await as.hr
        .patch(url)
        .send(body(u, { employeeCode: 'blt-9001' }))
        .expect(200);
      expect(changed.body.employeeCode).toBe('BLT-9001');
      const taken = await as.hr
        .patch(url)
        .send(body(u, { employeeCode: lead.employeeCode }))
        .expect(400);
      expect(taken.body.details).toEqual({ employeeCode: ['Another team member has this ID.'] });
      await as.hr
        .patch(url)
        .send(body(u, { employeeCode: '123' }))
        .expect(400);
      expect((await as.hr.get('/api/v1/people/next-code').expect(200)).body.code).toBe('BLT-9002');
    });

    it('only Admin and the Owner set access, and only the Owner makes an Admin', async () => {
      const u = await member();
      const url = `/api/v1/people/${u.id}`;
      await as.hr
        .patch(url)
        .send(body(u, { role: 'HR' }))
        .expect(403);
      await as.admin
        .patch(url)
        .send(body(u, { role: 'ADMIN' }))
        .expect(403);
      expect((await as.admin.get(url).expect(200)).body.accessChoices).toEqual(['EMPLOYEE', 'HR']);
      const made = await as.admin
        .patch(url)
        .send(body(u, { role: 'HR' }))
        .expect(200);
      expect(made.body.role).toBe('HR');
      await as.owner
        .patch(url)
        .send(body(u, { role: 'ADMIN' }))
        .expect(200);
      expect((await as.admin.get(url).expect(200)).body.accessChoices).toEqual([]);
      await as.owner
        .patch(url)
        .send(body(u, { role: 'OWNER' }))
        .expect(400);
      await as.owner
        .patch(url)
        .send(body(u, { role: 'EMPLOYEE' }))
        .expect(200);
    });

    it('offboards after the last working day, keeps the records and can be undone', async () => {
      const u = await member();
      const agent = await login(t.app, u);
      const url = `/api/v1/people/${u.id}/offboard`;
      await as.lead.post(url).send({ lastWorkingDay: TODAY, note: null }).expect(403);
      await as.hr
        .post(`/api/v1/people/${lead.id}/offboard`)
        .send({ lastWorkingDay: TODAY, note: null })
        .expect(400); // leads a department
      await as.hr
        .post(`/api/v1/people/${hr.id}/offboard`)
        .send({ lastWorkingDay: TODAY })
        .expect(403);
      const set = await as.hr
        .post(url)
        .send({ lastWorkingDay: TODAY, note: 'Moves abroad.' })
        .expect(200);
      expect(set.body).toMatchObject({ lastWorkingDay: TODAY, former: false });
      await agent.get('/api/v1/auth/me').expect(200); // still works on the last day
      const service = t.app.get(OffboardingService);
      const run = (day: string) => t.dataSource.transaction((m) => service.applyDue(m, day));
      expect(await run(TODAY)).toBe(0);
      expect(await run('2026-12-03')).toBe(1);
      await agent.get('/api/v1/auth/me').expect(401);
      expect(await auditCount('MEMBER_OFFBOARDED', u.id)).toBe(1);
      // The history stays readable for HR, up to the last working day; not for others.
      const month = `/api/v1/attendance/users/${u.id}/month`;
      expect((await as.hr.get(month).expect(200)).body).toMatchObject({ end: TODAY, award: null });
      await as.lead.get(month).expect(404);
      await as.hr.get(`/api/v1/leave/requests?userId=${u.id}`).expect(200);
      await as.hr.get(`/api/v1/people/${u.id}/information`).expect(200);
      await as.hr.post(`/api/v1/people/${u.id}/information/remind`).expect(409);
      const back = await as.hr.delete(url).expect(200);
      expect(back.body).toMatchObject({ former: false, lastWorkingDay: null });
      await login(t.app, u);
    });

    it('adds a department with a lead who moves into it, and sets who else works there', async () => {
      const boss = await member({ firstName: 'Bea' });
      const extra = await member({ firstName: 'Eli' });
      await as.hr.post('/api/v1/departments').send({ name: 'Success' }).expect(403);
      await as.admin
        .post('/api/v1/departments')
        .send({ name: 'Success', leadUserId: lead.id })
        .expect(400); // leads another one
      const made = await as.admin
        .post('/api/v1/departments')
        .send({ name: 'Success', leadUserId: boss.id })
        .expect(201);
      expect(made.body).toMatchObject({ name: 'Success', lead: { id: boss.id }, memberCount: 0 });
      await as.admin.post('/api/v1/departments').send({ name: 'success' }).expect(400);
      expect((await as.hr.get(`/api/v1/people/${boss.id}`).expect(200)).body.departmentName).toBe(
        'Success',
      );

      const members = `/api/v1/departments/${made.body.id as string}/members`;
      await as.lead.put(members).send({ userIds: [] }).expect(403);
      await as.hr
        .put(members)
        .send({ userIds: [extra.id, boss.id, owner.id] })
        .expect(200, { changed: 1 }); // the lead is there already, the Owner never is
      expect((await as.hr.get(`/api/v1/people/${extra.id}`).expect(200)).body).toMatchObject({
        departmentName: ops.name,
        otherDepartments: [{ name: 'Success' }],
      });
      const row = (
        (await as.admin.get('/api/v1/departments').expect(200)).body as DepartmentRow[]
      ).find((d) => d.id === made.body.id);
      expect(row?.memberCount).toBe(1);
      expect(row?.leadCandidates.map((c) => c.id)).toEqual([extra.id]);
      // Making it the main department removes it from the others.
      await as.hr
        .patch(`/api/v1/people/${extra.id}`)
        .send(body(extra, { departmentId: made.body.id }))
        .expect(200);
      expect(
        (await as.hr.get(`/api/v1/people/${extra.id}`).expect(200)).body.otherDepartments,
      ).toBeUndefined();
    });
  });

  describe('GET /people/:id', () => {
    it('returns the detail, also of former members, and 404s for system accounts', async () => {
      const res = await as.hr.get(`/api/v1/people/${lead.id}`).expect(200);
      expect(res.body).toMatchObject({ isLead: true, lineManager: null, employmentLocked: false });

      const [system, former] = await Promise.all([
        t.dataSource.getRepository(UserEntity).findOneByOrFail({ isSystemAccount: true }),
        t.dataSource.getRepository(UserEntity).findOneByOrFail({ status: 'SUSPENDED' }),
      ]);
      await as.hr.get(`/api/v1/people/${system.id}`).expect(404);
      expect((await as.hr.get(`/api/v1/people/${former.id}`).expect(200)).body).toMatchObject({
        former: true,
        canEdit: false,
      });
      await as.worker.get(`/api/v1/people/${lead.id}`).expect(403);
    });

    it('marks the owner and oneself as employment-locked', async () => {
      expect(
        (await as.admin.get(`/api/v1/people/${owner.id}`).expect(200)).body.employmentLocked,
      ).toBe(true);
      expect(
        (await as.admin.get(`/api/v1/people/${admin.id}`).expect(200)).body.employmentLocked,
      ).toBe(true);
    });
  });

  describe('POST /people', () => {
    const body = (patch: Record<string, unknown> = {}) => ({
      fullName: 'Nora New Member',
      email: 'Nora.New@Example.test',
      phone: '',
      jobTitle: 'Designer',
      departmentId: eng.id,
      employmentType: 'PROBATION',
      joinedOn: TODAY,
      trialEndsOn: null,
      ...patch,
    });

    it('creates an EMPLOYEE with a BLT code, no password and the default trial end', async () => {
      const res = await as.hr.post('/api/v1/people').send(body()).expect(201);

      expect(res.body).toMatchObject({
        fullName: 'Nora New Member',
        email: 'nora.new@example.test',
        phone: null,
        role: 'EMPLOYEE',
        employmentType: 'PROBATION',
        employmentTypeSince: TODAY,
        trialEndsOn: '2027-03-01',
        lineManager: { id: lead.id },
      });
      expect(res.body.employeeCode).toMatch(/^[A-Z]+-\d{4,}$/);
      const row = await t.dataSource
        .getRepository(UserEntity)
        .findOneByOrFail({ id: res.body.id as string });
      expect(row).toMatchObject({
        firstName: 'Nora',
        lastName: 'New Member',
        passwordHash: null,
        status: 'ACTIVE',
      });
      expect(await auditCount('MEMBER_CREATED', row.id)).toBe(1);
    });

    it('refuses a used email in any case, including former members', async () => {
      const res = await as.hr
        .post('/api/v1/people')
        .send(body({ email: 'NORA.NEW@example.test' }))
        .expect(409);
      expect(res.body.details).toEqual({ email: ['Another team member uses this email.'] });

      const former = await t.dataSource
        .getRepository(UserEntity)
        .findOneByOrFail({ status: 'SUSPENDED' });
      await as.hr
        .post('/api/v1/people')
        .send(body({ email: former.email.toUpperCase() }))
        .expect(409);
    });

    it('validates fields with the prototype copy', async () => {
      const res = await as.hr
        .post('/api/v1/people')
        .send(body({ email: 'x2@example.test', fullName: '  ', trialEndsOn: TODAY }))
        .expect(400);
      expect(res.body.details.fullName).toContain('This field is required.');

      const ends = await as.hr
        .post('/api/v1/people')
        .send(body({ email: 'x3@example.test', trialEndsOn: TODAY }))
        .expect(400);
      expect(ends.body.details).toEqual({
        trialEndsOn: ['End date must be after the joining date.'],
      });
    });

    it('is refused for employees', async () => {
      await as.worker
        .post('/api/v1/people')
        .send(body({ email: 'x4@example.test' }))
        .expect(403);
    });
  });

  describe('PATCH /people/:id', () => {
    const edit = (u: UserEntity, patch: Record<string, unknown> = {}) => ({
      fullName: `${u.firstName} ${u.lastName}`,
      email: u.email,
      phone: null,
      jobTitle: 'Engineer',
      departmentId: u.departmentId,
      ...patch,
    });

    it('probation → full time writes history and "last changed"', async () => {
      const res = await as.hr
        .patch(`/api/v1/people/${trialee.id}`)
        .send(
          edit(trialee, { employmentType: 'FULL_TIME', joinedOn: '2026-10-01', trialEndsOn: null }),
        )
        .expect(200);

      expect(res.body).toMatchObject({
        employmentType: 'FULL_TIME',
        employmentTypeSince: TODAY,
        trialEndsOn: null,
        lastEmploymentChange: {
          fromType: 'PROBATION',
          toType: 'FULL_TIME',
          changedByName: 'Hana Hr',
          effectiveOn: TODAY,
        },
      });
      const history = await t.dataSource
        .getRepository(EmploymentTypeChangeEntity)
        .findBy({ userId: trialee.id });
      expect(history).toEqual([
        expect.objectContaining({
          previousSince: '2026-10-01',
          previousEndsOn: '2026-12-01',
          changedById: hr.id,
        }),
      ]);
      expect(await auditCount('EMPLOYMENT_CHANGED', trialee.id)).toBe(1);
      expect(await auditCount('MEMBER_UPDATED', trialee.id)).toBe(1);
    });

    it('ignores employment fields on oneself and on the owner', async () => {
      await as.hr
        .patch(`/api/v1/people/${hr.id}`)
        .send(edit(hr, { employmentType: 'INTERN', trialEndsOn: '2027-06-01' }))
        .expect(200);
      await as.owner
        .patch(`/api/v1/people/${owner.id}`)
        .send(edit(owner, { employmentType: 'INTERN', joinedOn: '2020-01-01' }))
        .expect(200);
      const rows = await t.dataSource
        .getRepository(UserEntity)
        .findBy([{ id: hr.id }, { id: owner.id }]);

      expect(rows.map((r) => r.employmentType)).toEqual(['FULL_TIME', 'FULL_TIME']);
      expect(rows.find((r) => r.id === owner.id)?.joinedOn).toBe(owner.joinedOn);
    });

    it('refuses editing someone not below you', async () => {
      await as.hr.patch(`/api/v1/people/${admin.id}`).send(edit(admin)).expect(403);
      await as.admin.patch(`/api/v1/people/${owner.id}`).send(edit(owner)).expect(403);
      await as.worker.patch(`/api/v1/people/${worker.id}`).send(edit(worker)).expect(403);
    });

    it('keeps a lead in their department and full time', async () => {
      const dept = await as.hr
        .patch(`/api/v1/people/${lead.id}`)
        .send(edit(lead, { departmentId: ops.id }))
        .expect(400);
      expect(dept.body.details.departmentId).toEqual([
        'Leads Engineering IT. Admin or the Owner must assign a new lead before changing the department.',
      ]);
      await as.hr
        .patch(`/api/v1/people/${lead.id}`)
        .send(edit(lead, { employmentType: 'PROBATION', trialEndsOn: '2027-03-01' }))
        .expect(400);
    });

    it('an email change by someone else drops the Google link and sessions (ENGINEERING H1)', async () => {
      const users = t.dataSource.getRepository(UserEntity);
      const elsewhere = await makeDepartment(t.dataSource, { name: 'Takeover IT' });
      const victim = await makeUser(t.dataSource, {
        departmentId: elsewhere.id,
        firstName: 'Vic',
        lastName: 'Tim',
      });
      await users.update({ id: victim.id }, { googleSub: 'g-victim' });
      const session = await login(t.app, victim);
      await session.get('/api/v1/auth/me').expect(200);

      const changed = 'attacker@example.test';
      await as.hr
        .patch(`/api/v1/people/${victim.id}`)
        .send(edit(victim, { email: changed }))
        .expect(200);
      expect((await users.findOneByOrFail({ id: victim.id })).googleSub).toBeNull();
      expect(
        await t.dataSource
          .getRepository(SessionEntity)
          .countBy({ userId: victim.id, revokedAt: IsNull() }),
      ).toBe(0);
      await session.post('/api/v1/auth/refresh').expect(401);
      const [audit] = await t.dataSource
        .getRepository(AuditLogEntity)
        .findBy({ action: 'MEMBER_UPDATED', entityId: victim.id });
      expect(audit?.newValues).toMatchObject({
        email: changed,
        googleUnlinked: true,
        sessionsRevoked: 1,
      });

      // Whoever holds the new address cannot link a Google identity by it...
      const google = vi.spyOn(t.app.get(GoogleAuthService), 'verify').mockResolvedValue({
        sub: 'g-new',
        email: changed,
        firstName: 'A',
        lastName: 'B',
        avatarUrl: null,
      });
      const anon = request(t.app.getHttpServer() as Parameters<typeof request>[0]);
      const refused = await anon.post('/api/v1/auth/google').send({ credential: 'x' }).expect(403);
      expect(refused.body).toMatchObject({ code: 'NOT_A_MEMBER' });
      expect((await users.findOneByOrFail({ id: victim.id })).googleSub).toBeNull();

      // ...until the member signs in with the new address and their password.
      await login(t.app, { email: changed });
      await anon.post('/api/v1/auth/google').send({ credential: 'x' }).expect(200);
      expect((await users.findOneByOrFail({ id: victim.id })).googleSub).toBe('g-new');
      google.mockRestore();
    });

    it('refuses an email another member uses', async () => {
      await as.hr
        .patch(`/api/v1/people/${worker.id}`)
        .send(edit(worker, { email: lead.email.toUpperCase() }))
        .expect(409);
    });
  });

  describe('departments and leads', () => {
    it('lists rows; only Admin/Owner get candidates', async () => {
      const forHr = (await as.hr.get('/api/v1/departments').expect(200)).body as {
        id: string;
        leadCandidates: unknown[];
      }[];
      expect(forHr.every((d) => d.leadCandidates.length === 0)).toBe(true);

      const forAdmin = (await as.admin.get('/api/v1/departments').expect(200)).body as {
        id: string;
        lead: { id: string } | null;
        memberCount: number;
        leadCandidates: { id: string }[];
      }[];
      const row = forAdmin.find((d) => d.id === eng.id)!;
      expect(row.lead?.id).toBe(lead.id);
      // Worker, the trialee (now full time) and the new member; not the lead, future or former.
      expect(row.memberCount).toBe(3);
      expect(row.leadCandidates.map((c) => c.id)).toEqual(
        expect.arrayContaining([worker.id, trialee.id]),
      );
      expect(row.leadCandidates.map((c) => c.id)).not.toContain(lead.id);
    });

    it("HR cannot assign; Admin assigns and the new lead's own manager-step requests go to HR", async () => {
      const own = await makeLeaveRequest(t.dataSource, {
        userId: worker.id,
        startDate: '2027-01-11',
        status: 'PENDING_MANAGER',
      });
      const other = await makeLeaveRequest(t.dataSource, {
        userId: trialee.id,
        startDate: '2027-01-12',
        status: 'PENDING_MANAGER',
      });

      const before = (await as.admin.get('/api/v1/departments').expect(200)).body as {
        id: string;
        pendingManagerCount: number;
      }[];
      expect(before.find((d) => d.id === eng.id)?.pendingManagerCount).toBe(2);

      await as.hr.put(`/api/v1/departments/${eng.id}/lead`).send({ userId: worker.id }).expect(403);
      const res = await as.admin
        .put(`/api/v1/departments/${eng.id}/lead`)
        .send({ userId: worker.id })
        .expect(200);

      expect(res.body).toMatchObject({
        id: eng.id,
        lead: { id: worker.id },
        pendingManagerCount: 1,
      });
      const leave = t.dataSource.getRepository(LeaveRequestEntity);
      expect((await leave.findOneByOrFail({ id: own.id })).status).toBe('PENDING_FINAL');
      expect((await leave.findOneByOrFail({ id: other.id })).status).toBe('PENDING_MANAGER');
      expect(
        await t.dataSource
          .getRepository(DepartmentLeadChangeEntity)
          .findOneByOrFail({ departmentId: eng.id }),
      ).toMatchObject({ previousLeadId: lead.id, newLeadId: worker.id, changedById: admin.id });
      expect(await auditCount('DEPARTMENT_LEAD_CHANGED', eng.id)).toBe(1);
    });

    it('refuses a non-candidate', async () => {
      const intern = await makeUser(t.dataSource, {
        departmentId: eng.id,
        employmentType: 'INTERN',
      });
      await as.admin
        .put(`/api/v1/departments/${eng.id}/lead`)
        .send({ userId: intern.id })
        .expect(400);
      await as.admin
        .put(`/api/v1/departments/${ops.id}/lead`)
        .send({ userId: worker.id })
        .expect(400); // other dept
    });
  });

  describe('profile', () => {
    it('saves name and nickname, never the email', async () => {
      const res = await as.worker
        .patch('/api/v1/me')
        .send({ fullName: 'Walter  Worker', nickname: 'Walt' })
        .expect(200);

      expect(res.body).toMatchObject({
        fullName: 'Walt', // the nickname is the name everyone sees
        nickname: 'Walt',
        legalName: 'Walter Worker',
        leadsDepartmentId: eng.id,
      });
      await as.worker
        .patch('/api/v1/me')
        .send({ fullName: 'W', nickname: null, email: 'x@example.test' })
        .expect(400);
      expect(await auditCount('PROFILE_UPDATED', worker.id)).toBe(1);
    });

    it('changes the photo (PNG ≥ 400×400) and deletes the previous one', async () => {
      await as.worker.put('/api/v1/me/avatar').attach('file', png(399, 400), 'me.png').expect(400);

      const first = await as.worker
        .put('/api/v1/me/avatar')
        .attach('file', png(400, 400), 'me.png')
        .expect(200);
      const second = await as.worker
        .put('/api/v1/me/avatar')
        .attach('file', png(800, 800), 'me.png')
        .expect(200);

      expect(second.body.avatarFileId).not.toBe(first.body.avatarFileId);
      const files = t.dataSource.getRepository(FileEntity);
      expect(
        (await files.findOneByOrFail({ id: first.body.avatarFileId as string })).deletedAt,
      ).not.toBeNull();
      await as.hr.get(`/api/v1/files/${second.body.avatarFileId as string}`).expect(200);
    });

    it('lets browsers keep photos, which never change, but not private documents', async () => {
      const photo = await as.worker
        .put('/api/v1/me/avatar')
        .attach('file', png(400, 400), 'me.png')
        .expect(200);
      const shown = await as.hr
        .get(`/api/v1/files/${photo.body.avatarFileId as string}`)
        .expect(200);
      expect(shown.headers['cache-control']).toBe('private, max-age=31536000, immutable');

      const document = await as.worker
        .post('/api/v1/files')
        .field('purpose', 'LEAVE_ATTACHMENT')
        .attach('file', png(400, 400), 'note.png')
        .expect(201);
      const opened = await as.worker.get(`/api/v1/files/${document.body.id as string}`).expect(200);
      expect(opened.headers['cache-control']).toBe('private, max-age=300');
    });
  });

  describe('scripts', () => {
    const run = <T>(fn: (manager: EntityManager) => Promise<T>): Promise<T> =>
      t.dataSource.transaction(fn);

    it('set-role keeps exactly one Owner', async () => {
      await expect(run((m) => setRole(m, admin.employeeCode, 'OWNER'))).rejects.toThrow(AdminError);
      await expect(run((m) => setRole(m, owner.employeeCode, 'ADMIN'))).rejects.toThrow(
        'Refusing to demote the only Owner.',
      );
      await run((m) => setRole(m, trialee.employeeCode, 'HR'));
      expect(
        (await t.dataSource.getRepository(UserEntity).findOneByOrFail({ id: trialee.id })).role,
      ).toBe('HR');
    });

    it('suspend-member refuses a lead, hides a former member and can be undone', async () => {
      await expect(run((m) => suspendMember(m, worker.employeeCode, false))).rejects.toThrow(
        'Department leads must be replaced before they can be offboarded.',
      );
      await run((m) => suspendMember(m, trialee.employeeCode, false));
      const listed = (await as.hr.get('/api/v1/people').expect(200)).body as {
        id: string;
        former: boolean;
      }[];
      expect(listed.find((p) => p.id === trialee.id)?.former).toBe(true);
      await request(t.app.getHttpServer() as Parameters<typeof request>[0])
        .post('/api/v1/auth/login')
        .send({ email: trialee.email, password: 'Test-password-1' })
        .expect(401);

      await run((m) => suspendMember(m, trialee.employeeCode, true));
      expect(await auditCount('MEMBER_RESTORED_BY_SCRIPT', trialee.id)).toBe(1);
    });

    it('add-department adds an active department and refuses a duplicate name', async () => {
      const d = await run((m) => addDepartment(m, 'Research IT'));
      expect(await auditCount('DEPARTMENT_ADDED_BY_SCRIPT', d.id)).toBe(1);
      expect(d.isActive).toBe(true);
      await expect(run((m) => addDepartment(m, 'research it'))).rejects.toThrow(AdminError);
    });

    it('set-password sets a working password that must be changed', async () => {
      const password = await run((m) => setPassword(m, admin.email.toUpperCase()));
      const agent = await login(t.app, admin, password);
      const me = await agent.get('/api/v1/auth/me').expect(200);
      expect(me.body.user.mustChangePassword).toBe(true);
      expect(await auditCount('PASSWORD_RESET_BY_SCRIPT', admin.id)).toBe(1);
    });
  });
});
