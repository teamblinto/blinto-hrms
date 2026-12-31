import type {
  CreateDepartmentRequest,
  CreateMemberRequest,
  DepartmentRow,
  MemberDetail,
  MemberListItem,
  OffboardRequest,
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

/** The next free Employee ID, for the add form. */
export const useNextCode = (on: boolean) =>
  useQuery({
    queryKey: [...queryKeys.people, 'next-code'],
    queryFn: ({ signal }) => apiRequest<{ code: string }>('/people/next-code', { signal }),
    enabled: on,
    staleTime: 0,
    gcTime: 0,
  });

export const useOffboard = (id: string) =>
  useDomainMutation('people', (body: OffboardRequest) =>
    apiRequest<MemberDetail>(`/people/${id}/offboard`, { method: 'POST', body }),
  );

export const useUndoOffboard = (id: string) =>
  useDomainMutation('people', () =>
    apiRequest<MemberDetail>(`/people/${id}/offboard`, { method: 'DELETE' }),
  );

export const useAddDepartment = () =>
  useDomainMutation('people', (body: CreateDepartmentRequest) =>
    apiRequest<DepartmentRow>('/departments', { method: 'POST', body }),
  );

export const useSetMembers = (departmentId: string) =>
  useDomainMutation('people', (userIds: string[]) =>
    apiRequest<{ changed: number }>(`/departments/${departmentId}/members`, {
      method: 'PUT',
      body: { userIds },
    }),
  );
