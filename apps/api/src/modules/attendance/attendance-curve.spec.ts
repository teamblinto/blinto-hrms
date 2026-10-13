import type { AttendanceDay, AttendanceStatus, CurveDay } from '@repo/types';

import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { Permission } from '../rbac/permission';
import {
  bucketCurveDays,
  countCurveDays,
  curveBuckets,
  curveDays,
  curveRange,
} from './attendance-curve';
import {
  AttendanceCurveController,
  REPORT_CSV_HEADERS,
  reportCsvRows,
} from './attendance-curve.controller';

function seriesDay(
  date: string,
  status: AttendanceStatus,
  extra: Partial<AttendanceDay> = {},
): AttendanceDay {
  return {
    id: `${status}-${date}`,
    attendanceDate: date,
    firstClockInAt: status === 'ABSENT' || status === 'ON_LEAVE' ? null : `${date}T03:00:00Z`,
    lastClockOutAt: null,
    attendanceStatus: status,
    totalWorkSeconds: 0,
    requiresReview: false,
    note: null,
    unauthorizedAbsence:
      status === 'ABSENT' ? { source: 'NO_REQUEST', markedBy: null, note: null } : null,
    ...extra,
  };
}

/** Thursday 1 October 2026 to Tuesday 6 October: Sat 3 and Sun 4 are the weekend. */
function october(
  series: AttendanceDay[],
  options: { todayCounts?: boolean; pending?: string[]; countableFrom?: string | null } = {},
): CurveDay[] {
  return curveDays({
    from: '2026-10-01',
    to: '2026-10-06',
    today: '2026-10-06',
    todayCounts: options.todayCounts ?? false,
    series,
    pendingLeaveDates: new Set(options.pending ?? []),
    countableFrom: options.countableFrom === undefined ? '2026-01-01' : options.countableFrom,
  });
}

const statuses = (days: CurveDay[]): string[] =>
  days.map((day) => `${day.date.slice(8)} ${day.status}`);

describe('the period a curve covers', () => {
  it.each([
    ['THIS_MONTH', '2026-10-01', 'WEEK'],
    ['LAST_3_MONTHS', '2026-08-01', 'MONTH'],
    ['LAST_6_MONTHS', '2026-05-01', 'MONTH'],
    ['THIS_YEAR', '2026-01-01', 'MONTH'],
  ] as const)('%s runs from %s to today, in %s bars', (period, from, step) => {
    expect(curveRange(period, '2026-10-13')).toEqual({ from, to: '2026-10-13', step });
  });

  it('reaches back across the new year', () => {
    expect(curveRange('LAST_6_MONTHS', '2026-02-10').from).toBe('2025-09-01');
    expect(curveRange('LAST_3_MONTHS', '2026-01-31').from).toBe('2025-11-01');
  });
});

describe('the days of a curve', () => {
  it('reads each status, with the grace period as on time', () => {
    const days = october([
      seriesDay('2026-10-01', 'ON_TIME'),
      seriesDay('2026-10-02', 'BUFFER'),
      seriesDay('2026-10-05', 'LATE'),
    ]);

    expect(statuses(days)).toEqual([
      '01 ON_TIME',
      '02 ON_TIME',
      // The weekend is not in the series at all: a gap.
      '03 OFF',
      '04 OFF',
      '05 LATE',
      // Today, before the shift has ended.
      '06 NOT_COUNTED',
    ]);
  });

  it('counts today once the shift is over, absence included', () => {
    const days = october([seriesDay('2026-10-06', 'ABSENT')], { todayCounts: true });

    expect(days.at(-1)?.status).toBe('ABSENT');
  });

  it('shows leave of any type as leave, and a holiday as a gap', () => {
    const days = october([
      seriesDay('2026-10-01', 'ON_LEAVE', { note: 'Sick Leave' }),
      seriesDay('2026-10-02', 'HOLIDAY', { note: 'Durga Puja' }),
    ]);

    expect(days[0]).toMatchObject({ status: 'LEAVE', note: 'Sick Leave' });
    expect(days[1]).toMatchObject({ status: 'OFF', note: 'Durga Puja' });
  });

  it('sets aside a day under leave still waiting for a decision', () => {
    const days = october([seriesDay('2026-10-01', 'ABSENT', { unauthorizedAbsence: null })], {
      pending: ['2026-10-01'],
    });

    expect(days[0]?.status).toBe('PENDING');
  });

  it('still counts the absence when a manager marked the day, pending leave or not', () => {
    const days = october(
      [
        seriesDay('2026-10-01', 'ABSENT', {
          unauthorizedAbsence: { source: 'MANAGER', markedBy: null, note: null },
        }),
      ],
      { pending: ['2026-10-01'] },
    );

    expect(days[0]?.status).toBe('ABSENT');
  });

  it('counts a refused request taken anyway as an absence, since only pending is set aside', () => {
    const days = october([seriesDay('2026-10-01', 'ABSENT', { unauthorizedAbsence: null })]);

    expect(days[0]?.status).toBe('ABSENT');
  });

  it('counts nothing before the day somebody joined', () => {
    const days = october([seriesDay('2026-10-01', 'ABSENT'), seriesDay('2026-10-02', 'ON_TIME')], {
      countableFrom: '2026-10-02',
    });

    expect(statuses(days).slice(0, 2)).toEqual(['01 NOT_COUNTED', '02 ON_TIME']);
  });

  it('counts nothing at all for somebody with no countable day', () => {
    const days = october([seriesDay('2026-10-01', 'ABSENT')], { countableFrom: null });

    expect(days.every((day) => day.status === 'NOT_COUNTED')).toBe(true);
  });

  it('totals only the four counted statuses', () => {
    const days = october(
      [
        seriesDay('2026-10-01', 'ON_TIME'),
        seriesDay('2026-10-02', 'LATE'),
        seriesDay('2026-10-05', 'ON_LEAVE'),
        seriesDay('2026-10-06', 'ABSENT'),
      ],
      { todayCounts: true },
    );

    expect(countCurveDays(days)).toEqual({ onTime: 1, late: 1, absent: 1, leave: 1 });
  });
});

