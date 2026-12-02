import type { Actor } from '@repo/domain';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeUser, renderWithApp, stubApi } from '@/lib/test-utils';

import SearchDialog from './search-dialog';
import { findItems, findMatches } from './search-items';

const actor = (role: Actor['role'], leadsDepartmentId: string | null = null): Actor => ({
  id: 'me',
  role,
  departmentId: 'd',
  leadsDepartmentId,
});
const labels = (a: Actor, correct = false) => findItems(a, correct, '2026-12-02').map((x) => x[0]);

describe('findItems per role (topbar.js:35)', () => {
  it('employee', () => {
    expect(labels(actor('EMPLOYEE'))).toEqual([
      'Dashboard',
      'My Attendance',
      'My Leave',
      'Calendar',
      'Apply for leave',
      'Notifications',
      'Profile settings',
    ]);
  });

  it('lead and correction of today', () => {
    expect(labels(actor('EMPLOYEE', 'd'), true)).toEqual([
      'Dashboard',
      'My Attendance',
      'Team attendance',
      'Team leave',
      'My Leave',
      'Calendar',
      'Apply for leave',
      'Correct my time today',
      'Notifications',
      'Profile settings',
    ]);
    expect(findItems(actor('EMPLOYEE'), true, '2026-12-02')).toContainEqual([
      'Correct my time today',
      'edit',
      '/attendance?d=correct&id=2026-12-02',
    ]);
  });

  it('HR and owner', () => {
    expect(labels(actor('HR'))).toContain('Create event');
    expect(labels(actor('HR'))).toContain('Team members');
    expect(labels(actor('OWNER'))).not.toContain('Apply for leave');
    expect(labels(actor('OWNER'))).not.toContain('My Leave');
  });

  it('matches substrings, ignoring case and spaces', () => {
    expect(
      findMatches(findItems(actor('EMPLOYEE'), false, '2026-12-02'), '  LEAVE ').map((x) => x[0]),
    ).toEqual(['My Leave', 'Apply for leave']);
  });
});

describe('SearchDialog', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('filters as you type, says "No matches" and opens the first match on Enter', async () => {
    stubApi();
    renderWithApp(<SearchDialog d="find" params={new URLSearchParams()} onClose={vi.fn()} />, {
      user: makeUser({ role: 'HR' }),
      path: '/dashboard?d=find',
    });
    const box = screen.getByRole('textbox', { name: 'Search pages and actions' });
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument();

    await userEvent.type(box, 'zzz');
    expect(screen.getByText('No matches')).toBeInTheDocument();

    await userEvent.clear(box);
    await userEvent.type(box, 'event{Enter}');
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/calendar?d=event');
    });
  });
});
