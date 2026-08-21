import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { DataTable, TableHeadRow, TableRow, Td, Th } from './table';

/**
 * The responsive-table contract.
 *
 * Below `md` a table restyles itself into one card per row, and each cell shows its column
 * heading from `data-label`. That behaviour lives in CSS, which jsdom does not apply — so
 * what these tests can guard is the markup the CSS depends on. If the `table-cards` class or
 * the `data-label` attribute disappears, every table silently reverts to sideways scrolling
 * on a phone and nothing else would catch it.
 */
function renderTable(stackOnMobile?: boolean): void {
  render(
    <DataTable
      label="Leave requests"
      minWidth={860}
      {...(stackOnMobile === undefined ? {} : { stackOnMobile })}
      head={
        <TableHeadRow>
          <Th>Leave type</Th>
          <Th>Status</Th>
          <Th>Action</Th>
        </TableHeadRow>
      }
    >
      <TableRow>
        <Td label="Leave type">Annual</Td>
        <Td label="Status">Approved</Td>
        <Td>
          <button type="button">View</button>
        </Td>
      </TableRow>
    </DataTable>,
  );
}

describe('DataTable', () => {
  it('marks the table so rows collapse into cards on a phone', () => {
    renderTable();

    expect(screen.getByRole('table')).toHaveClass('table-cards');
  });

  it('can opt out, for a table narrow enough to stay a table', () => {
    renderTable(false);

    expect(screen.getByRole('table')).not.toHaveClass('table-cards');
  });

  it('keeps the accessible name on the caption rather than a visible heading', () => {
    renderTable();

    expect(screen.getByRole('table', { name: 'Leave requests' })).toBeInTheDocument();
  });
});

describe('Td', () => {
  it('carries its column heading, which is what a card row reads from', () => {
    renderTable();

    expect(screen.getByText('Annual')).toHaveAttribute('data-label', 'Leave type');
    expect(screen.getByText('Approved')).toHaveAttribute('data-label', 'Status');
  });

  it('omits the attribute for a cell with no heading worth repeating', () => {
    renderTable();

    // The action cell. Without a `data-label` the CSS drops the `::before` entirely, so the
    // buttons span the card instead of sitting in an empty label/value pair.
    expect(screen.getByRole('button', { name: 'View' }).closest('td')).not.toHaveAttribute(
      'data-label',
    );
  });
});
