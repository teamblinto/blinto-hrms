import type { AttendanceDay } from '@repo/types';

import { AttendanceStatus } from '../../database/enums';
import { fillAttendanceSeries, type AttendanceSeriesInput } from './attendance-series';

/** Monday 3 August 2026 through Sunday 9 August, with Friday and Saturday off. */
const WEEK = { from: '2026-08-03', to: '2026-08-09' };
const WEEKEND = new Set(['2026-08-07', '2026-08-08']);

function recorded(date: string, status: AttendanceStatus): AttendanceDay {
  return {
    id: `row-${date}`,
    attendanceDate: date,
    firstClockInAt: `${date}T02:30:00.000Z`,
    lastClockOutAt: `${date}T11:00:00.000Z`,
    attendanceStatus: status,
    totalWorkSeconds: 8 * 3600,
    requiresReview: false,
    note: null,
    unauthorizedAbsence: null,
  };
}

function build(overrides: Partial<AttendanceSeriesInput> = {}): AttendanceSeriesInput {
  return {
    ...WEEK,
    // Well past the week, so every day in it is in the past and open to judgement.
    today: '2026-08-31',
    records: [],
    holidays: new Map(),
    leave: new Map(),
    isWorkingDay: (date) => !WEEKEND.has(date),
    ...overrides,
  };
}

const statusOf = (series: AttendanceDay[]): Record<string, AttendanceStatus | null> =>
  Object.fromEntries(series.map((day) => [day.attendanceDate, day.attendanceStatus]));

describe('filling an attendance history', () => {
  it('marks a working day with nothing recorded as an absence, and skips the weekend', () => {
    const series = fillAttendanceSeries(build());

    expect(series.map((day) => day.attendanceDate)).toEqual([
      '2026-08-09',
      '2026-08-06',
      '2026-08-05',
      '2026-08-04',
      '2026-08-03',
    ]);
    expect(new Set(series.map((day) => day.attendanceStatus))).toEqual(
      new Set([AttendanceStatus.ABSENT]),
    );
  });

  it('keeps a recorded day exactly as it was, whatever the calendar says', () => {
    // Clocked in on a public holiday and on a Saturday: both are what actually happened.
    const holidayRow = recorded('2026-08-05', AttendanceStatus.LATE);
    const saturdayRow = recorded('2026-08-08', AttendanceStatus.ON_TIME);

    const series = fillAttendanceSeries(
      build({
        records: [holidayRow, saturdayRow],
        holidays: new Map([['2026-08-05', 'Independence Day']]),
      }),
    );

    // Equal in every field: the record is the truth of the day, and the series only adds
    // whether anybody has since condemned it, which here nobody has.
    expect(series.find((day) => day.attendanceDate === '2026-08-05')).toEqual(holidayRow);
    expect(series.find((day) => day.attendanceDate === '2026-08-08')).toEqual(saturdayRow);
  });

  it('names a holiday and a leave day rather than calling either an absence', () => {
    const series = fillAttendanceSeries(
      build({
        holidays: new Map([['2026-08-04', 'Eid']]),
        leave: new Map([['2026-08-06', 'Sick Leave']]),
      }),
    );

    expect(statusOf(series)['2026-08-04']).toBe(AttendanceStatus.HOLIDAY);
    expect(series.find((day) => day.attendanceDate === '2026-08-04')?.note).toBe('Eid');
    expect(statusOf(series)['2026-08-06']).toBe(AttendanceStatus.ON_LEAVE);
    expect(series.find((day) => day.attendanceDate === '2026-08-06')?.note).toBe('Sick Leave');
  });

  it('never judges today or the future', () => {
    // It is Wednesday morning: Monday and Tuesday can be absences, Wednesday cannot yet.
    const series = fillAttendanceSeries(build({ today: '2026-08-05' }));

    expect(series.map((day) => day.attendanceDate)).toEqual(['2026-08-04', '2026-08-03']);
  });

  it('still shows today when something was recorded on it', () => {
    const series = fillAttendanceSeries(
      build({ today: '2026-08-05', records: [recorded('2026-08-05', AttendanceStatus.ON_TIME)] }),
    );

    expect(statusOf(series)['2026-08-05']).toBe(AttendanceStatus.ON_TIME);
  });

  it('gives a synthesised day an id that cannot collide with a real row', () => {
    const [absent] = fillAttendanceSeries(build({ ...WEEK, to: '2026-08-03' }));

    expect(absent?.id).toBe('absent-2026-08-03');
    expect(absent?.totalWorkSeconds).toBe(0);
    expect(absent?.firstClockInAt).toBeNull();
  });

  it('counts a gap with no leave asked for as an unauthorised absence', () => {
    // Expected in, asked for nothing, did not come: that is the absence the score charges.
    const [monday] = fillAttendanceSeries(build({ from: '2026-08-03', to: '2026-08-03' }));

    expect(monday?.attendanceStatus).toBe(AttendanceStatus.ABSENT);
    expect(monday?.unauthorizedAbsence).toEqual({
      source: 'NO_REQUEST',
      markedBy: null,
      note: null,
    });
  });

  it('charges every unexplained gap in the range, however far back', () => {
    /*
     * The series once took a floor -- a gap before the day the score went live was an
     * absence in the history but not a charged one -- and it no longer does. The month is
     * counted whole, so both of these days cost.
     */
    const [tuesday, monday] = fillAttendanceSeries(build({ from: '2026-08-03', to: '2026-08-04' }));

    expect(monday?.unauthorizedAbsence?.source).toBe('NO_REQUEST');
    expect(tuesday?.unauthorizedAbsence?.source).toBe('NO_REQUEST');
  });

  it('does not charge a gap that a leave request covers, waiting or refused', () => {
    // The day was asked for. A refusal taken anyway is the leave score's to charge, and
    // charging it here as well would be the same day paid for twice.
    const [monday] = fillAttendanceSeries(
      build({
        from: '2026-08-03',
        to: '2026-08-03',
        requestedLeaveDates: new Set(['2026-08-03']),
      }),
    );

    expect(monday?.attendanceStatus).toBe(AttendanceStatus.ABSENT);
    expect(monday?.unauthorizedAbsence).toBeNull();
  });

  it('carries the manager’s mark, with who and why, over a day that was asked for', () => {
    const mark = { source: 'MANAGER' as const, markedBy: null, note: 'No word all day.' };
    const [monday] = fillAttendanceSeries(
      build({
        from: '2026-08-03',
        to: '2026-08-03',
        requestedLeaveDates: new Set(['2026-08-03']),
        markedAbsences: new Map([['2026-08-03', mark]]),
      }),
    );

    expect(monday?.unauthorizedAbsence).toEqual(mark);
  });

  it('attaches a manager’s mark to a day that has a record on it', () => {
    // Five minutes badged in is the manager's call to make.
    const mark = { source: 'MANAGER' as const, markedBy: null, note: null };
    const [monday] = fillAttendanceSeries(
      build({
        from: '2026-08-03',
        to: '2026-08-03',
        records: [recorded('2026-08-03', AttendanceStatus.ON_TIME)],
        markedAbsences: new Map([['2026-08-03', mark]]),
      }),
    );

    expect(monday?.attendanceStatus).toBe(AttendanceStatus.ON_TIME);
    expect(monday?.unauthorizedAbsence).toEqual(mark);
  });
});
