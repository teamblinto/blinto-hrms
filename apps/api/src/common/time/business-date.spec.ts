import {
  addDays,
  businessDate,
  businessTime,
  compareClockTime,
  datesBetween,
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
    expect(compareClockTime('08:29', '08:30:00')).toBeLessThan(0);
    expect(compareClockTime('08:30', '08:30:00')).toBe(0);
    expect(compareClockTime('08:44:59', '08:45:00')).toBeLessThan(0);
    expect(compareClockTime('08:46', '08:45:00')).toBeGreaterThan(0);
  });
});
