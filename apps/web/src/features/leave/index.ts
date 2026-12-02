/**
 * Public surface of this feature (SPEC §8.2 rule 3). Stubs created by WP1 so other features
 * compile against the names; WP4 replaces them. Stub hooks never fetch (`skipToken`).
 */
import type { LeaveOverview, LeaveQueueResponse } from '@repo/types';
import { skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';

import { queryKeys } from '@/lib/query-keys';

export const BalanceRows = (): null => null;
export const TeamLeaveTable = (): null => null;

export const useLeaveOverview = (userId: string): UseQueryResult<LeaveOverview> =>
  useQuery<LeaveOverview>({
    queryKey: [...queryKeys.leave, 'overview', userId],
    queryFn: skipToken,
  });
export const useLeaveQueue = (): UseQueryResult<LeaveQueueResponse> =>
  useQuery<LeaveQueueResponse>({ queryKey: [...queryKeys.leave, 'queue'], queryFn: skipToken });
