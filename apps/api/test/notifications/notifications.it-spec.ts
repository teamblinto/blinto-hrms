import type { NotificationItem, NotificationsResponse } from '@repo/types';
import type TestAgent from 'supertest/lib/agent';

import {
  DepartmentLeadChangeEntity,
  EmploymentTypeChangeEntity,
  HolidayEntity,
  NotificationReadEntity,
  type UserEntity,
} from '../../src/database/entities';
import { personRef } from '../../src/modules/core/directory.service';
import {
  freezeToday,
  login,
  makeDepartment,
  makeLeaveRequest,
  makeUser,
  setLead,
  type TestApp,
} from '../support';
import { ReadsService } from '../../src/modules/notifications/reads.service';
import { createStubbedApp, queryStubs } from './stub-app';

const TODAY = '2026-12-02'; // Wednesday

describe('notifications (integration)', () => {
  const stubs = queryStubs();
  let t: TestApp;
  let hr: UserEntity;
  let lead: UserEntity;
  let employee: UserEntity;
  let probation: UserEntity;
  let suspended: UserEntity;
  let system: UserEntity;
  let departmentId: string;
  let asHr: TestAgent;
  let asLead: TestAgent;
  let asEmployee: TestAgent;

  const feed = async (agent: TestAgent): Promise<NotificationsResponse> =>
    (await agent.get('/api/v1/notifications').expect(200)).body as NotificationsResponse;
  const keysOf = (r: NotificationsResponse) => r.items.map((n: NotificationItem) => n.key);

  beforeAll(async () => {
    t = await createStubbedApp(stubs);
    const ds = t.dataSource;
    const department = await makeDepartment(ds, { name: 'Design' });
    departmentId = department.id;
    hr = await makeUser(ds, { role: 'HR', firstName: 'Hana', lastName: 'Resource' });
    lead = await makeUser(ds, { departmentId, firstName: 'Lee', lastName: 'Lead' });
    await setLead(ds, departmentId, lead.id);
    employee = await makeUser(ds, { departmentId, firstName: 'Emma', lastName: 'Ployee' });
    probation = await makeUser(ds, {
      departmentId,
      employmentType: 'PROBATION',
      trialEndsOn: '2026-12-10',
      firstName: 'Pia',
      lastName: 'Trial',
    });
    suspended = await makeUser(ds, {
      status: 'SUSPENDED',
      employmentType: 'PROBATION',
      trialEndsOn: '2026-12-05',
      firstName: 'Gone',
      lastName: 'Former',
    });
    system = await makeUser(ds, {
      isSystemAccount: true,
      employmentType: 'INTERN',
      trialEndsOn: '2026-12-05',
      firstName: 'Sys',
      lastName: 'Account',
    });
    [asHr, asLead, asEmployee] = await Promise.all([
      login(t.app, hr),
      login(t.app, lead),
      login(t.app, employee),
    ]);
  });

  beforeEach(() => {
    freezeToday(t.app, TODAY, 600);
  });

  afterAll(async () => {
    await t.close();
  });

  it('reminds me to clock in on a working day, not on full-day leave or a holiday', async () => {
    const first = await feed(asEmployee);
    expect(first.items[0]).toMatchObject({
      key: `clock:${TODAY}`,
      kind: 'action',
      text: 'Clock in by 8:30 AM to be on time.',
    });
    expect(first.actionCount).toBe(1);

    stubs.attendance.todayFor.mockResolvedValue({ clockIn: 540 });
    expect(keysOf(await feed(asEmployee))).not.toContain(`clock:${TODAY}`);

    await makeLeaveRequest(t.dataSource, {
      userId: lead.id,
      startDate: TODAY,
      status: 'APPROVED',
    });
    expect(keysOf(await feed(asLead))).not.toContain(`clock:${TODAY}`);

    const holiday = await t.dataSource
      .getRepository(HolidayEntity)
      .save({ holidayDate: TODAY, name: 'Test Day', isActive: true });
    expect(keysOf(await feed(asEmployee))).not.toContain(`clock:${TODAY}`);
    await t.dataSource.getRepository(HolidayEntity).delete({ id: holiday.id });
  });

  it('shows colleagues clocking in and out without times, never former or system accounts', async () => {
    stubs.attendance.clockEventsToday.mockResolvedValue([
      { person: personRef(hr), inAt: 520, outAt: 1000 },
      { person: personRef(lead), inAt: 530, outAt: null },
      { person: personRef(employee), inAt: 540, outAt: null },
      { person: personRef(suspended), inAt: 500, outAt: null },
      { person: personRef(system), inAt: 500, outAt: null },
    ]);

    const items = (await feed(asEmployee)).items.filter((n) => /^(in|out):/.test(n.key));

    expect(items.map((n) => [n.key, n.title, n.text, n.when])).toEqual([
      [`in:${hr.id}:${TODAY}`, 'Hana Resource clocked in', '', 'Today'],
      [`in:${lead.id}:${TODAY}`, 'Lee Lead clocked in', '', 'Today'],
      [`out:${hr.id}:${TODAY}`, 'Hana Resource clocked out', '', 'Today'],
    ]);
  });

  it('asks HR for trial decisions of active people only', async () => {
    const keys = keysOf(await feed(asHr)).filter((k) => k.startsWith('e:'));

    expect(keys).toEqual([`e:${probation.id}:2026-12-10`]);
    expect(keysOf(await feed(asEmployee)).some((k) => k.startsWith('e:'))).toBe(false);
  });

  it('builds leave and correction items from the §5.2 services', async () => {
    const pending = {
      id: '00000000-0000-4000-8000-000000000001',
      person: personRef(employee),
      type: 'CASUAL',
      from: '2026-12-08',
      to: '2026-12-08',
      half: null,
      status: 'PENDING_FINAL',
      appliedOn: '2026-12-01',
    };
    const fromFormer = {
      ...pending,
      id: '00000000-0000-4000-8000-000000000002',
      person: personRef(suspended),
    };
    stubs.leave.decidableBy.mockResolvedValue([pending, fromFormer]);

    const items = (await feed(asHr)).items.filter((n) => n.key.startsWith('p:'));

    expect(items).toEqual([
      expect.objectContaining({
        key: `p:${pending.id}`,
        title: 'Leave approval needed',
        text: 'Emma Ployee, Casual leave, Dec 8, 2026',
        href: `/team/${pending.id}`,
      }),
    ]);
    expect(stubs.leave.decidableBy).toHaveBeenCalledWith(expect.objectContaining({ id: hr.id }));
  });

  it('announces a new lead and an employment change to the person concerned', async () => {
    await t.dataSource.getRepository(DepartmentLeadChangeEntity).save({
      departmentId,
      previousLeadId: null,
      newLeadId: lead.id,
      changedById: hr.id,
    });
    await t.dataSource.getRepository(EmploymentTypeChangeEntity).save({
      userId: employee.id,
      fromType: 'PROBATION',
      toType: 'FULL_TIME',
      previousSince: '2026-09-01',
      previousEndsOn: '2026-11-30',
      changedById: null,
      effectiveOn: '2026-12-01',
    });

    expect((await feed(asLead)).items.find((n) => n.key.startsWith('lead:'))).toMatchObject({
      title: 'You now lead Design',
      text: 'Assigned by Hana Resource. Team leave requests come to you first.',
    });
    expect((await feed(asEmployee)).items.find((n) => n.key.startsWith('emp:'))).toMatchObject({
      title: 'You are now a full time employee',
      text: 'Changed by System. Your leave balance is updated.',
    });
    expect(keysOf(await feed(asHr)).some((k) => /^(lead|emp):/.test(k))).toBe(false);
  });

  it('lists events starting within four days', async () => {
    const created = await asHr
      .post('/api/v1/calendar/events')
      .send({
        title: 'Town hall',
        type: 'COMPANY',
        startDate: '2026-12-04',
        endDate: '2026-12-04',
        description: null,
      })
      .expect(201);
    await asHr
      .post('/api/v1/calendar/events')
      .send({ title: 'Later', type: 'TEAM', startDate: '2026-12-07', endDate: '2026-12-07' })
      .expect(201);

    const events = (await feed(asEmployee)).items.filter((n) => n.key.startsWith('ev:'));

    expect(events).toEqual([
      expect.objectContaining({
        key: `ev:${created.body.id}`,
        title: 'Town hall',
        text: 'Fri, Dec 4, All day',
        when: 'Upcoming',
        href: `/calendar?d=details&id=${created.body.id}`,
      }),
    ]);
  });

  it('persists read state per user across sessions and ignores unknown keys', async () => {
    const before = await feed(asEmployee);
    const [first] = before.items;
    expect(first?.read).toBe(false);

    await asEmployee
      .post('/api/v1/notifications/read')
      .send({ keys: [first!.key, 'made-up:key'] })
      .expect(200, { ok: true });

    const otherDevice = await login(t.app, employee);
    const after = await feed(otherDevice);
    expect(after.items.find((n) => n.key === first!.key)?.read).toBe(true);
    expect(after.unread).toBe(before.unread - 1);
    expect(
      await t.dataSource
        .getRepository(NotificationReadEntity)
        .countBy({ userId: employee.id, notificationKey: 'made-up:key' }),
    ).toBe(0);

    // "Mark all as read" sends every current key.
    await otherDevice
      .post('/api/v1/notifications/read')
      .send({ keys: after.items.map((n) => n.key) })
      .expect(200);
    expect((await feed(asEmployee)).unread).toBe(0);
    // Read state is per user.
    expect((await feed(asLead)).items.every((n) => !n.read)).toBe(true);
  });

  it('validates mark-read bodies', async () => {
    await asEmployee.post('/api/v1/notifications/read').send({ keys: [] }).expect(400);
    await asEmployee
      .post('/api/v1/notifications/read')
      .send({ keys: Array.from({ length: 501 }, (_, i) => `k${String(i)}`) })
      .expect(400);
  });

  it('counts nav badges per role', async () => {
    stubs.leave.decidableBy.mockResolvedValue([{}, {}]);
    stubs.leave.reviewRequestsFor.mockResolvedValue([{}]);
    stubs.attendance.correctionsReviewableBy.mockResolvedValue([{}, {}, {}]);

    expect((await asHr.get('/api/v1/nav-counts').expect(200)).body).toEqual({
      team: 3,
      teamattendance: 3,
    });
    expect((await asLead.get('/api/v1/nav-counts').expect(200)).body).toEqual({
      team: 2,
      teamattendance: 0,
    });
  });

  it('prunes reads older than 90 days', async () => {
    const reads = t.dataSource.getRepository(NotificationReadEntity);
    await reads.save([
      { userId: hr.id, notificationKey: 'old', readAt: new Date(Date.now() - 91 * 864e5) },
      { userId: hr.id, notificationKey: 'new', readAt: new Date() },
    ]);

    expect(await t.dataSource.transaction((m) => t.app.get(ReadsService).prune(m))).toBe(1);
    expect((await reads.findBy({ userId: hr.id })).map((r) => r.notificationKey)).toEqual(['new']);
  });

  it('refuses anonymous callers', async () => {
    const { default: request } = await import('supertest');
    await request(t.app.getHttpServer() as Parameters<typeof request>[0])
      .get('/api/v1/notifications')
      .expect(401);
  });
});
