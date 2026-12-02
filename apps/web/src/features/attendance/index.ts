/**
 * Public surface of this feature (SPEC §8.2 rule 3). Stubs created by WP1 so other features
 * compile against the names; WP3 replaces them. Stub hooks never fetch (`skipToken`).
 */
import type { AttendanceMonth, ClockRow, TodayStatus, WhereaboutsRow } from '@repo/types';
import { skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';

import { queryKeys } from '@/lib/query-keys';

export const ClockCard = (): null => null;
export const DayResultChip = (): null => null;
export const AttendanceHistoryCard = (): null => null;

export const useTodayStatus = (): UseQueryResult<TodayStatus> =>
  useQuery<TodayStatus>({ queryKey: [...queryKeys.attendance, 'today'], queryFn: skipToken });
export const useAttendanceMonth = (
  userId: string,
  month: string,
): UseQueryResult<AttendanceMonth> =>
  useQuery<AttendanceMonth>({
    queryKey: [...queryKeys.attendance, 'month', userId, month],
    queryFn: skipToken,
  });
export const useWorkforce = (): UseQueryResult<WhereaboutsRow[]> =>
  useQuery<WhereaboutsRow[]>({
    queryKey: [...queryKeys.attendance, 'workforce'],
    queryFn: skipToken,
  });
export const useWorkforceClock = (): UseQueryResult<ClockRow[]> =>
  useQuery<ClockRow[]>({
    queryKey: [...queryKeys.attendance, 'workforce', 'clock'],
    queryFn: skipToken,
  });
