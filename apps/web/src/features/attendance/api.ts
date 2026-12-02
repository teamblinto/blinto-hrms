import type {
  ApproveCorrectionRequest,
  AttendanceDay,
  AttendanceMonth,
  ClockRow,
  CorrectionRow,
  CorrectionSummary,
  CreateAttendanceExceptionRequest,
  CreateCorrectionRequest,
  IsoDate,
  LateFollowUp,
  OfficeTimeView,
  RejectCorrectionRequest,
  RosterResponse,
  SaveOfficeTimeRequest,
  TodayStatus,
  WhereaboutsRow,
} from '@repo/types';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys, useDomainMutation } from '@/lib/query-keys';

const A = '/attendance';
const key = (...parts: unknown[]) => [...queryKeys.attendance, ...parts];

/** The caller's day today (`GET /attendance/today`). */
export const useTodayStatus = (): UseQueryResult<TodayStatus> =>
  useQuery<TodayStatus>({
    queryKey: key('today'),
    queryFn: ({ signal }) => apiRequest<TodayStatus>(`${A}/today`, { signal }),
  });

/** One person's month; `userId` may be `me`; month '' = the current month (server clamps). */
export const useAttendanceMonth = (
  userId: string,
  month = '',
  enabled = true,
): UseQueryResult<AttendanceMonth> =>
  useQuery<AttendanceMonth>({
    queryKey: key('month', userId, month),
    queryFn: ({ signal }) =>
      apiRequest<AttendanceMonth>(`${A}/users/${encodeURIComponent(userId)}/month`, {
        signal,
        query: { month: month || undefined },
      }),
    enabled: enabled && userId !== '',
  });

export const useWorkforce = (): UseQueryResult<WhereaboutsRow[]> =>
  useQuery<WhereaboutsRow[]>({
    queryKey: key('workforce'),
    queryFn: ({ signal }) => apiRequest<WhereaboutsRow[]>(`${A}/workforce`, { signal }),
  });

export const useWorkforceClock = (): UseQueryResult<ClockRow[]> =>
  useQuery<ClockRow[]>({
    queryKey: key('workforce', 'clock'),
    queryFn: ({ signal }) => apiRequest<ClockRow[]>(`${A}/workforce/clock`, { signal }),
  });

export const useRoster = (date: IsoDate, departmentId: string): UseQueryResult<RosterResponse> =>
  useQuery<RosterResponse>({
    queryKey: key('roster', date, departmentId),
    queryFn: ({ signal }) =>
      apiRequest<RosterResponse>(`${A}/roster`, {
        signal,
        query: { date, departmentId: departmentId || undefined },
      }),
  });

export const useCorrections = (enabled = true): UseQueryResult<CorrectionRow[]> =>
  useQuery<CorrectionRow[]>({
    queryKey: key('corrections'),
    queryFn: ({ signal }) => apiRequest<CorrectionRow[]>(`${A}/corrections`, { signal }),
    enabled,
  });

export const useLateFollowUps = (): UseQueryResult<LateFollowUp[]> =>
  useQuery<LateFollowUp[]>({
    queryKey: key('late-follow-ups'),
    queryFn: ({ signal }) => apiRequest<LateFollowUp[]>(`${A}/late-follow-ups`, { signal }),
  });

export const useOfficeTime = (): UseQueryResult<OfficeTimeView> =>
  useQuery<OfficeTimeView>({
    queryKey: key('office-time'),
    queryFn: ({ signal }) => apiRequest<OfficeTimeView>(`${A}/office-time`, { signal }),
  });

export const useClockIn = () =>
  useDomainMutation('attendance', () =>
    apiRequest<TodayStatus>(`${A}/clock-in`, { method: 'POST' }),
  );

export const useClockOut = () =>
  useDomainMutation('attendance', () =>
    apiRequest<TodayStatus>(`${A}/clock-out`, { method: 'POST' }),
  );

export const useCreateCorrection = () =>
  useDomainMutation('attendance', (body: CreateCorrectionRequest) =>
    apiRequest<CorrectionSummary>(`${A}/corrections`, { method: 'POST', body }),
  );

export const useReviewCorrection = () =>
  useDomainMutation(
    'attendance',
    (v: { id: string; yes: boolean; body: ApproveCorrectionRequest | RejectCorrectionRequest }) =>
      apiRequest<CorrectionRow>(
        `${A}/corrections/${encodeURIComponent(v.id)}/${v.yes ? 'approve' : 'reject'}`,
        { method: 'POST', body: v.body },
      ),
  );

export const useMarkException = () =>
  useDomainMutation('attendance', (body: CreateAttendanceExceptionRequest) =>
    apiRequest<AttendanceDay>(`${A}/exceptions`, { method: 'POST', body }),
  );

export const useSaveOfficeTime = () =>
  useDomainMutation('attendance', (body: SaveOfficeTimeRequest) =>
    apiRequest<OfficeTimeView>(`${A}/office-time`, { method: 'PUT', body }),
  );

export const useRemoveOfficeTimeChange = () =>
  useDomainMutation('attendance', () =>
    apiRequest<OfficeTimeView>(`${A}/office-time/upcoming`, { method: 'DELETE' }),
  );
