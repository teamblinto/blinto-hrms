import type {
  AdjustBalanceRequest,
  DecideLeaveRequest,
  ExcuseLeaveRequest,
  LeaveBalancesResponse,
  LeaveDraft,
  LeaveDraftInput,
  LeaveOverview,
  LeavePreview,
  LeavePreviewRequest,
  LeaveQueueResponse,
  LeaveRequestDetail,
  LeaveRequestItem,
  LeaveRulesView,
  OkResponse,
  PersonBalance,
  RejectLeaveRequest,
  SaveLeaveCategoryRequest,
  SaveLeaveRulesRequest,
  SubmitLeaveRequest,
  SubmitLeaveResponse,
  TeamCalendarEntry,
} from '@repo/types';
import { keepPreviousData, skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys, useDomainMutation } from '@/lib/query-keys';

/** Query keys of this feature, all under `queryKeys.leave` (SPEC §6.5). */
export const leaveKeys = {
  overview: (userId: string) => [...queryKeys.leave, 'overview', userId] as const,
  queue: [...queryKeys.leave, 'queue'] as const,
  history: (userId: string) => [...queryKeys.leave, 'history', userId] as const,
  request: (id: string) => [...queryKeys.leave, 'request', id] as const,
  draft: [...queryKeys.leave, 'draft'] as const,
  rules: [...queryKeys.leave, 'rules'] as const,
  balances: [...queryKeys.leave, 'balances'] as const,
  balance: (userId: string) => [...queryKeys.leave, 'balances', userId] as const,
  calendar: (month: string, focus: string) =>
    [...queryKeys.leave, 'calendar', month, focus] as const,
  preview: (form: LeavePreviewRequest) => [...queryKeys.leave, 'preview', form] as const,
};

/** `GET /leave/overview/:userId` (`me` for yourself). */
export const useLeaveOverview = (userId: string): UseQueryResult<LeaveOverview> =>
  useQuery({
    queryKey: leaveKeys.overview(userId),
    queryFn: ({ signal }) =>
      apiRequest<LeaveOverview>(`/leave/overview/${encodeURIComponent(userId)}`, { signal }),
  });

/** `GET /leave/queue`; pass `false` to skip (people who cannot see the queue). */
export const useLeaveQueue = (enabled = true): UseQueryResult<LeaveQueueResponse> =>
  useQuery({
    queryKey: leaveKeys.queue,
    queryFn: enabled
      ? ({ signal }) => apiRequest<LeaveQueueResponse>('/leave/queue', { signal })
      : skipToken,
  });

export const useLeaveHistory = (userId: string): UseQueryResult<LeaveRequestItem[]> =>
  useQuery({
    queryKey: leaveKeys.history(userId),
    queryFn: ({ signal }) =>
      apiRequest<LeaveRequestItem[]>('/leave/requests', { query: { userId }, signal }),
  });

export const useLeaveRequest = (id: string): UseQueryResult<LeaveRequestDetail> =>
  useQuery({
    queryKey: leaveKeys.request(id),
    queryFn: ({ signal }) =>
      apiRequest<LeaveRequestDetail>(`/leave/requests/${encodeURIComponent(id)}`, { signal }),
    retry: false,
  });

export const useLeaveDraft = (enabled = true): UseQueryResult<LeaveDraft | null> =>
  useQuery({
    queryKey: leaveKeys.draft,
    queryFn: enabled
      ? async ({ signal }) =>
          (await apiRequest<LeaveDraft | null>('/leave/draft', { signal })) ?? null
      : skipToken,
  });

export const useLeaveRules = (): UseQueryResult<LeaveRulesView> =>
  useQuery({
    queryKey: leaveKeys.rules,
    queryFn: ({ signal }) => apiRequest<LeaveRulesView>('/leave/rules', { signal }),
  });

export const useTeamCalendar = (
  month: string,
  focus = '',
  enabled = true,
): UseQueryResult<TeamCalendarEntry[]> =>
  useQuery({
    queryKey: leaveKeys.calendar(month, focus),
    queryFn: enabled
      ? ({ signal }) =>
          apiRequest<TeamCalendarEntry[]>('/leave/team-calendar', {
            query: { month, focus: focus || undefined },
            signal,
          })
      : skipToken,
    placeholderData: keepPreviousData,
  });

/** `POST /leave/preview` for the form as typed; no writes. */
export const useLeavePreview = (
  form: LeavePreviewRequest,
  enabled: boolean,
): UseQueryResult<LeavePreview> =>
  useQuery({
    queryKey: leaveKeys.preview(form),
    queryFn: enabled
      ? ({ signal }) =>
          apiRequest<LeavePreview>('/leave/preview', { method: 'POST', body: form, signal })
      : skipToken,
    placeholderData: keepPreviousData,
  });

