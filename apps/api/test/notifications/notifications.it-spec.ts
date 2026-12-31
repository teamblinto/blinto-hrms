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
    await makeUser(ds, {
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
    expect(first.actionCount).toBe(2); // and "Fill in your information"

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

  it('HR sends an announcement to everyone or one department, now or later, and can delete it', async () => {
    const send = (body: object) =>
      asHr.post('/api/v1/announcements').send({ category: 'GENERAL', ...body });
    await asLead
      .post('/api/v1/announcements')
      .send({ title: 'No', text: 'No.', category: 'GENERAL' })
      .expect(403);
    await send({ title: ' ', text: 'x' }).expect(400);
    await send({ title: 'Everyone', text: 'Office closed on Friday.' }).expect(201);
    await send({ title: 'Designers', text: 'Portfolio day.', departmentId }).expect(201);
    await send({ title: 'Past', text: 'x', publishOn: '2020-01-01', publishAt: 540 }).expect(400);
    await send({ title: 'Later', text: 'x', publishOn: '2099-01-01', publishAt: 540 }).expect(201);
    const posts = async (agent: TestAgent) =>
      (await feed(agent)).items.filter((n) => n.key.startsWith('post:'));
    expect((await posts(asEmployee)).map((n) => n.title).sort()).toEqual(['Designers', 'Everyone']);
    const other = await makeUser(t.dataSource, { firstName: 'Olga' });
    expect((await posts(await login(t.app, other))).map((n) => n.title)).toEqual(['Everyone']);

    const mine = await posts(asHr);
    expect(mine.every((n) => n.canDelete)).toBe(true);
    expect((await posts(asEmployee)).some((n) => n.canDelete)).toBe(false);
    const id = mine.find((n) => n.title === 'Everyone')!.key.slice('post:'.length);
    await asEmployee.delete(`/api/v1/announcements/${id}`).expect(403);
    await asHr.delete(`/api/v1/announcements/${id}`).expect(200);
    expect((await posts(asEmployee)).map((n) => n.title)).toEqual(['Designers']);
  });

  it('starts older information as read, and lets me mark a message unread again', async () => {
    const seen = personRef(employee);
    const request = (id: string, appliedOn: string) => ({
      id,
      person: seen,
      type: 'CASUAL',
      typeName: 'Casual',
      from: '2026-12-08',
      to: '2026-12-08',
      half: null,
      status: 'APPROVED',
      finalNote: null,
      managerNote: null,
      appliedOn,
    });
    stubs.leave.myRecentRequests.mockResolvedValue([
      request('new', '2026-11-25'),
      request('old', '2026-11-10'),
    ]);
    const read = async () =>
      Object.fromEntries<boolean>(
        (await feed(asEmployee)).items
          .filter((n) => n.key.startsWith('m:'))
          .map((n): [string, boolean] => [n.key.split(':')[1] ?? '', n.read]),
      );
    expect(await read()).toEqual({ new: false, old: true });
    await asEmployee
      .post('/api/v1/notifications/read')
      .send({ keys: ['m:old:APPROVED'], read: false })
      .expect(200);
    await asEmployee
      .post('/api/v1/notifications/read')
      .send({ keys: ['m:new:APPROVED'] })
      .expect(200);
    expect(await read()).toEqual({ new: true, old: false });
    stubs.leave.myRecentRequests.mockResolvedValue([]);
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
      typeName: 'Casual',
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
    expect((await feed(asLead)).items.filter((n) => n.read).map((n) => n.key)).toEqual([]);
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
      onboarding: 0,
    });
    expect((await asLead.get('/api/v1/nav-counts').expect(200)).body).toEqual({
      team: 2,
      teamattendance: 0,
      onboarding: 0,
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
