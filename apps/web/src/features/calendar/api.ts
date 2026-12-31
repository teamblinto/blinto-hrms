import type {
  CalendarEvent,
  CalendarMonth,
  Holiday,
  IsoDate,
  MonthKey,
  OkResponse,
  SaveEventRequest,
  SaveHolidaysResponse,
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

export const useDeleteEvent = () =>
  useDomainMutation('calendar', (id: string) =>
    apiRequest<OkResponse>(`/calendar/events/${id}`, { method: 'DELETE' }),
  );

export const useAddHolidays = () =>
  useDomainMutation('holidays', (holidays: Holiday[]) =>
    apiRequest<SaveHolidaysResponse>('/calendar/holidays', { method: 'POST', body: { holidays } }),
  );

export const useUpdateHoliday = () =>
  useDomainMutation('holidays', ({ date, next }: { date: IsoDate; next: Holiday }) =>
    apiRequest<Holiday>(`/calendar/holidays/${date}`, { method: 'PATCH', body: next }),
  );

export const useRemoveHoliday = () =>
  useDomainMutation('holidays', (date: IsoDate) =>
    apiRequest<void>(`/calendar/holidays/${date}`, { method: 'DELETE' }),
  );
