import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithApp, stubApi } from '@/lib/test-utils';

import { DatePicker } from './date-picker';
import { Dialog } from './dialog';
import { Field } from './field';

afterEach(() => {
  vi.unstubAllGlobals();
});

function Harness({ min, onClose = () => undefined }: { min?: string; onClose?: () => void }) {
  const [v, setV] = useState('2026-12-10');

  return (
    <Dialog title="Dates" onClose={onClose}>
      <Field label="Start date">
        <DatePicker
          value={v}
          onChange={setV}
          min={min}
          rangeFrom="2026-12-10"
          rangeTo="2026-12-14"
        />
      </Field>
    </Dialog>
  );
}

describe('DatePicker (datepicker.js)', () => {
  it('shows the date, opens a Monday-first month and names holidays', async () => {
    stubApi({ '/calendar/holidays': [{ date: '2026-12-16', name: 'Victory Day' }] });
    renderWithApp(<Harness />);
    const user = userEvent.setup();
    const btn = screen.getByRole('button', { name: 'Start date' });
    expect(btn).toHaveTextContent('Thu, Dec 10, 2026');
    await user.click(btn);
    const grid = screen.getByRole('dialog', { name: 'Choose a date' });
    expect(grid.querySelector('.dpgrid span')).toHaveTextContent('Mo');
    expect(screen.getByRole('button', { name: 'Thursday, December 10, 2026' })).toHaveFocus();
    expect(
      await screen.findByRole('button', { name: 'Wednesday, December 16, 2026, Victory Day' }),
    ).toHaveClass('off');
    expect(screen.getByRole('button', { name: 'Saturday, December 12, 2026' })).toHaveClass('rng');
  });

  it('moves by day and week with the arrows and picks with Enter', async () => {
    stubApi();
    renderWithApp(<Harness />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start date' }));
    await user.keyboard('{ArrowRight}{ArrowDown}');
    expect(screen.getByRole('button', { name: 'Friday, December 18, 2026' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByText('January 2027')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Start date' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Start date' })).toHaveTextContent(
      'Fri, Jan 1, 2027',
    );
  });

  it('disables days before min and closes on Escape without closing the dialog', async () => {
    stubApi();
    const onClose = vi.fn();
    renderWithApp(<Harness min="2026-12-09" onClose={onClose} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Start date' }));
    expect(screen.getByRole('button', { name: 'Tuesday, December 8, 2026' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('button', { name: 'Tuesday, December 8, 2026' }),
    ).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says "Select date" while empty', () => {
    stubApi();
    renderWithApp(
      <Field label="End date">
        <DatePicker value="" onChange={() => undefined} />
      </Field>,
    );
    expect(screen.getByLabelText('End date')).toHaveTextContent('Select date');
  });
});