/** Only the contract's fields: the form snapshot also carries file names, which the API refuses. */
const draftBody = (d: LeaveDraftInput): LeaveDraftInput => ({
  type: d.type,
  half: d.half,
  from: d.from,
  to: d.to,
  urgency: d.urgency,
  reason: d.reason,
  handover: d.handover,
  attachmentFileId: d.attachmentFileId,
});

export const useSaveDraft = () =>
  useDomainMutation('leave', (body: LeaveDraftInput) =>
    apiRequest<LeaveDraft>('/leave/draft', { method: 'PUT', body: draftBody(body) }),
  );

export const useDiscardDraft = () =>
  useDomainMutation('leave', () => apiRequest<OkResponse>('/leave/draft', { method: 'DELETE' }));

export const useSubmitLeave = () =>
  useDomainMutation('leave', (body: SubmitLeaveRequest) =>
    apiRequest<SubmitLeaveResponse>('/leave/requests', {
      method: 'POST',
      body: { ...draftBody(body), type: body.type, from: body.from, to: body.to },
    }),
  );

type Action = 'withdraw' | 'review' | 'keep' | 'reopen';

/** The bodiless request actions (withdraw, ask for review, keep rejected, reopen). */
export const useRequestAction = (action: Action) =>
  useDomainMutation('leave', (id: string) =>
    apiRequest<LeaveRequestItem>(`/leave/requests/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
    }),
  );

export const useApprove = () =>
  useDomainMutation('leave', ({ id, ...body }: DecideLeaveRequest & { id: string }) =>
    apiRequest<LeaveRequestItem>(`/leave/requests/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body,
    }),
  );

export const useReject = () =>
  useDomainMutation('leave', ({ id, ...body }: RejectLeaveRequest & { id: string }) =>
    apiRequest<LeaveRequestItem>(`/leave/requests/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body,
    }),
  );

export const useExcuse = () =>
  useDomainMutation('leave', ({ id, ...body }: ExcuseLeaveRequest & { id: string }) =>
    apiRequest<LeaveRequestItem>(`/leave/requests/${encodeURIComponent(id)}/excuse`, {
      method: 'POST',
      body,
    }),
  );

export const useSaveRules = () =>
  useDomainMutation('leave', (body: SaveLeaveRulesRequest) =>
    apiRequest<LeaveRulesView>('/leave/rules', { method: 'PUT', body }),
  );

/** `GET /leave/balances`: everyone's balances, for HR, Admin and the Owner. */
export const useLeaveBalances = (): UseQueryResult<LeaveBalancesResponse> =>
  useQuery({
    queryKey: leaveKeys.balances,
    queryFn: ({ signal }) => apiRequest<LeaveBalancesResponse>('/leave/balances', { signal }),
  });

export const usePersonBalance = (userId: string): UseQueryResult<PersonBalance> =>
  useQuery({
    queryKey: leaveKeys.balance(userId),
    queryFn: ({ signal }) =>
      apiRequest<PersonBalance>(`/leave/balances/${encodeURIComponent(userId)}`, { signal }),
    retry: false,
  });

export const useAdjustBalance = () =>
  useDomainMutation('leave', ({ userId, ...body }: AdjustBalanceRequest & { userId: string }) =>
    apiRequest<PersonBalance>(`/leave/balances/${encodeURIComponent(userId)}/adjustments`, {
      method: 'POST',
      body,
    }),
  );

export const useRemoveAdjustment = () =>
  useDomainMutation('leave', (id: string) =>
    apiRequest<OkResponse>(`/leave/adjustments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  );

export const useSetPersonCategories = () =>
  useDomainMutation('leave', ({ userId, types }: { userId: string; types: string[] }) =>
    apiRequest<{ changed: number }>(`/leave/balances/${encodeURIComponent(userId)}/categories`, {
      method: 'PUT',
      body: { types },
    }),
  );

/** Adds a category (`code` null) or saves an existing one. */
export const useSaveCategory = () =>
  useDomainMutation(
    'leave',
    ({ code, ...body }: SaveLeaveCategoryRequest & { code: string | null }) =>
      apiRequest<LeaveRulesView>(
        code ? `/leave/categories/${encodeURIComponent(code)}` : '/leave/categories',
        { method: code ? 'PUT' : 'POST', body },
      ),
  );

export const useSetCategoryActive = () =>
  useDomainMutation('leave', ({ code, active }: { code: string; active: boolean }) =>
    apiRequest<LeaveRulesView>(`/leave/categories/${encodeURIComponent(code)}/active`, {
      method: 'PUT',
      body: { active },
    }),
  );

export const useSetCategoryPeople = () =>
  useDomainMutation('leave', ({ code, userIds }: { code: string; userIds: string[] }) =>
    apiRequest<{ changed: number }>(`/leave/categories/${encodeURIComponent(code)}/people`, {
      method: 'PUT',
      body: { userIds },
    }),
  );

export const useRemoveScheduled = () =>
  useDomainMutation('leave', (id: string) =>
    apiRequest<OkResponse>(`/leave/scheduled/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  );
