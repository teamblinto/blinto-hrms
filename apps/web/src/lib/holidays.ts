import type { Holiday, IsoDate } from '@repo/types';
import { useQuery } from '@tanstack/react-query';

import { apiRequest } from './api-client';
import { queryKeys } from './query-keys';

const NONE: ReadonlyMap<IsoDate, string> = new Map();

/**
 * Public holidays between two dates (`GET /calendar/holidays`), as a date → name map. The map
 * satisfies `@repo/domain`'s `HolidayLookup`, so it can go straight into `isOff` and friends.
 * Empty while loading or if the request fails: holidays only label and grey out days.
 */
export function useHolidays(from: IsoDate, to: IsoDate): ReadonlyMap<IsoDate, string> {
  const { data } = useQuery({
    queryKey: [...queryKeys.calendar, 'holidays', from, to],
    queryFn: async ({ signal }) =>
      new Map(
        (await apiRequest<Holiday[]>('/calendar/holidays', { query: { from, to }, signal })).map(
          (h) => [h.date, h.name] as const,
        ),
      ),
    staleTime: 60 * 60_000,
    retry: false,
  });

  return data ?? NONE;
}
