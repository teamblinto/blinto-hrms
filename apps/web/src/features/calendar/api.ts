import type {
  CalendarEvent,
  CalendarMonth,
  MonthKey,
  SaveEventRequest,
  UpcomingItem,
} from '@repo/types';
import { skipToken, useQuery } from '@tanstack/react-query';

import { apiRequest } from '@/lib/api-client';
import { queryKeys, useDomainMutation } from '@/lib/query-keys';

export const useCalendarMonth = (month: MonthKey) =>
  useQuery({
    queryKey: [...queryKeys.calendar, 'month', month],
    queryFn: ({ signal }) =>
      apiRequest<CalendarMonth>('/calendar/month', { query: { month }, signal }),
  });

export const useUpcoming = () =>
  useQuery({
    queryKey: [...queryKeys.calendar, 'upcoming'],
    queryFn: ({ signal }) => apiRequest<UpcomingItem[]>('/calendar/upcoming', { signal }),
  });

export const useEvent = (id: string | null) =>
  useQuery({
    queryKey: [...queryKeys.calendar, 'event', id],
    queryFn: id
      ? ({ signal }) => apiRequest<CalendarEvent>(`/calendar/events/${id}`, { signal })
      : skipToken,
    retry: false,
  });

export const useSaveEvent = (id: string | null) =>
  useDomainMutation('calendar', (body: SaveEventRequest) =>
    apiRequest<CalendarEvent>(id ? `/calendar/events/${id}` : '/calendar/events', {
      method: id ? 'PATCH' : 'POST',
      body,
    }),
  );
