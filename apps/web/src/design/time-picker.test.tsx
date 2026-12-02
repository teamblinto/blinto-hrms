import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithApp } from '@/lib/test-utils';

import { Dialog } from './dialog';
import { Field } from './field';
import { isTime, normalizeTime } from './messages';
import { TimePicker } from './time-picker';

function Harness({
  start = '',
  onClose = () => undefined,
}: {
  start?: string;
  onClose?: () => void;
}) {
  const [v, setV] = useState(start);

  return (
    <Dialog title="Correct" onClose={onClose}>
      <Field label="Correct clock in">
        <TimePicker value={v} onChange={setV} def="8:30 AM" />
      </Field>
      <button type="button">After</button>
    </Dialog>
  );
}

const input = () => screen.getByLabelText('Correct clock in');

describe('TimePicker (timepicker.js)', () => {
  it('accepts typed times and tidies them when leaving the box', async () => {
    renderWithApp(<Harness />);
    const user = userEvent.setup();
    await user.type(input(), '840pm');
    await user.click(screen.getByRole('button', { name: 'After' }));
    expect(input()).toHaveValue('8:40 PM');
    expect(isTime('20:40')).toBe(true);
    expect(isTime('25:00')).toBe(false);
    expect(normalizeTime('8 am')).toBe('8:00 AM');
  });

  it('opens with Down on the selected hour, and arrows pick', async () => {
    renderWithApp(<Harness start="8:40 AM" />);
    const user = userEvent.setup();
    input().focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: '8' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(input()).toHaveValue('9:40 AM');
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('option', { name: '40' })).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowDown}');
    expect(input()).toHaveValue('9:40 PM');
    await user.keyboard('{Enter}');
    expect(input()).toHaveFocus();
    expect(input()).toHaveAttribute('aria-expanded', 'false');
  });

  it('fills the default on Done when empty, and Escape keeps the dialog', async () => {
    const onClose = vi.fn();
    renderWithApp(<Harness onClose={onClose} />);
    const user = userEvent.setup();
    await user.click(input());
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(input()).toHaveValue('8:30 AM');
    await user.click(input());
    await user.keyboard('{Escape}');
    expect(input()).toHaveAttribute('aria-expanded', 'false');
    expect(onClose).not.toHaveBeenCalled();
  });
});
