import type { OfficeTimeView } from '@repo/types';
import type TestAgent from 'supertest/lib/agent';

import { AuditLogEntity, OfficeTimeChangeEntity } from '../../src/database/entities';
import { AttendanceQueryService } from '../../src/modules/attendance/attendance-query.service';
import { createTestApp, freezeToday, login, makeUser, type TestApp } from '../support';

const TODAY = '2026-12-10';
const BASE = { start: 510, end: 1020, graceMinutes: 15, latestArrival: 570, monthlyLateLimit: 2 };

describe('attendance: office time (integration)', () => {
  let t: TestApp;
  let hr: TestAgent;
  let employee: TestAgent;
  const put = (body: object) => hr.put('/api/v1/attendance/office-time').send({ ...BASE, ...body });

  beforeAll(async () => {
    t = await createTestApp();
    hr = await login(
      t.app,
      await makeUser(t.dataSource, { role: 'HR', firstName: 'Hana', lastName: 'Ray' }),
    );
    employee = await login(t.app, await makeUser(t.dataSource));
  });

  beforeEach(() => {
    freezeToday(t.app, TODAY, 600);
  });

  afterAll(async () => {
    await t.close();
  });

  it('shows the migrated default to everyone; changes only to canManage', async () => {
    const res = await employee.get('/api/v1/attendance/office-time').expect(200);
    expect(res.body).toEqual({
      current: { effectiveFrom: '2000-01-01', ...BASE, breakStart: 780, breakEnd: 855 },
      upcoming: null,
      changes: [],
    });
    await employee
      .put('/api/v1/attendance/office-time')
      .send({ ...BASE, graceMinutes: 10, startsOn: TODAY })
      .expect(403);
    await employee.delete('/api/v1/attendance/office-time/upcoming').expect(403);
  });

  it('validates in prototype order with field details', async () => {
    const cases: [object, string, string][] = [
      [{ end: 500 }, 'end', 'Office must end after it starts.'],
      [{ graceMinutes: 2.5 }, 'graceMinutes', 'Enter a whole number from 0 to 120.'],
      [{ latestArrival: 520 }, 'latestArrival', 'Use 8:45 AM or later.'],
      [{ latestArrival: 1020 }, 'latestArrival', 'Use a time before office ends.'],
      [{ monthlyLateLimit: 40 }, 'monthlyLateLimit', 'Enter a whole number from 0 to 31.'],
      [{ startsOn: '2026-12-09' }, 'startsOn', 'Choose today or a later date.'],
    ];

    for (const [body, field, message] of cases) {
      const res = await put({ startsOn: TODAY, ...body }).expect(400);
      expect(res.body.details).toEqual({ [field]: [message] });
    }

    expect((await put({ startsOn: TODAY }).expect(400)).body).toMatchObject({
      code: 'NOTHING_CHANGED',
      message: 'Nothing has changed',
    });
  });

  it('keeps one pending change: save, replace (lines kept), remove (lines cascade)', async () => {
    const first = await put({ graceMinutes: 10, startsOn: '2026-12-14' }).expect(200);
    expect((first.body as OfficeTimeView).upcoming).toMatchObject({
      effectiveFrom: '2026-12-14',
      graceMinutes: 10,
      breakStart: 780,
    });
    expect((first.body as OfficeTimeView).changes).toEqual([
      expect.objectContaining({
        setting: 'Grace period in minutes',
        before: '15 minutes',
        after: '10 minutes',
        startsOn: '2026-12-14',
        changedByName: 'Hana Ray',
      }),
    ]);

    // Same values, new date: allowed (moves the pending change); same values and date: nothing changed.
    await put({ graceMinutes: 10, startsOn: '2026-12-14' }).expect(400);
    const moved = await put({
      graceMinutes: 10,
      monthlyLateLimit: 3,
      startsOn: '2026-12-21',
    }).expect(200);
    const view = moved.body as OfficeTimeView;
    expect(view.upcoming).toMatchObject({ effectiveFrom: '2026-12-21', monthlyLateLimit: 3 });
    // Replacing keeps the earlier lines (time.js:62-64); only "Remove change" drops them.
    expect(view.changes.map((c) => [c.setting, c.before, c.after])).toEqual([
      ['Allowed late arrivals each month', '2', '3'],
      ['Grace period in minutes', '15 minutes', '10 minutes'],
    ]);
    expect(await t.dataSource.getRepository(OfficeTimeChangeEntity).count()).toBe(2);

    const removed = await hr.delete('/api/v1/attendance/office-time/upcoming').expect(200);
    expect(removed.body).toMatchObject({ upcoming: null, changes: [] });
    const audit = await t.dataSource
      .getRepository(AuditLogEntity)
      .findBy({ action: 'OFFICE_TIME_CHANGE_REMOVED' });
    expect(audit).toHaveLength(1);
  });

  it('a change starting today replaces today and is visible to the query service', async () => {
    const res = await put({ start: 540, latestArrival: 600, startsOn: TODAY }).expect(200);
    expect((res.body as OfficeTimeView).current).toMatchObject({
      effectiveFrom: TODAY,
      start: 540,
    });
    const again = await put({ start: 545, latestArrival: 600, startsOn: TODAY }).expect(200);
    expect((again.body as OfficeTimeView).current).toMatchObject({
      effectiveFrom: TODAY,
      start: 545,
    });
    // The second save compares with today's version, not the one it replaces.
    expect((again.body as OfficeTimeView).changes[0]).toMatchObject({
      setting: 'Office starts',
      before: '9:00 AM',
      after: '9:05 AM',
    });

    const query = t.app.get(AttendanceQueryService);
    expect(await query.officeTimeOn('2026-12-09')).toMatchObject({ start: 510 });
    expect(await query.latestOfficeTimeChange(30)).toMatchObject({
      startsOn: TODAY,
      version: { start: 545 },
    });
    const saved = await t.dataSource
      .getRepository(AuditLogEntity)
      .findBy({ action: 'OFFICE_TIME_SAVED' });
    expect(saved.length).toBeGreaterThanOrEqual(3);
  });
});
