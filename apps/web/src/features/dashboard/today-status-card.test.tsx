import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { TodayStatus } from '@/data/types';

import { TodayStatusCard } from './today-status-card';

/**
 * A day holds as many sessions as somebody starts, and the two pieces of state that decide
 * what the card offers are genuinely different: `checkInAt` is the day's first arrival and
 * never goes back to null, while `active` is whether a session is open right now.
 */
function status(overrides: Partial<TodayStatus> = {}): TodayStatus {
  return {
    workingHours: '0h 0m',
    active: false,
    checkInAt: null,
    checkOutAt: null,
    arrival: 'unknown',
    minutesLate: null,
    ...overrides,
  };
}

function renderCard(value: TodayStatus): { checkIn: () => void; checkOut: () => void } {
  const checkIn = vi.fn();
  const checkOut = vi.fn();

  render(<TodayStatusCard status={value} onCheckIn={checkIn} onCheckOut={checkOut} />);

  return { checkIn, checkOut };
}

describe('clocking in and out through the day', () => {
  it('offers Check In before the day has started, and nothing to check out of', () => {
    renderCard(status());

    expect(screen.getByRole('button', { name: 'Check In' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Check Out' })).toBeDisabled();
  });

  it('offers only Check Out while a session is open', () => {
    renderCard(status({ active: true, checkInAt: '9:02 am', arrival: 'on-time' }));

    expect(screen.getByRole('button', { name: 'Check Out' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /check in/i })).not.toBeInTheDocument();
    expect(screen.getByText('On Time')).toBeInTheDocument();
  });

  it('lets somebody clock in again after clocking out', async () => {
    /*
     * The regression this covers: the buttons were read off the day's first clock-in rather
     * than off the open session, so clocking out left the card with no way back in. The
     * server had no such objection -- there was simply nothing to press, which is how coming
     * back from lunch became impossible.
     */
    const { checkIn } = renderCard(
      status({ active: false, checkInAt: '9:02 am', checkOutAt: '1:15 pm', arrival: 'on-time' }),
    );

    const again = screen.getByRole('button', { name: 'Check In Again' });

    await userEvent.click(again);

    expect(checkIn).toHaveBeenCalledOnce();
  });

  it('keeps the morning’s arrival badge visible after clocking out', () => {
    // Being late is a fact about the day, not about the session, and this card is the only
    // place an employee is told it. Offering the way back in must not take it away.
    renderCard(
      status({
        active: false,
        checkInAt: '9:40 am',
        checkOutAt: '1:15 pm',
        arrival: 'late',
        minutesLate: 25,
      }),
    );

    expect(screen.getByText('Late')).toBeInTheDocument();
    expect(screen.getByText('25m late')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check In Again' })).toBeEnabled();
  });

  it('does not claim the day is over once a session has closed', () => {
    // "Completed" beside a button offering the way back in would contradict it.
    renderCard(status({ active: false, checkInAt: '9:02 am', checkOutAt: '1:15 pm' }));

    expect(screen.getByText('Clocked Out')).toBeInTheDocument();
    expect(screen.getByText('1:15 pm')).toBeInTheDocument();
  });
});
