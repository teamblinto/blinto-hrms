import {
  type MutationFunction,
  type QueryClient,
  type QueryKey,
  type UseMutationOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';

/**
 * Query key roots (SPEC §6.5). Every feature builds its keys under one of these, e.g.
 * `[...queryKeys.attendance, 'today']`, so a mutation can invalidate a whole domain at once.
 */
export const queryKeys = {
  session: ['session'],
  people: ['people'],
  departments: ['departments'],
  attendance: ['attendance'],
  leave: ['leave'],
  onboarding: ['onboarding'],
  calendar: ['calendar'],
  notifications: ['notifications'],
  navCounts: ['navCounts'],
} as const satisfies Record<string, QueryKey>;

export type MutationDomain =
  'attendance' | 'leave' | 'people' | 'calendar' | 'holidays' | 'onboarding';

/** What each domain's mutations make stale, besides notifications and nav counts. */
const STALE_AFTER: Record<MutationDomain, readonly QueryKey[]> = {
  attendance: [queryKeys.attendance],
  leave: [queryKeys.leave, queryKeys.calendar],
  people: [
    queryKeys.people,
    queryKeys.departments,
    queryKeys.session,
    queryKeys.onboarding,
    queryKeys.calendar,
  ],
  // The session says whether the HRMS is open for a new employee.
  onboarding: [queryKeys.onboarding, queryKeys.session],
  calendar: [queryKeys.calendar],
  // Holidays change leave day counts, balances and scores, and attendance working days.
  holidays: [queryKeys.calendar, queryKeys.leave, queryKeys.attendance],
};

/** Invalidates everything a mutation of `domain` can change. */
export async function invalidateAfter(client: QueryClient, domain: MutationDomain): Promise<void> {
  const keys = [queryKeys.notifications, queryKeys.navCounts, ...STALE_AFTER[domain]];
  await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/**
 * `useMutation` that applies the invalidation rule of SPEC §6.5 after success. Feature `api.ts`
 * files use this for every mutation instead of calling `useMutation` directly.
 */
export function useDomainMutation<TData, TVariables = void>(
  domain: MutationDomain,
  mutationFn: MutationFunction<TData, TVariables>,
  options: Omit<UseMutationOptions<TData, Error, TVariables>, 'mutationFn'> = {},
) {
  const client = useQueryClient();

  return useMutation<TData, Error, TVariables>({
    ...options,
    mutationFn,
    onSuccess: async (...args) => {
      await invalidateAfter(client, domain);
      await options.onSuccess?.(...args);
    },
  });
}
