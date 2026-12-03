import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithApp } from '@/lib/test-utils';

import { Dialog } from './dialog';
import { Field } from './field';
import { Select } from './select';

const TYPES = ['Annual', 'Casual', 'Sick', 'Bereavement'];

function Harness({ onClose = () => undefined }: { onClose?: () => void }) {
  const [v, setV] = useState('');

  return (
    <Dialog title="Apply" onClose={onClose}>
      <Field label="Leave type">
        <Select options={TYPES} value={v} onChange={setV} placeholder="Select type" />
      </Field>
    </Dialog>
  );
}

const button = () => screen.getByRole('button', { name: /^Leave type:/ });

describe('Select (select.js)', () => {
  it('opens with Down, moves with arrows, picks with Enter and names the value', async () => {
    renderWithApp(<Harness />);
    const user = userEvent.setup();
    button().focus();
    await user.keyboard('{ArrowDown}');
    expect(button()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('option', { name: 'Annual' })).toHaveFocus();
    expect(screen.queryByRole('option', { name: 'Select type' })).not.toBeInTheDocument();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(button()).toHaveAccessibleName('Leave type: Casual');
    expect(button()).toHaveFocus();
    expect(screen.getByRole('listbox', { hidden: true })).not.toBeVisible();
  });

  it('jumps by typing and goes to the ends with Home and End', async () => {
    renderWithApp(<Harness />);
    const user = userEvent.setup();
    await user.click(button());
    await user.keyboard('si');
    expect(screen.getByRole('option', { name: 'Sick' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('option', { name: 'Bereavement' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('option', { name: 'Annual' })).toHaveFocus();
  });

  it('closes on Escape and leaves the dialog open', async () => {
    const onClose = vi.fn();
    renderWithApp(<Harness onClose={onClose} />);
    const user = userEvent.setup();
    await user.click(button());
    await user.keyboard('{Escape}');
    expect(button()).toHaveAttribute('aria-expanded', 'false');
    expect(button()).toHaveFocus();
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('lets a filter pick its empty option', async () => {
    const onChange = vi.fn();
    renderWithApp(
      <Select
        filter
        label="Department"
        options={['Design']}
        value="Design"
        placeholder="All departments"
        onChange={onChange}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Department: Design' }));
    await user.click(screen.getByRole('option', { name: 'All departments' }));
    expect(onChange).toHaveBeenCalledWith('');
  });
});
