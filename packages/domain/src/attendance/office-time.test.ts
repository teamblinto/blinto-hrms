import type { OfficeTime } from '@repo/types';
import { describe, expect, it } from 'vitest';

import {
  fullDay,
  officeTimeBase,
  officeTimeConfirmText,
  officeTimeDiff,
  type OfficeTimeDraft,
  officeTimeOn,
  officeTimePreview,
  officeTimeUnchanged,
  shiftText,
  timeShow,
  upcomingBanner,
  upcomingOfficeTime,
  validateOfficeTime,
} from './office-time';

const OT: OfficeTime = {
  effectiveFrom: '2000-01-01',
  start: 510,
  end: 1020,
  breakStart: 780,
  breakEnd: 855,
  graceMinutes: 15,
  latestArrival: 570,
  monthlyLateLimit: 2,
};
const draft = (v: Partial<OfficeTimeDraft> = {}): OfficeTimeDraft => ({
  start: 510,
  end: 1020,
  graceMinutes: 15,
  latestArrival: 570,
  monthlyLateLimit: 2,
  ...v,
});
const today = '2026-12-10';

describe('versions', () => {
  const later = { ...OT, effectiveFrom: '2026-12-15', start: 540 };
  const versions = [later, OT];

  it('picks the greatest effectiveFrom on or before the date', () => {
    expect(officeTimeOn(versions, '2026-12-14')).toBe(OT);
    expect(officeTimeOn(versions, '2026-12-15')).toBe(later);
    expect(() => officeTimeOn(versions, '1999-12-31')).toThrow();
  });

  it('finds the pending change', () => {
    expect(upcomingOfficeTime(versions, today)).toBe(later);
    expect(upcomingOfficeTime(versions, '2026-12-15')).toBeNull();
  });
});

describe('texts', () => {
  it('ports shiftText, fullDay, timeShow, banner', () => {
    expect(shiftText(OT)).toBe('Shift 8:30 AM to 5:00 PM. Late after 8:45 AM.');
    expect(fullDay(OT)).toBe(435);
    expect(timeShow('graceMinutes', 1)).toBe('1 minute');
    expect(timeShow('graceMinutes', 15)).toBe('15 minutes');
    expect(timeShow('monthlyLateLimit', 2)).toBe('2');
    expect(timeShow('latestArrival', 570)).toBe('9:30 AM');
    expect(upcomingBanner({ ...OT, effectiveFrom: '2026-12-15' }, OT)).toBe(
      'New times start on Dec 15, 2026. Until then: Shift 8:30 AM to 5:00 PM. Late after 8:45 AM.',
    );
  });

  it('previews the form (time.js:42)', () => {
    expect(officeTimePreview(draft({ start: Number.NaN }), OT)).toBe(
      'Fill in every field to see the result.',
    );
    expect(officeTimePreview(draft({ latestArrival: 520 }), OT)).toBe(
      'On time until 8:45 AM. The latest allowed arrival must be 8:45 AM or later.',
    );
    expect(officeTimePreview(draft(), OT)).toBe(
      'On time until 8:30 AM. Grace time until 8:45 AM. Allowed late arrival until 9:30 AM, 2 times a month. A full day is 7h 15m of work.',
    );
    expect(officeTimePreview(draft({ monthlyLateLimit: 1 }), OT)).toContain('1 time a month');
  });
});

describe('validateOfficeTime (first failure wins)', () => {
  const v = (d: Partial<OfficeTimeDraft>, startsOn = today) =>
    validateOfficeTime({ ...draft(d), startsOn }, today);

  it.each([
    [{ end: 510 }, 'end', 'Office must end after it starts.'],
    [{ end: 500, graceMinutes: 999 }, 'end', 'Office must end after it starts.'],
    [{ graceMinutes: 121 }, 'graceMinutes', 'Enter a whole number from 0 to 120.'],
    [{ graceMinutes: 1.5 }, 'graceMinutes', 'Enter a whole number from 0 to 120.'],
    [{ graceMinutes: -1 }, 'graceMinutes', 'Enter a whole number from 0 to 120.'],
    [{ latestArrival: 524 }, 'latestArrival', 'Use 8:45 AM or later.'],
    [{ latestArrival: 1020 }, 'latestArrival', 'Use a time before office ends.'],
    [{ monthlyLateLimit: 32 }, 'monthlyLateLimit', 'Enter a whole number from 0 to 31.'],
  ])('%o → %s', (d, field, message) => {
    expect(v(d)).toEqual({ field, message });
  });

  it('refuses a past start date and accepts today or later', () => {
    expect(v({}, '2026-12-09')).toEqual({
      field: 'startsOn',
      message: 'Choose today or a later date.',
    });
    expect(v({}, today)).toBeNull();
    expect(
      v({ graceMinutes: 0, latestArrival: 510, monthlyLateLimit: 0 }, '2027-01-01'),
    ).toBeNull();
  });
});

describe('diff, unchanged and confirm', () => {
  const up = { ...OT, effectiveFrom: '2026-12-15', graceMinutes: 10 };

  it('compares with the current version when starting later without a pending change', () => {
    expect(officeTimeBase(OT, null, '2026-12-20', today)).toBe(OT);
    expect(officeTimeBase(OT, up, today, today)).toBe(up);
    expect(officeTimeBase(OT, null, today, today)).toBe(OT);
  });

  it('lists changed fields with prototype labels', () => {
    expect(officeTimeDiff(OT, draft({ graceMinutes: 10, monthlyLateLimit: 3 }))).toEqual([
      {
        field: 'graceMinutes',
        setting: 'Grace period in minutes',
        before: '15 minutes',
        after: '10 minutes',
      },
      {
        field: 'monthlyLateLimit',
        setting: 'Allowed late arrivals each month',
        before: '2',
        after: '3',
      },
    ]);
  });

  it('says nothing changed when no field and no date moved', () => {
    expect(officeTimeUnchanged([], today, null, today)).toBe(true);
    expect(officeTimeUnchanged([], '2026-12-20', null, today)).toBe(true);
    expect(officeTimeUnchanged([], '2026-12-15', up, today)).toBe(true);
    expect(officeTimeUnchanged([], '2026-12-16', up, today)).toBe(false); // moving the pending change
  });

  it('writes the confirm text (time.js:59)', () => {
    const diff = officeTimeDiff(OT, draft({ graceMinutes: 10 }));
    expect(officeTimeConfirmText(diff, today, today)).toBe(
      'Grace period in minutes: 15 minutes to 10 minutes. Starts today, also for people who have already clocked in today. Past days do not change.',
    );
    expect(officeTimeConfirmText([], '2026-12-15', today)).toBe(
      'Starts on Dec 15, 2026. Past days do not change.',
    );
  });
});
