import type {
  CreateMemberRequest,
  DepartmentRow,
  MemberDetail,
  MemberListItem,
  UpdateMemberRequest,
} from '@repo/types';
import { useQuery } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys, useDomainMutation } from '@/lib/query-keys';

/** People endpoints (SPEC §4.9). */
export const useMembers = () =>
  useQuery({
    queryKey: [...queryKeys.people, 'list'],
    queryFn: ({ signal }) => apiRequest<MemberListItem[]>('/people', { signal }),
  });

export const useMember = (id: string | undefined) =>
  useQuery({
    queryKey: [...queryKeys.people, 'detail', id],
    queryFn: ({ signal }) => apiRequest<MemberDetail>(`/people/${id ?? ''}`, { signal }),
    enabled: !!id,
  });

export const useCreateMember = () =>
  useDomainMutation('people', (body: CreateMemberRequest) =>
    apiRequest<MemberDetail>('/people', { method: 'POST', body }),
  );

export const useUpdateMember = (id: string) =>
  useDomainMutation('people', (body: UpdateMemberRequest) =>
    apiRequest<MemberDetail>(`/people/${id}`, { method: 'PATCH', body }),
  );

export const useAssignLead = () =>
  useDomainMutation(
    'people',
    ({ departmentId, userId }: { departmentId: string; userId: string }) =>
      apiRequest<DepartmentRow>(`/departments/${departmentId}/lead`, {
        method: 'PUT',
        body: { userId },
      }),
  );