describe('the bars of a curve', () => {
  it('cuts this month into weeks starting Monday, the first one from the 1st', () => {
    expect(curveBuckets('2026-10-01', '2026-10-13', 'WEEK')).toEqual([
      { key: '2026-10-01', from: '2026-10-01', to: '2026-10-04' },
      { key: '2026-10-05', from: '2026-10-05', to: '2026-10-11' },
      { key: '2026-10-12', from: '2026-10-12', to: '2026-10-13' },
    ]);
  });

  it('cuts longer periods into calendar months, the last one ending today', () => {
    expect(curveBuckets('2026-08-01', '2026-10-13', 'MONTH')).toEqual([
      { key: '2026-08', from: '2026-08-01', to: '2026-08-31' },
      { key: '2026-09', from: '2026-09-01', to: '2026-09-30' },
      { key: '2026-10', from: '2026-10-01', to: '2026-10-13' },
    ]);
  });

  it('totals each bar from its own days', () => {
    const days = october([seriesDay('2026-10-01', 'ON_TIME'), seriesDay('2026-10-05', 'LATE')], {
      todayCounts: false,
    });

    expect(bucketCurveDays(days, '2026-10-01', '2026-10-06', 'WEEK')).toEqual([
      {
        key: '2026-10-01',
        from: '2026-10-01',
        to: '2026-10-04',
        counts: { onTime: 1, late: 0, absent: 0, leave: 0 },
      },
      {
        key: '2026-10-05',
        from: '2026-10-05',
        to: '2026-10-06',
        counts: { onTime: 0, late: 1, absent: 0, leave: 0 },
      },
    ]);
  });
});

describe('who may read curves and reports', () => {
  function required(method: string): unknown {
    const handler: unknown = Object.getOwnPropertyDescriptor(
      AttendanceCurveController.prototype,
      method,
    )?.value;

    return Reflect.getMetadata(PERMISSIONS_KEY, handler as object);
  }

  it('lets everybody read their own curve', () => {
    expect(required('mine')).toEqual([Permission.ATTENDANCE_SELF]);
  });

  it('keeps anybody else’s curve, the report and its export to HR and administrators', () => {
    for (const method of ['forEmployee', 'report', 'exportReport']) {
      expect(required(method)).toEqual([Permission.ATTENDANCE_READ_ANY]);
    }
  });
});

describe('the report as CSV', () => {
  it('has one row per employee, in the table’s columns', () => {
    const rows = reportCsvRows({
      period: 'THIS_MONTH',
      from: '2026-10-01',
      to: '2026-10-13',
      step: 'WEEK',
      employeeCount: 1,
      totals: { onTime: 8, late: 1, absent: 1, leave: 0 },
      buckets: [],
      departments: [],
      employees: [
        {
          employee: {
            id: 'u1',
            employeeId: 'EMP-1',
            employeeCode: 'BLT-1',
            firstName: 'Imran',
            lastName: 'Hossain',
            fullName: 'Imran Hossain',
            avatarUrl: null,
            designation: 'Engineer',
            department: 'Engineering',
          },
          counts: { onTime: 8, late: 1, absent: 1, leave: 0 },
          onTimeRate: 80,
        },
      ],
    });

    expect(REPORT_CSV_HEADERS).toHaveLength(8);
    // The ID as text, so a spreadsheet does not turn it into a number or a date.
    expect(rows).toEqual([['\tEMP-1', 'Imran Hossain', 'Engineering', 8, 1, 1, 0, 80]]);
  });
});
