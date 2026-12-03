import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { invalidateAfter } from './query-keys';

const invalidated = async (domain: Parameters<typeof invalidateAfter>[1]) => {
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  await invalidateAfter(client, domain);

  return spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0]).sort();
};

describe('what a mutation makes stale (SPEC §6.5)', () => {
  it('always refreshes notifications and nav counts, plus the domain', async () => {
    expect(await invalidated('attendance')).toEqual(['attendance', 'navCounts', 'notifications']);
    expect(await invalidated('leave')).toEqual(['calendar', 'leave', 'navCounts', 'notifications']);
    expect(await invalidated('people')).toEqual([
      'departments',
      'navCounts',
      'notifications',
      'people',
      'session',
    ]);
    expect(await invalidated('calendar')).toEqual(['calendar', 'navCounts', 'notifications']);
  });
});
