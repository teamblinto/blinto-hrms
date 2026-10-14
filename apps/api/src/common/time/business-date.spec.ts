import {
  addDays,
  businessDate,
  businessTime,
  compareClockMinute,
  datesBetween,
  instantAt,
  isoWeekday,
  leaveYearOf,
} from './business-date';

const DHAKA = 'Asia/Dhaka';

describe('business dates', () => {
  it('resolves the business date in the organisation timezone, not UTC', () => {
    // 18:30 UTC is already half past midnight the next day in Dhaka (UTC+6).
    const lateEvening = new Date('2026-08-17T18:30:00Z');

    expect(businessDate('UTC', lateEvening)).toBe('2026-08-17');
    expect(businessDate(DHAKA, lateEvening)).toBe('2026-08-18');
  });

  it('reads the local clock time used to classify a clock-in', () => {
    // 02:29 UTC is 08:29 in Dhaka, one minute inside an 08:30 on-time cutoff.
    expect(businessTime(DHAKA, new Date('2026-08-18T02:29:00Z'))).toBe('08:29:00');
  });

  it('numbers weekdays so Saturday and Sunday are the weekend', () => {
    expect(isoWeekday('2026-08-17')).toBe(1);
    expect(isoWeekday('2026-08-21')).toBe(5);
    expect(isoWeekday('2026-08-22')).toBe(6);
    expect(isoWeekday('2026-08-23')).toBe(7);
  });

  it('expands a date range inclusively and crosses month boundaries', () => {
    expect(datesBetween('2026-08-30', '2026-09-02')).toEqual([
      '2026-08-30',
      '2026-08-31',
      '2026-09-01',
      '2026-09-02',
    ]);
  });

  it('shifts dates across a year boundary', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('treats a January leave year as the calendar year', () => {
    expect(leaveYearOf('2026-01-01', 1)).toBe(2026);
    expect(leaveYearOf('2026-12-31', 1)).toBe(2026);
  });

  it('assigns a later leave-year start to the year it began in', () => {
    expect(leaveYearOf('2026-04-01', 4)).toBe(2026);
    expect(leaveYearOf('2026-03-31', 4)).toBe(2025);
  });

  it('compares clock times regardless of whether seconds are present', () => {
    expect(compareClockMinute('08:29', '08:30:00')).toBeLessThan(0);
    expect(compareClockMinute('08:30', '08:30:00')).toBe(0);
    expect(compareClockMinute('08:44:59', '08:45:00')).toBeLessThan(0);
    expect(compareClockMinute('08:46', '08:45:00')).toBeGreaterThan(0);
  });

  it('treats the whole minute a threshold names as being that minute', () => {
    /*
     * A threshold is a minute, not an instant.
     *
     * Compared to the second, an arrival at 08:30:14 was fourteen seconds late against an
     * 08:30 threshold, and 08:45:59 was a whole minute past an 08:45 one -- both of them
     * inside the minute the organisation had written down. Nobody watching a clock tick to
     * 08:45 believes they have missed 08:45.
     */
    expect(compareClockMinute('08:30:14', '08:30:00')).toBe(0);
    expect(compareClockMinute('08:30:59', '08:30')).toBe(0);
    expect(compareClockMinute('08:45:59', '08:45:00')).toBe(0);
  });

  it('answers in whole minutes past, so the difference is the count', () => {
    // What the late-minutes figure is built on: one minute past 08:45 is 08:46, and it is
    // one, not sixty-nine seconds rounded to something.
    expect(compareClockMinute('08:46:00', '08:45:00')).toBe(1);
    expect(compareClockMinute('08:46:59', '08:45:00')).toBe(1);
    expect(compareClockMinute('09:15:00', '08:45:00')).toBe(30);
  });
});

describe('the instant a wall-clock time names', () => {
  it('reads the time in the office’s own timezone', () => {
    // Dhaka is six hours ahead of UTC all year.
    expect(instantAt('2026-10-14', '09:15', DHAKA).toISOString()).toBe('2026-10-14T03:15:00.000Z');
  });

  it('crosses back into the previous UTC day for an early clock-in', () => {
    expect(instantAt('2026-10-14', '04:30', DHAKA).toISOString()).toBe('2026-10-13T22:30:00.000Z');
  });

  it('follows daylight saving where a zone has it', () => {
    expect(instantAt('2026-01-15', '09:00', 'Europe/London').toISOString()).toBe(
      '2026-01-15T09:00:00.000Z',
    );
    expect(instantAt('2026-07-15', '09:00', 'Europe/London').toISOString()).toBe(
      '2026-07-15T08:00:00.000Z',
    );
  });

  it('reads back as the same date and time it was given', () => {
    const at = instantAt('2026-10-14', '23:59', DHAKA);

    expect(businessDate(DHAKA, at)).toBe('2026-10-14');
    expect(businessTime(DHAKA, at)).toBe('23:59:00');
  });
});
