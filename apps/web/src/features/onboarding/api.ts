import type {
  HrProgress,
  InformationFields,
  MyInformation,
  MyOnboarding,
  OnboardingOverview,
  OnboardingSetup,
  PersonInformation,
  PersonOnboarding,
  SaveHrChecklistRequest,
  SavePersonTaskRequest,
  SaveTaskTypesRequest,
  SaveTemplateRequest,
  SaveTemplateTaskRequest,
} from '@repo/types';
import { skipToken, useQuery } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys, useDomainMutation } from '@/lib/query-keys';

const root = queryKeys.onboarding;

// ---------- my own information and first day ----------

export const useMyInformation = () =>
  useQuery({
    queryKey: [...root, 'my-information'],
    queryFn: ({ signal }) => apiRequest<MyInformation>('/me/information', { signal }),
  });

export const useSaveInformation = () =>
  useDomainMutation('onboarding', (body: InformationFields) =>
    apiRequest<MyInformation>('/me/information', { method: 'PUT', body }),
  );

export const useMyOnboarding = (on = true) =>
  useQuery({
    queryKey: [...root, 'mine'],
    queryFn: on
      ? ({ signal }) => apiRequest<MyOnboarding>('/me/onboarding', { signal })
      : skipToken,
  });

export const useFinishMine = () =>
  useDomainMutation('onboarding', (id: string) =>
    apiRequest<MyOnboarding>(`/me/onboarding/tasks/${id}/done`, { method: 'POST' }),
  );

// ---------- a person's information ----------

/** Only for HR, Admin and the Owner above the person; anyone else gets a 403. */
export const usePersonInformation = (id: string | null) =>
  useQuery({
    queryKey: [...root, 'information', id],
    queryFn: id
      ? ({ signal }) => apiRequest<PersonInformation>(`/people/${id}/information`, { signal })
      : skipToken,
    retry: false,
  });

type InformationStep = 'approve' | 'ask-again' | 'remind';
export const useInformationStep = (id: string) =>
  useDomainMutation('onboarding', ({ step, note }: { step: InformationStep; note?: string }) =>
    apiRequest<PersonInformation>(`/people/${id}/information/${step}`, {
      method: 'POST',
      ...(note === undefined ? {} : { body: { note } }),
    }),
  );

// ---------- HR ----------

export const useOnboardingOverview = () =>
  useQuery({
    queryKey: [...root, 'overview'],
    queryFn: ({ signal }) => apiRequest<OnboardingOverview>('/onboarding', { signal }),
  });

export const usePersonOnboarding = (id: string | null) =>
  useQuery({
    queryKey: [...root, 'person', id],
    queryFn: id
      ? ({ signal }) => apiRequest<PersonOnboarding>(`/onboarding/people/${id}`, { signal })
      : skipToken,
    retry: false,
  });

export const useSavePersonTask = (userId: string, taskId: string | null) =>
  useDomainMutation('onboarding', (body: SavePersonTaskRequest) =>
    apiRequest<PersonOnboarding>(
      taskId ? `/onboarding/tasks/${taskId}` : `/onboarding/people/${userId}/tasks`,
      { method: taskId ? 'PUT' : 'POST', body },
    ),
  );

export const useTaskStep = () =>
  useDomainMutation(
    'onboarding',
    ({ id, step }: { id: string; step: 'done' | 'reopen' | 'follow-up' | 'remove' }) =>
      step === 'remove'
        ? apiRequest<PersonOnboarding>(`/onboarding/tasks/${id}`, { method: 'DELETE' })
        : step === 'follow-up'
          ? apiRequest<PersonOnboarding>(`/onboarding/tasks/${id}/follow-up`, { method: 'POST' })
          : apiRequest<PersonOnboarding>(`/onboarding/tasks/${id}/done`, {
              method: 'PUT',
              body: { done: step === 'done' },
            }),
  );

export const useTickHr = () =>
  useDomainMutation('onboarding', ({ id, done }: { id: string; done: boolean }) =>
    apiRequest<HrProgress>(`/onboarding/hr-items/${id}`, { method: 'PUT', body: { done } }),
  );

export const usePickChecklist = (userId: string) =>
  useDomainMutation('onboarding', (checklistId: string) =>
    apiRequest<PersonOnboarding>(`/onboarding/people/${userId}/checklist`, {
      method: 'PUT',
      body: { checklistId },
    }),
  );

// ---------- templates, types of tasks and HR's own lists ----------

export const useOnboardingSetup = (on = true) =>
  useQuery({
    queryKey: [...root, 'setup'],
    queryFn: on
      ? ({ signal }) => apiRequest<OnboardingSetup>('/onboarding/setup', { signal })
      : skipToken,
  });

export const useSaveTemplate = (id: string | null) =>
  useDomainMutation('onboarding', (body: SaveTemplateRequest) =>
    apiRequest<{ id: string }>(id ? `/onboarding/templates/${id}` : '/onboarding/templates', {
      method: id ? 'PUT' : 'POST',
      body,
    }),
  );

export const useDeleteTemplate = () =>
  useDomainMutation('onboarding', (id: string) =>
    apiRequest<OnboardingSetup>(`/onboarding/templates/${id}`, { method: 'DELETE' }),
  );

export const useSaveTemplateTask = (templateId: string, taskId: string | null) =>
  useDomainMutation('onboarding', (body: SaveTemplateTaskRequest) =>
    apiRequest<OnboardingSetup>(
      taskId ? `/onboarding/template-tasks/${taskId}` : `/onboarding/templates/${templateId}/tasks`,
      { method: taskId ? 'PUT' : 'POST', body },
    ),
  );

export const useRemoveTemplateTask = () =>
  useDomainMutation('onboarding', (id: string) =>
    apiRequest<OnboardingSetup>(`/onboarding/template-tasks/${id}`, { method: 'DELETE' }),
  );

export const useSaveTypes = () =>
  useDomainMutation('onboarding', (body: SaveTaskTypesRequest) =>
    apiRequest<OnboardingSetup>('/onboarding/task-types', { method: 'PUT', body }),
  );

export const useSaveHrList = (id: string | null) =>
  useDomainMutation('onboarding', (body: SaveHrChecklistRequest) =>
    apiRequest<OnboardingSetup>(
      id ? `/onboarding/hr-checklists/${id}` : '/onboarding/hr-checklists',
      {
        method: id ? 'PUT' : 'POST',
        body,
      },
    ),
  );

export const useDeleteHrList = () =>
  useDomainMutation('onboarding', (id: string) =>
    apiRequest<OnboardingSetup>(`/onboarding/hr-checklists/${id}`, { method: 'DELETE' }),
  );
