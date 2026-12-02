/**
 * Public surface of this feature (SPEC §8.2 rule 3). Stubs created by WP1 so other features
 * compile against the names; WP2 replaces them. Stub hooks never fetch (`skipToken`).
 */
import type { DepartmentRow, PersonRef } from '@repo/types';
import { skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';

import { queryKeys } from '@/lib/query-keys';

export const useDepartments = (): UseQueryResult<DepartmentRow[]> =>
  useQuery<DepartmentRow[]>({ queryKey: queryKeys.departments, queryFn: skipToken });
export const useReports = (): UseQueryResult<PersonRef[]> =>
  useQuery<PersonRef[]>({ queryKey: [...queryKeys.people, 'reports'], queryFn: skipToken });
