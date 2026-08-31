import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { WorkforceMember } from '@/data/types';

import { WorkforceStatusCard } from './workforce-status-card';

function member(name: string, state: WorkforceMember['state']): WorkforceMember {
  return { id: `id-${name}`, name, title: 'Engineer', state, detail: '9:02 am' };
}

/**
 * The list is capped and scrolls rather than growing with the roster.
 *
 * jsdom performs no layout, so this cannot measure that a scrollbar appeared -- it asserts
 * the container is the one carrying the cap and the overflow, which is the part a refactor
 * would drop. The height itself is a design decision and is left to the class.
 */
describe('the workforce board is bounded', () => {
  it('puts the roster in a capped, scrollable container', () => {
    render(
      <WorkforceStatusCard
        presentCount={1}
        onLeaveCount={0}
        members={[member('Anwar', 'clocked-in'), member('Bilal', 'not-started')]}
      />,
    );

    const list = screen.getByRole('list');

    expect(list.className).toMatch(/overflow-y-auto/);
    expect(list.className).toMatch(/max-h-/);
  });

  it('keeps every member in the list however many there are', () => {
    // The cap must scroll the roster, never truncate it: a board that silently stopped at
    // five would answer "who is in" wrongly for everybody after the fifth.
    const many = Array.from({ length: 30 }, (_, index) =>
      member(`Person ${String(index)}`, index === 0 ? 'clocked-in' : 'not-started'),
    );

    render(<WorkforceStatusCard presentCount={1} onLeaveCount={0} members={many} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(30);
  });

  it('draws the person who is in differently from the ones who are not', () => {
    render(
      <WorkforceStatusCard
        presentCount={1}
        onLeaveCount={0}
        members={[member('Anwar', 'clocked-in'), member('Bilal', 'not-started')]}
      />,
    );

    expect(screen.getByText('Clocked in')).toBeInTheDocument();
    expect(screen.getByText('Not in')).toBeInTheDocument();
    // Present is bold; absent recedes rather than disappearing.
    expect(screen.getByText('Anwar').className).toMatch(/font-bold/);
    expect(screen.getByText('Bilal').className).not.toMatch(/font-bold/);
  });
});
