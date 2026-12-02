import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { renderWithApp } from '@/lib/test-utils';

import { AsTable, ColumnChart } from './charts';
import { Meter } from './meter';
import { Table } from './table';

const columns = [
  { label: 'Day' },
  { label: 'Clock in', className: 'num' },
  { label: 'Action', hidden: true },
];

describe('Table (ui.js:112 + mobile.js:3-16)', () => {
  it('labels each cell for the phone cards and keeps table roles', () => {
    renderWithApp(
      <Table
        columns={columns}
        rows={[{ key: 'a', cells: ['Mon', null, { content: 'Open', className: 'wrap' }] }]}
      />,
    );
    const table = screen.getByRole('table');
    expect(table).toHaveClass('rsp');
    const [day, clockIn, action] = screen.getAllByRole('cell');
    expect(day).toHaveAttribute('data-label', 'Day');
    expect(clockIn).toHaveAttribute('data-label', 'Clock in');
    expect(clockIn).toHaveClass('num', 'none');
    expect(action).toHaveAttribute('data-label', '');
    expect(action).toHaveClass('wrap');
    expect(
      screen.getByRole('columnheader', { name: 'Action' }).querySelector('.sr'),
    ).not.toBeNull();
  });

  it('shows the empty line when there are no rows', () => {
    renderWithApp(<Table columns={columns} rows={[]} empty="No requests yet" />);
    expect(screen.getByText('No requests yet').closest('.empty')).not.toBeNull();
  });

  it('opens a row link on a click anywhere but its own controls', async () => {
    renderWithApp(
      <Table
        columns={columns}
        rows={[
          { key: 'a', href: '/team/r1', cells: ['Mon', '9:00 AM', <button key="b">Act</button>] },
        ]}
      />,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Act' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/);
    await user.click(screen.getByText('9:00 AM'));
    expect(screen.getByTestId('location')).toHaveTextContent('/team/r1');
  });

  it('stays a plain table behind "View as table"', () => {
    renderWithApp(
      <AsTable
        columns={[{ label: 'Month' }, { label: 'Days', className: 'num' }]}
        rows={[['Nov', '3']]}
      />,
    );
    expect(screen.getByText('View as table')).toBeInTheDocument();
    expect(document.querySelector('table')).not.toHaveClass('rsp');
    expect(document.querySelector('td[data-label]')).toBeNull();
  });
});

describe('charts (charts.js)', () => {
  it('draws meter parts with tooltips, skipping empty ones', () => {
    render(
      <Meter
        label="Used 3, Free 7"
        total={10}
        parts={[
          ['c-blue', 3, 'Used', '3 days'],
          ['c-pend', 0, 'Pending'],
          ['c-track', 7, 'Free'],
        ]}
      />,
    );
    const meter = screen.getByRole('img', { name: 'Used 3, Free 7' });
    const parts = meter.querySelectorAll('i');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toHaveAttribute('data-tip', '3 days');
    expect(parts[0]).toHaveAttribute('data-tipl', 'Used');
    expect(parts[0]).toHaveStyle({ width: '30%' });
  });

  it('names each column for screen readers', () => {
    render(
      <ColumnChart
        max={10}
        ticks={[0, 5, 10]}
        items={[{ l: 'Nov', tip: '4 late', parts: [['c-late', 4]], top: '4' }]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Nov: 4 late' })).toHaveAttribute('tabindex', '0');
  });
});
