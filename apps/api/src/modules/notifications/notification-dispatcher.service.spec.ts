import { formatOfficeTime } from './notification-dispatcher.service';

/**
 * The clock time written into an attendance notification.
 *
 * These exist because of a specific report: an employee clocked in at 10:01 in Dhaka and
 * the whole company was told "clocked in at 04:00". The formatter had been given no
 * timezone, so it used the one belonging to the process -- UTC in a container -- and a
 * 24-hour format that did not even say which half of the day it meant.
 *
 * The instants are fixed and every zone is named, so nothing here depends on where the
 * suite runs. That matters: on a developer machine set to Asia/Dhaka the original bug was
 * invisible, which is how it reached production.
 */
describe('formatOfficeTime', () => {
  it('reads an instant in the office timezone, not the process timezone', () => {
    // The exact case reported. 04:01 UTC is 10:01 in Dhaka, six hours ahead.
    expect(formatOfficeTime('2026-08-24T04:01:00.000Z', 'Asia/Dhaka')).toBe('10:01 AM');
  });

  it('says which half of the day it means', () => {
    // "04:00" was ambiguous even when the hour was right.
    expect(formatOfficeTime('2026-08-24T04:00:00.000Z', 'UTC')).toBe('4:00 AM');
    expect(formatOfficeTime('2026-08-24T16:00:00.000Z', 'UTC')).toBe('4:00 PM');
  });

  it('gives a different answer per timezone for the same instant', () => {
    // The property the bug violated: the zone is what decides, so it cannot be omitted.
    const instant = '2026-08-24T04:01:00.000Z';

    expect(formatOfficeTime(instant, 'UTC')).toBe('4:01 AM');
    expect(formatOfficeTime(instant, 'Asia/Dhaka')).toBe('10:01 AM');
    expect(formatOfficeTime(instant, 'Asia/Kolkata')).toBe('9:31 AM');
  });

  it('handles both ends of the day', () => {
    // Midnight and noon are the two a 12-hour clock gets wrong if written by hand.
    expect(formatOfficeTime('2026-08-23T18:00:00.000Z', 'Asia/Dhaka')).toBe('12:00 AM');
    expect(formatOfficeTime('2026-08-24T06:00:00.000Z', 'Asia/Dhaka')).toBe('12:00 PM');
  });

  it('crosses the date line into the next local day', () => {
    // 20:30 UTC is already half past two the following morning in Dhaka. The time is what
    // this formats; which business day it belongs to is decided elsewhere, by `businessDate`
    // against the same timezone.
    expect(formatOfficeTime('2026-08-24T20:30:00.000Z', 'Asia/Dhaka')).toBe('2:30 AM');
  });

  it('applies daylight saving where the zone observes it', () => {
    // Dhaka has no DST, so a zone that does is the only way to show the offset is resolved
    // per instant rather than fixed.
    expect(formatOfficeTime('2026-01-15T12:00:00.000Z', 'Europe/London')).toBe('12:00 PM');
    expect(formatOfficeTime('2026-07-15T12:00:00.000Z', 'Europe/London')).toBe('1:00 PM');
  });
});
