import type { CalendarMonth } from '@repo/types';
import type TestAgent from 'supertest/lib/agent';

import {
  AuditLogEntity,
  CompanyEventEntity,
  HolidayEntity,
  LeaveRequestEntity,
  MonthlyAwardEntity,
  type UserEntity,
} from '../../src/database/entities';
import { loadHolidays } from '../../src/modules/calendar/holidays-loader';
import {
  createTestApp,
  freezeToday,
  login,
  makeDepartment,
  makeLeaveRequest,
  makeUser,
  type TestApp,
} from '../support';

const TODAY = '2026-12-02';

describe('calendar (integration)', () => {
  let t: TestApp;
  let hr: UserEntity;
  let ana: UserEntity;
  let ben: UserEntity;
  let asHr: TestAgent;
  let asAna: TestAgent;
  let asBen: TestAgent;
  let designId: string;
  let salesId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const ds = t.dataSource;
    designId = (await makeDepartment(ds, { name: 'Design' })).id;
    salesId = (await makeDepartment(ds, { name: 'Sales' })).id;
    hr = await makeUser(ds, { role: 'HR' });
    ana = await makeUser(ds, { departmentId: designId, firstName: 'Ana', lastName: 'Rahman' });
    ben = await makeUser(ds, { departmentId: designId, firstName: 'Ben', lastName: 'Karim' });
    [asHr, asAna, asBen] = await Promise.all([
      login(t.app, hr),
      login(t.app, ana),
      login(t.app, ben),
    ]);
  });

  beforeEach(() => {
    freezeToday(t.app, TODAY);
  });

  afterAll(async () => {
    await t.close();
  });

  describe('events', () => {
    it('lets HR-family create and edit events, audited; employees get 403', async () => {
      const body = {
        title: '  Planning days ',
        type: 'TRAINING',
        startDate: '2026-12-14',
        endDate: '2026-12-15',
        description: '',
      };
      const created = await asHr.post('/api/v1/calendar/events').send(body).expect(201);

      expect(created.body).toMatchObject({
        title: 'Planning days',
        type: 'TRAINING',
        startDate: '2026-12-14',
        endDate: '2026-12-15',
        timeText: 'All day',
        placeText: 'To be confirmed',
        audienceText: 'All departments',
        description: null,
        canEdit: true,
      });

      const id = created.body.id as string;
      const edited = await asHr
        .patch(`/api/v1/calendar/events/${id}`)
        .send({ ...body, title: 'Planning', description: 'Bring laptops' })
        .expect(200);
      expect(edited.body).toMatchObject({ title: 'Planning', description: 'Bring laptops' });

      const audits = await t.dataSource
        .getRepository(AuditLogEntity)
        .find({ where: { entityId: id }, order: { createdAt: 'ASC' } });
      expect(audits.map((a) => a.action)).toEqual(['EVENT_CREATED', 'EVENT_UPDATED']);
      expect(audits[1]?.newValues).toEqual({ title: 'Planning', description: 'Bring laptops' });

      await asAna.post('/api/v1/calendar/events').send(body).expect(403);
      await asAna.patch(`/api/v1/calendar/events/${id}`).send(body).expect(403);
      expect((await asAna.get(`/api/v1/calendar/events/${id}`).expect(200)).body.canEdit).toBe(
        false,
      );
    });

    it('validates the event dialog with prototype copy', async () => {
      const bad = await asHr
        .post('/api/v1/calendar/events')
        .send({ title: 'X', type: 'COMPANY', startDate: '2026-12-10', endDate: '2026-12-09' })
        .expect(400);
      expect(bad.body.details).toEqual({
        endDate: ['End date must be on or after the start date.'],
      });

      const missing = await asHr
        .post('/api/v1/calendar/events')
        .send({ title: '   ', type: 'PARTY', startDate: '2026-02-30', endDate: '2026-12-09' })
        .expect(400);
      expect(missing.body.details.title).toContain('This field is required.');
      expect(missing.body.details.type).toEqual(['Choose an event type.']);
      expect(missing.body.details.startDate).toEqual(['Enter a valid date.']);
    });

    it('keeps the time, place and audience, and deletes an event', async () => {
      const base = {
        title: 'Leads meeting',
        type: 'TEAM',
        startDate: '2026-12-22',
        endDate: '2026-12-22',
        description: null,
        startTime: 600,
        endTime: 690,
        place: 'Room 2',
        audience: 'LEADS',
        departmentId: null,
      };
      const post = (over: object) =>
        asHr.post('/api/v1/calendar/events').send({ ...base, ...over });
      expect((await post({ endTime: null }).expect(400)).body.details).toEqual({
        endTime: ['Enter when it ends.'],
      });
      expect((await post({ endTime: 600 }).expect(400)).body.details).toEqual({
        endTime: ['End time must be after the start time.'],
      });
      expect((await post({ audience: 'DEPARTMENT' }).expect(400)).body.details).toEqual({
        departmentId: ['Choose a department.'],
      });
      const made = await post({}).expect(201);
      expect(made.body).toMatchObject({
        timeText: '10:00 AM to 11:30 AM',
        placeText: 'Room 2',
        audienceText: 'Department leads',
        startTime: 600,
        audience: 'LEADS',
      });
      const url = `/api/v1/calendar/events/${made.body.id as string}`;
      await asAna.get(url).expect(404); // not a lead
      await asHr
        .patch(url)
        .send({ ...base, audience: 'DEPARTMENT', departmentId: designId })
        .expect(200);
      expect((await asAna.get(url).expect(200)).body.audienceText).toBe('Design');
      await asAna.delete(url).expect(403);
      await asHr.delete(url).expect(200);
      await asHr.delete(url).expect(404);
      await asHr.get(url).expect(404);
    });

    it('hides cancelled events and scopes V1 department events', async () => {
      const repo = t.dataSource.getRepository(CompanyEventEntity);
      const base = {
        eventType: 'TEAM' as const,
        startDate: '2026-12-21',
        endDate: '2026-12-21',
        createdById: hr.id,
      };
      const cancelled = await repo.save({ ...base, title: 'Cancelled', cancelledAt: new Date() });
      const design = await repo.save({
        ...base,
        title: 'Design only',
        visibilityScope: 'DEPARTMENT',
        departmentId: designId,
        startTime: '10:00',
        endTime: '11:30',
        location: 'Room 2',
      });
      const sales = await repo.save({
        ...base,
        title: 'Sales only',
        visibilityScope: 'DEPARTMENT',
        departmentId: salesId,
      });

      await asHr.get(`/api/v1/calendar/events/${cancelled.id}`).expect(404);
      await asAna.get(`/api/v1/calendar/events/${sales.id}`).expect(404);
      expect(
        (await asAna.get(`/api/v1/calendar/events/${design.id}`).expect(200)).body,
      ).toMatchObject({
        audienceText: 'Design',
        timeText: '10:00 AM to 11:30 AM',
        placeText: 'Room 2',
      });
      await asHr
        .patch(`/api/v1/calendar/events/${cancelled.id}`)
        .send({ title: 'X', type: 'TEAM', startDate: TODAY, endDate: TODAY })
        .expect(404);

      const titles = async (agent: TestAgent) =>
        (
          (await agent.get('/api/v1/calendar/month?month=2026-12').expect(200))
            .body as CalendarMonth
        ).events.map((e) => e.title);
      expect(await titles(asAna)).toEqual(expect.arrayContaining(['Design only']));
      expect(await titles(asAna)).not.toContain('Sales only');
      expect(await titles(asHr)).toEqual(expect.arrayContaining(['Design only', 'Sales only']));
      expect(await titles(asHr)).not.toContain('Cancelled');
    });
  });

  describe('month', () => {
    it('shows approved leave of active staff with privacy, plus holidays and multi-day events', async () => {
      const ds = t.dataSource;
      const gone = await makeUser(ds, { status: 'SUSPENDED' });
      const anaLeave = await makeLeaveRequest(ds, {
        userId: ana.id,
        startDate: '2026-11-30',
        endDate: '2026-12-01',
        leaveType: 'SICK',
        status: 'APPROVED',
      });
      await makeLeaveRequest(ds, {
        userId: ben.id,
        startDate: '2026-12-09',
        status: 'PENDING_FINAL',
      });
      await makeLeaveRequest(ds, { userId: gone.id, startDate: '2026-12-09', status: 'APPROVED' });
      await makeLeaveRequest(ds, { userId: ben.id, startDate: '2027-01-04', status: 'APPROVED' });
      await ds
        .getRepository(HolidayEntity)
        .save({ holidayDate: '2026-12-16', name: 'Victory Day', isActive: true });
      await ds
        .getRepository(HolidayEntity)
        .save({ holidayDate: '2026-12-25', name: 'Old', isActive: false });

      const month = async (agent: TestAgent) =>
        (await agent.get('/api/v1/calendar/month?month=2026-12').expect(200)).body as CalendarMonth;

      const forBen = await month(asBen);
      expect(forBen.month).toBe('2026-12');
      expect(forBen.holidays).toEqual([{ date: '2026-12-16', name: 'Victory Day' }]);
      expect(forBen.leave).toEqual([
        expect.objectContaining({
          id: anaLeave.id,
          type: null,
          half: null,
          from: '2026-11-30',
          to: '2026-12-01',
          person: expect.objectContaining({ id: ana.id, fullName: 'Ana Rahman' }),
        }),
      ]);
      expect((await month(asAna)).leave[0]?.type).toBe('SICK');
      expect((await month(asHr)).leave[0]?.type).toBe('SICK');
      expect(forBen.events.find((e) => e.title === 'Planning')).toMatchObject({
        startDate: '2026-12-14',
        endDate: '2026-12-15',
      });

      // default month = today's month
      expect((await asBen.get('/api/v1/calendar/month').expect(200)).body.month).toBe('2026-12');
      const bad = await asBen.get('/api/v1/calendar/month?month=2026-13').expect(400);
      expect(bad.body.details.month).toEqual(['month must look like 2026-09.']);
    });
  });

  describe('holidays and upcoming', () => {
    it('returns holidays for a bounded range', async () => {
      expect(
        (await asAna.get('/api/v1/calendar/holidays?from=2026-12-01&to=2026-12-31').expect(200))
          .body,
      ).toEqual([{ date: '2026-12-16', name: 'Victory Day' }]);
      await asAna.get('/api/v1/calendar/holidays?from=2026-01-01&to=2028-01-03').expect(400);
      await asAna.get('/api/v1/calendar/holidays?from=2026-12-31&to=2026-12-01').expect(400);
      await asAna.get('/api/v1/calendar/holidays?from=2026-12-01').expect(400);
    });

    it('lists the next 4 events and holidays ("Coming up")', async () => {
      await t.dataSource.getRepository(CompanyEventEntity).save({
        title: 'Running',
        eventType: 'COMPANY',
        startDate: '2026-11-30',
        endDate: '2026-12-03',
        createdById: hr.id,
      });
      const items = (await asAna.get('/api/v1/calendar/upcoming').expect(200)).body as {
        date: string;
        title: string;
        sub: string;
        eventId: string | null;
      }[];

      expect(items.map((i) => [i.date, i.title, i.sub])).toEqual([
        [TODAY, 'Running', 'All day'],
        ['2026-12-14', 'Planning', 'All day'],
        ['2026-12-16', 'Victory Day', 'Public holiday'],
        ['2026-12-21', 'Design only', '10:00 AM to 11:30 AM'],
      ]);
      expect(items[2]?.eventId).toBeNull();
    });
  });

  describe('holiday editor', () => {
    it('is HR-only, skips taken dates, and redoes stored leave days and closed awards', async () => {
      const cara = await makeUser(t.dataSource, { firstName: 'Cara' });
      // Approved Mon 9 to Tue 10 Nov, and November already closed with 21 working days.
      const leave = await makeLeaveRequest(t.dataSource, {
        userId: cara.id,
        startDate: '2026-11-09',
        endDate: '2026-11-10',
        requestedDays: 2,
        status: 'APPROVED',
      });
      await t.dataSource.getRepository(MonthlyAwardEntity).save({
        userId: cara.id,
        month: '2026-11',
        award: 'NONE',
        lateCount: 0,
        lateLimit: 2,
        workingDays: 21,
        daysAttended: 0,
        closedAt: new Date(),
      });
      const state = async () => ({
        days: (
          await t.dataSource.getRepository(LeaveRequestEntity).findOneByOrFail({ id: leave.id })
        ).requestedDays,
        workingDays: (
          await t.dataSource
            .getRepository(MonthlyAwardEntity)
            .findOneByOrFail({ userId: cara.id, month: '2026-11' })
        ).workingDays,
      });
      const add = { holidays: [{ date: '2026-11-10', name: ' Strike day ' }] };

      await asAna.post('/api/v1/calendar/holidays').send(add).expect(403);
      await asAna.delete('/api/v1/calendar/holidays/2026-12-16').expect(403);
      await asHr
        .post('/api/v1/calendar/holidays')
        .send({ holidays: [{ date: '2026-11-31', name: 'X' }] })
        .expect(400);

      const first = await asHr.post('/api/v1/calendar/holidays').send(add).expect(201);
      expect(first.body).toEqual({ added: 1, existing: 0 });
      expect(await state()).toEqual({ days: 1, workingDays: 20 });
      // Retrying changes nothing.
      const again = await asHr.post('/api/v1/calendar/holidays').send(add).expect(201);
      expect(again.body).toEqual({ added: 0, existing: 1 });
      expect(await state()).toEqual({ days: 1, workingDays: 20 });
      const holidays = await asAna
        .get('/api/v1/calendar/holidays?from=2026-11-01&to=2026-11-30')
        .expect(200);
      expect(holidays.body).toEqual([{ date: '2026-11-10', name: 'Strike day' }]);

      await asHr
        .patch('/api/v1/calendar/holidays/2026-11-10')
        .send({ date: '2026-12-16', name: 'Strike day' })
        .expect(400);
      // Moving it to Monday 9: Cara's leave still counts 1 day.
      await asHr
        .patch('/api/v1/calendar/holidays/2026-11-10')
        .send({ date: '2026-11-09', name: 'General strike' })
        .expect(200);
      expect(await state()).toEqual({ days: 1, workingDays: 20 });

      await asHr.delete('/api/v1/calendar/holidays/2026-11-09').expect(204);
      await asHr.delete('/api/v1/calendar/holidays/2026-11-09').expect(404);
      expect(await state()).toEqual({ days: 2, workingDays: 21 });
      expect(
        await t.dataSource
          .getRepository(HolidayEntity)
          .countBy({ holidayDate: '2026-11-09', isActive: false }),
      ).toBe(1);
      const actions = await t.dataSource.getRepository(AuditLogEntity).find({
        where: [
          { action: 'HOLIDAY_ADDED' },
          { action: 'HOLIDAY_UPDATED' },
          { action: 'HOLIDAY_REMOVED' },
        ],
        order: { createdAt: 'ASC' },
      });
      expect(actions.map((a) => a.action)).toEqual([
        'HOLIDAY_ADDED',
        'HOLIDAY_UPDATED',
        'HOLIDAY_REMOVED',
      ]);
    });
  });

  describe('load-holidays', () => {
    it('upserts idempotently, replaces a year and audits', async () => {
      const run = (lines: { date: string; name: string }[], year?: number) =>
        t.dataSource.transaction((m) => loadHolidays(m, lines, year));
      const lines = [
        { date: '2027-02-21', name: 'Language Day' },
        { date: '2027-03-26', name: 'Independence Day' },
      ];

      expect(await run(lines)).toEqual({ inserted: 2, renamed: 0, unchanged: 0, deactivated: 0 });
      expect(await run(lines)).toEqual({ inserted: 0, renamed: 0, unchanged: 2, deactivated: 0 });
      expect(await run([{ date: '2027-02-21', name: 'Mother Language Day' }], 2027)).toEqual({
        inserted: 0,
        renamed: 1,
        unchanged: 0,
        deactivated: 1,
      });

      const active = await t.dataSource
        .getRepository(HolidayEntity)
        .find({ where: { isActive: true }, order: { holidayDate: 'ASC' } });
      expect(active.filter((h) => h.holidayDate.startsWith('2027')).map((h) => h.name)).toEqual([
        'Mother Language Day',
      ]);
      expect(
        await t.dataSource
          .getRepository(AuditLogEntity)
          .countBy({ action: 'HOLIDAYS_LOADED_BY_SCRIPT' }),
      ).toBe(2);
    });
  });
});
