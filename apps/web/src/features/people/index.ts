/** Public surface of the people feature (SPEC §8.2 rule 3). */
import type { DepartmentRow, PersonRef } from '@repo/types';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

/** Active departments with leads (`GET /departments`). */
export const useDepartments = (): UseQueryResult<DepartmentRow[]> =>
  useQuery<DepartmentRow[]>({
    queryKey: queryKeys.departments,
    queryFn: ({ signal }) => apiRequest<DepartmentRow[]>('/departments', { signal }),
  });

/** `reportPeople` (attendance.js:94): the people the caller may pick (`GET /people/reports`). */
export const useReports = (): UseQueryResult<PersonRef[]> =>
  useQuery<PersonRef[]>({
    queryKey: [...queryKeys.people, 'reports'],
    queryFn: ({ signal }) => apiRequest<PersonRef[]>('/people/reports', { signal }),
  });

export { TYPE_LABEL, trialNote } from './people-text';
