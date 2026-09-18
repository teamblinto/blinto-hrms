import type { AttendanceDay } from '@repo/types';
import { describe, expect, it } from 'vitest';

import { countByStatus, rangeFor } from './attendance-range';

const TODAY = '2026-09-11';

function day(status: AttendanceDay['attendanceStatus']): AttendanceDay {
  return {
    id: `d-${String(Math.random())}`,
    attendanceDate: TODAY,
    firstClockInAt: null,
    lastClockOutAt: null,
    attendanceStatus: status,
    totalWorkSeconds: 0,
    requiresReview: false,
    note: null,
    unauthorizedAbsence: null,
  };
}

describe('the attendance window', () => {
  it('counts "last N days" inclusively of today', () => {
    expect(rangeFor('7', '', '', TODAY)).toEqual({ from: '2026-09-05', to: TODAY });
    expect(rangeFor('30', '', '', TODAY)).toEqual({ from: '2026-08-13', to: TODAY });
  });

  it('crosses a month boundary without help', () => {
    expect(rangeFor('15', '', '', '2026-09-03')).toEqual({ from: '2026-08-20', to: '2026-09-03' });
  });

  it('is not a range until a custom window has both ends, in order', () => {
    expect(rangeFor('custom', '', '', TODAY)).toBeNull();
    expect(rangeFor('custom', '2026-09-01', '', TODAY)).toBeNull();
    // Backwards is not a range either; the page prompts rather than swapping them silently.
    expect(rangeFor('custom', '2026-09-10', '2026-09-01', TODAY)).toBeNull();
    expect(rangeFor('custom', '2026-09-01', '2026-09-10', TODAY)).toEqual({
      from: '2026-09-01',
      to: '2026-09-10',
    });
  });

  it('falls back to a week for a preset it does not recognise', () => {
    // The value comes from the URL, which anybody can edit.
    expect(rangeFor('abc' as never, '', '', TODAY)).toEqual({ from: '2026-09-05', to: TODAY });
  });
});

describe('counting a series', () => {
  it('treats on time, within grace and late as present', () => {
    const counts = countByStatus([
      day('ON_TIME'),
      day('BUFFER'),
      day('LATE'),
      day('ABSENT'),
      day('ON_LEAVE'),
      day('HOLIDAY'),
      day(null),
    ]);

    expect(counts.present).toBe(3);
    expect(counts.byStatus.ABSENT).toBe(1);
    expect(counts.byStatus.ON_LEAVE).toBe(1);
    expect(counts.byStatus.HOLIDAY).toBe(1);
  });
});
