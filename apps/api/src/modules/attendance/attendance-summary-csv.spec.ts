import { toCsv } from '../../common/csv';
import {
  buildSummaryRows,
  isInTime,
  isLate,
  isOnLeave,
  SUMMARY_HEADERS,
  type SummaryDay,
  type SummaryEmployee,
  tally,
} from './attendance-summary-csv';

function day(date: string, overrides: Partial<SummaryDay> = {}): SummaryDay {
  return {
    date,
    firstClockIn: null,
    lastClockOut: null,
    status: 'ABSENT',
    ...overrides,
  };
}

const SHEET: SummaryEmployee[] = [
  {
    employeeName: 'Mukta Rahman',
    score: 80,
    days: [
      day('2026-09-01', { status: 'ON_TIME', firstClockIn: '08:24', lastClockOut: '17:31' }),
      day('2026-09-02', { status: 'LATE', firstClockIn: '09:12', lastClockOut: '17:40' }),
      day('2026-09-03', { status: 'BUFFER', firstClockIn: '08:41', lastClockOut: '17:02' }),
      day('2026-09-04', { status: 'ON_LEAVE' }),
      day('2026-09-07'),
    ],
  },
];

describe('how a day is answered', () => {
  it('counts only a genuine late arrival as late', () => {
    expect(isLate('LATE')).toBe(true);
    expect(isLate('ON_TIME')).toBe(false);
    expect(isLate('ABSENT')).toBe(false);
  });

  it('counts the buffer as in time', () => {
    /*
     * The band between the on-time mark and the one lateness is counted from -- 08:40 where
     * the policy grants until 08:45. Every other reader of these records treats it as
     * punctual, and a sheet that answered "No" to both columns on the same day would read as
     * a fault.
     */
    expect(isInTime('BUFFER')).toBe(true);
    expect(isInTime('ON_TIME')).toBe(true);
    expect(isInTime('LATE')).toBe(false);
  });

  it('never answers Yes to both late and in time', () => {
    for (const status of ['ON_TIME', 'BUFFER', 'LATE', 'ABSENT', 'ON_LEAVE', 'HOLIDAY'] as const) {
      expect(isLate(status) && isInTime(status)).toBe(false);
    }
  });

  it('separates leave from absence', () => {
    // A day off that was asked for is not a day missed, and the two columns must not blur.
    expect(isOnLeave('ON_LEAVE')).toBe(true);
    expect(isOnLeave('ABSENT')).toBe(false);
  });
});

describe('the totals at the foot', () => {
  it('counts each kind of day once', () => {
    const counts = tally(SHEET[0]?.days ?? []);

    expect(counts).toEqual({ late: 1, inTime: 2, onLeave: 1, absent: 1 });
  });

  it('answers an empty range with zeros rather than nothing', () => {
    expect(tally([])).toEqual({ late: 0, inTime: 0, onLeave: 0, absent: 0 });
  });
});

describe('the sheet', () => {
  const rows = buildSummaryRows(SHEET);

  it('gives every row the same number of columns', () => {
    /*
     * Including the blank separator and the summary block. A ragged row is what makes a
     * strict parser give up halfway down a file that a spreadsheet would have opened.
     */
    for (const row of rows) {
      expect(row).toHaveLength(SUMMARY_HEADERS.length);
    }
  });

  it('puts one row per day, oldest first, before the totals', () => {
    expect(rows.slice(0, 5).map((row) => String(row[0]).trimStart())).toEqual([
      '2026-09-01',
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
      '2026-09-07',
    ]);
  });

  it('separates the totals from the days with a blank line and a heading', () => {
    // Without them a spreadsheet reads the summary as five more days of attendance.
    expect(rows[5]?.every((cell) => cell === '')).toBe(true);
    expect(rows[6]?.[0]).toBe('Summary');
    expect(rows[7]?.[0]).toBe('Employee');
    expect(rows[8]).toEqual(['Mukta Rahman', 1, 2, 1, 1, 5, 80]);
  });

  it('reports the score once, with the totals, and never against a day', () => {
    /*
     * A score is a figure for a month. Against each day it said the same thing twenty times
     * and put a column of identical numbers in front of somebody who might reasonably try to
     * sum it. It belongs with the other totals.
     */
    expect(SUMMARY_HEADERS).not.toContain('Attendance Score');
    expect(rows[7]).toContain('Attendance Score');
    expect(rows[8]?.at(-1)).toBe(80);
  });

  it('writes nothing rather than "null" where there is no clock-in', () => {
    // An absent day has no times, and the word `null` in a spreadsheet cell is a bug report.
    expect(rows[4]?.[2]).toBe('');
    expect(rows[4]?.[3]).toBe('');
  });

  it('hands the date and the times over as text, so neither can render as hashes', () => {
    /*
     * The bug this was written for, twice. A spreadsheet replaces a date or a time with
     * `#####` whenever the rendered value is wider than its column -- and a date in the
     * reader's own locale is ten characters against a default column of 8.43, so it always
     * is. Shortening the values was not enough; they have to stop being dates at all, which
     * the leading tab is what does.
     */
    for (const row of rows.slice(0, SHEET[0]?.days.length ?? 0)) {
      expect(String(row[0]).startsWith('	')).toBe(true);

      for (const cell of [row[2], row[3]]) {
        expect(cell === '' || String(cell).startsWith('	')).toBe(true);
      }
    }
  });

  it('leaves the names and the totals alone', () => {
    // Only the columns a spreadsheet would otherwise interpret are coerced. A name is
    // already text, and a count is a number somebody may well want to total.
    expect(String(rows[0]?.[1])).toBe('Mukta Rahman');
    expect(rows[8]?.slice(1, 7)).toEqual([1, 2, 1, 1, 5, 80]);
  });

  it('survives a round trip through the CSV writer', () => {
    const file = toCsv([...SUMMARY_HEADERS], rows);

    expect(file).toContain('"Date","Employee","First Clock In"');
    expect(file).toContain('"	2026-09-02","Mukta Rahman","	09:12","	17:40","Yes","No","No"');
    expect(file).toContain('"Mukta Rahman","1","2","1","1","5","80"');
  });
});
