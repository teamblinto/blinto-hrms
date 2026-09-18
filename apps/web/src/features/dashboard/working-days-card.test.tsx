import type { AttendanceDay } from '@repo/types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { toWorkingDay } from '@/data/adapters';

import { WorkingDaysCard } from './working-days-card';

/**
 * The recent-attendance table, driven by the real adapter.
 *
 * Deliberately not given hand-built `WorkingDay` objects. The bug this guards against was a
 * mismatch *between* the adapter and the card -- the adapter returned a date already
 * formatted as "Jun 30" and the card ran a date formatter over it again, so every row read
 * "Invalid Date" -- and a fixture written to suit the card would have hidden exactly that.
 * Feeding the API shape through the adapter is what makes the seam the thing under test.
 */
function buildDay(overrides: Partial<AttendanceDay> = {}): AttendanceDay {
  return {
    id: 'attendance-1',
    attendanceDate: '2026-06-30',
    firstClockInAt: '2026-06-30T03:11:00.000Z',
    lastClockOutAt: '2026-06-30T11:27:00.000Z',
    attendanceStatus: 'ON_TIME',
    totalWorkSeconds: 8 * 3600,
    requiresReview: false,
    note: null,
    unauthorizedAbsence: null,
    ...overrides,
  };
}

describe('WorkingDaysCard', () => {
  it('never renders Invalid Date', () => {
    // The regression, stated as plainly as it appeared on screen.
    render(<WorkingDaysCard days={[buildDay()].map(toWorkingDay)} />);

    expect(screen.queryByText(/invalid date/i)).toBeNull();
  });

  it('shows the weekday and the date it belongs to', () => {
    render(<WorkingDaysCard days={[buildDay()].map(toWorkingDay)} />);

    // 30 June 2026 is a Tuesday.
    expect(screen.getByText('Tue')).toBeInTheDocument();
    expect(screen.getByText('Jun 30')).toBeInTheDocument();
  });

  it('renders a row per day, including days with nothing recorded', () => {
    const days = [
      buildDay({ id: 'a', attendanceDate: '2026-06-30' }),
      buildDay({
        id: 'b',
        attendanceDate: '2026-06-29',
        firstClockInAt: null,
        lastClockOutAt: null,
        attendanceStatus: 'ABSENT',
      }),
    ].map(toWorkingDay);

    render(<WorkingDaysCard days={days} />);

    expect(screen.getByText('Jun 30')).toBeInTheDocument();
    expect(screen.getByText('Jun 29')).toBeInTheDocument();
    // An absent day still occupies a row; the times read as dashes rather than blanks.
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByText(/invalid date/i)).toBeNull();
  });

  it('reads clock times on a twelve-hour clock', () => {
    // The times are rendered in the reader's own timezone, so the exact hour depends on
    // where the test runs -- but the meridiem must be there either way, and no row may
    // show a 24-hour hour like "15:11".
    render(<WorkingDaysCard days={[buildDay()].map(toWorkingDay)} />);

    // Both cells, clock-in and clock-out: each carries a meridiem, so neither is being
    // rendered on a 24-hour clock.
    expect(screen.getAllByText(/^\d{1,2}:\d{2}\s?(AM|PM)$/i)).toHaveLength(2);
  });
});
