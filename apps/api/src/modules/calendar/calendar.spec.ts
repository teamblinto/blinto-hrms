import type { Actor } from '@repo/domain';
import type { PersonRef } from '@repo/types';

import type { CompanyEventEntity } from '../../database/entities';
import { lastDayOf, toLeaveEntry } from './calendar.service';
import { timeText, toCalendarEvent } from './events.service';
import { parseHolidayCsv } from './holidays-loader';

const actor = (id: string, role: Actor['role']): Actor => ({
  id,
  role,
  departmentId: null,
  leadsDepartmentId: null,
});
const person = { id: 'ana', fullName: 'Ana Rahman' } as PersonRef;
const row = {
  id: 'r1',
  userId: 'ana',
  leaveType: 'SICK' as const,
  startDate: '2026-12-01',
  endDate: '2026-12-02',
  half: 'AM' as const,
};

const categories = new Map([
  ['SICK', { name: 'Sick', count: 'WORK' as const }],
  ['MATERNITY', { name: 'Maternity', count: 'ALL' as const }],
]);

describe('calendar leave privacy (canSeeLeaveDetailsOnCalendar)', () => {
  it('shows the type to HR-family and to the owner of the leave', () => {
    expect(toLeaveEntry(actor('hr', 'HR'), row, person, categories)).toMatchObject({
      type: 'SICK',
      typeName: 'Sick',
      half: 'AM',
    });
    expect(toLeaveEntry(actor('ana', 'EMPLOYEE'), row, person, categories)).toMatchObject({
      type: 'SICK',
    });
  });

  it('hides the type from colleagues ("On leave")', () => {
    expect(toLeaveEntry(actor('ben', 'EMPLOYEE'), row, person, categories)).toEqual({
      id: 'r1',
      person,
      type: null,
      typeName: null,
      everyDay: false,
      from: '2026-12-01',
      to: '2026-12-02',
      half: null,
    });
  });

  it('does not give maternity leave away by showing it on weekends', () => {
    const long = { ...row, leaveType: 'MATERNITY', half: null };
    expect(toLeaveEntry(actor('hr', 'HR'), long, person, categories).everyDay).toBe(true);
    expect(toLeaveEntry(actor('ben', 'EMPLOYEE'), long, person, categories).everyDay).toBe(false);
  });
});

describe('event view', () => {
  it('formats time text', () => {
    expect(timeText(null, null)).toBe('All day');
    expect(timeText('10:00:00', '11:30:00')).toBe('10:00 AM to 11:30 AM');
    expect(timeText('14:00:00', null)).toBe('2:00 PM');
  });

  it('defaults place and audience (D9)', () => {
    const event = toCalendarEvent(
      {
        id: 'e',
        title: 'T',
        eventType: 'TEAM',
        startDate: '2026-12-01',
        endDate: '2026-12-01',
        startTime: null,
        endTime: null,
        location: null,
        visibilityScope: 'ALL',
        description: null,
      } as CompanyEventEntity,
      null,
      false,
    );
    expect(event).toMatchObject({
      timeText: 'All day',
      placeText: 'To be confirmed',
      audienceText: 'All departments',
      canEdit: false,
    });
    expect(
      toCalendarEvent(
        {
          ...event,
          eventType: 'TEAM',
          visibilityScope: 'DEPARTMENT',
          location: 'Room 2',
          startTime: null,
          endTime: null,
        } as unknown as CompanyEventEntity,
        'Design',
        true,
      ),
    ).toMatchObject({ placeText: 'Room 2', audienceText: 'Design', canEdit: true });
  });

  it('knows the last day of a month', () => {
    expect(lastDayOf('2028-02')).toBe('2028-02-29');
    expect(lastDayOf('2026-12')).toBe('2026-12-31');
  });
});

describe('parseHolidayCsv', () => {
  it('reads date,name lines with an optional header', () => {
    expect(
      parseHolidayCsv('date,name\n2026-12-16,Victory Day\n\n2026-12-25,"Christmas, Day"\r\n'),
    ).toEqual([
      { date: '2026-12-16', name: 'Victory Day' },
      { date: '2026-12-25', name: 'Christmas, Day' },
    ]);
  });

  it.each([
    ['2026-02-30,Nope', 'Line 1: "2026-02-30" is not a YYYY-MM-DD date.'],
    ['16/12/2026,Victory Day', 'Line 1: "16/12/2026" is not a YYYY-MM-DD date.'],
    ['2026-12-16,', 'Line 1: the name must be 1 to 150 characters.'],
    ['2026-12-16,A\n2026-12-16,B', 'Line 2: 2026-12-16 appears twice.'],
  ])('rejects %j', (text, message) => {
    expect(() => parseHolidayCsv(text)).toThrow(message);
  });
});
