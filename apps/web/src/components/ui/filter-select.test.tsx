import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { FilterSelect } from './filter-select';

/**
 * The toolbar filter.
 *
 * What is worth testing here is not the styling but the contract the styling depends on:
 * the control is a real `<select>` with a real label, it reports when it is filtering, and
 * it can be cleared in one action. A custom listbox would pass none of these without
 * reimplementing them, which is the argument for not building one.
 */
const OPTIONS = [
  { label: 'Engineering', value: 'dept-1' },
  { label: 'Design', value: 'dept-2' },
];

describe('FilterSelect', () => {
  it('is a labelled form control, not a decorated div', () => {
    render(<FilterSelect label="Department" value="" onChange={vi.fn()} options={OPTIONS} />);

    // Found by its label, which is what a screen reader and a test both rely on.
    expect(screen.getByLabelText('Department')).toBeInTheDocument();
  });

  it('offers the unfiltered choice alongside the real ones', () => {
    render(
      <FilterSelect
        label="Department"
        allLabel="All departments"
        value=""
        onChange={vi.fn()}
        options={OPTIONS}
      />,
    );

    expect(screen.getByRole('option', { name: 'All departments' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Engineering' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Design' })).toBeInTheDocument();
  });

  it('reports the chosen value', async () => {
    const onChange = vi.fn();
    render(<FilterSelect label="Department" value="" onChange={onChange} options={OPTIONS} />);

    await userEvent.selectOptions(screen.getByLabelText('Department'), 'dept-2');

    expect(onChange).toHaveBeenCalledWith('dept-2');
  });

  it('offers no way to clear when nothing is filtered', () => {
    // The button would be a control that does nothing, which is worse than its absence.
    render(<FilterSelect label="Department" value="" onChange={vi.fn()} options={OPTIONS} />);

    expect(screen.queryByRole('button', { name: /clear/i })).toBeNull();
  });

  it('offers a clear button once it is filtering, and clearing empties the value', async () => {
    const onChange = vi.fn();
    render(
      <FilterSelect label="Department" value="dept-1" onChange={onChange} options={OPTIONS} />,
    );

    const clear = screen.getByRole('button', { name: /clear the department filter/i });

    await userEvent.click(clear);

    // The empty string is what "unfiltered" means to the caller.
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('shows the current value as selected rather than resetting to All', () => {
    render(<FilterSelect label="Department" value="dept-2" onChange={vi.fn()} options={OPTIONS} />);

    expect(screen.getByLabelText('Department')).toHaveValue('dept-2');
  });
});
