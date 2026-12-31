import type {
  ApproveCorrectionRequest,
  AttendanceDay,
  AttendanceExport,
  AttendanceMonth,
  AttendanceWarning,
  ClockRow,
  CorrectionHistoryRow,
  CorrectionRow,
  CorrectionSummary,
  CreateAttendanceExceptionRequest,
  CreateCorrectionRequest,
  DecideWarningRequest,
  IsoDate,
  IssueWarningRequest,
  LateOverview,
  LateRecord,
  MonthlyAttendance,
  OfficeTimeView,
  RejectCorrectionRequest,
  RosterResponse,
  SaveOfficeTimeRequest,
  TodayStatus,
  WhereaboutsRow,
} from '@repo/types';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';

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

export const useCorrectionHistory = (enabled = true): UseQueryResult<CorrectionHistoryRow[]> =>
  useQuery<CorrectionHistoryRow[]>({
    queryKey: key('corrections', 'history'),
    queryFn: ({ signal }) =>
      apiRequest<CorrectionHistoryRow[]>(`${A}/corrections/history`, { signal }),
    enabled,
  });

/** Late days and warnings of the team; pass `false` to skip. */
export const useLateOverview = (enabled = true): UseQueryResult<LateOverview> =>
  useQuery<LateOverview>({
    queryKey: key('late'),
    queryFn: ({ signal }) => apiRequest<LateOverview>(`${A}/late`, { signal }),
    enabled,
  });

export const useLateRecord = (userId: string): UseQueryResult<LateRecord> =>
  useQuery<LateRecord>({
    queryKey: key('late', userId),
    queryFn: ({ signal }) =>
      apiRequest<LateRecord>(`${A}/late/${encodeURIComponent(userId)}`, { signal }),
    enabled: userId !== '',
    retry: false,
  });

export const useMyWarnings = (): UseQueryResult<AttendanceWarning[]> =>
  useQuery<AttendanceWarning[]>({
    queryKey: key('warnings', 'mine'),
    queryFn: ({ signal }) => apiRequest<AttendanceWarning[]>(`${A}/warnings/mine`, { signal }),
  });

/** Month counts of everyone; '' = the current month. */
export const useMonthlyAttendance = (month: string): UseQueryResult<MonthlyAttendance> =>
  useQuery<MonthlyAttendance>({
    queryKey: key('monthly', month),
    queryFn: ({ signal }) =>
      apiRequest<MonthlyAttendance>(`${A}/monthly`, {
        signal,
        query: { month: month || undefined },
      }),
    placeholderData: keepPreviousData,
  });

export const fetchAttendanceExport = (month: string): Promise<AttendanceExport> =>
  apiRequest<AttendanceExport>(`${A}/export`, { query: { month } });

export const useIssueWarning = () =>
  useDomainMutation('attendance', (body: IssueWarningRequest) =>
    apiRequest<LateRecord>(`${A}/warnings`, { method: 'POST', body }),
  );

export const useDecideWarning = () =>
  useDomainMutation('attendance', ({ id, ...body }: DecideWarningRequest & { id: string }) =>
    apiRequest<LateRecord>(`${A}/warnings/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      body,
    }),
  );

export const useRespondWarning = () =>
  useDomainMutation('attendance', ({ id, text }: { id: string; text: string }) =>
    apiRequest<AttendanceWarning[]>(`${A}/warnings/${encodeURIComponent(id)}/response`, {
      method: 'POST',
      body: { text },
    }),
  );

export const useReadWarning = () =>
  useDomainMutation('attendance', (id: string) =>
    apiRequest<AttendanceWarning[]>(`${A}/warnings/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    }),
  );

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
