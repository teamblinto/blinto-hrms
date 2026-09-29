import { describe, expect, it } from 'vitest';

import { formatDaySpan, isLifecycleTab, lifecycleQuery } from './lifecycle';

describe('lifecycle tabs', () => {
  it('ask the server for exactly one status, or for everything', () => {
    expect(lifecycleQuery('all')).toBeUndefined();
    expect(lifecycleQuery('current')).toEqual(['CURRENT']);
    expect(lifecycleQuery('upcoming')).toEqual(['UPCOMING']);
    expect(lifecycleQuery('past')).toEqual(['PAST']);
  });

  it('read a tab back out of the URL, and nothing else', () => {
    expect(isLifecycleTab('past')).toBe(true);
    expect(isLifecycleTab('PAST')).toBe(false);
    expect(isLifecycleTab('archived')).toBe(false);
    expect(isLifecycleTab(null)).toBe(false);
  });
});

describe('formatDaySpan', () => {
  it('names a single day with its year', () => {
    expect(formatDaySpan('2026-09-29', null)).toBe('29 Sept 2026');
    expect(formatDaySpan('2026-09-29', '2026-09-29')).toBe('29 Sept 2026');
  });

  it('names a span once, with the year at the end', () => {
    expect(formatDaySpan('2026-10-05', '2026-10-07')).toBe('5 Oct – 7 Oct 2026');
    expect(formatDaySpan('2026-12-30', '2027-01-02')).toBe('30 Dec 2026 – 2 Jan 2027');
  });
});
