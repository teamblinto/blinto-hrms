import type { IsoDate, MonthKey, PersonRef } from './common';
import type { Half, LeaveType } from './leave';

/** "Company event", "Team event", "Work anniversary", "Training" */
export const EVENT_TYPES = ['COMPANY', 'TEAM', 'WORK_ANNIVERSARY', 'TRAINING'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface CalendarEvent {
  id: string;
  title: string;
  type: EventType;
  startDate: IsoDate;
  endDate: IsoDate;
  timeText: string;
  placeText: string;
  audienceText: string;
  description: string | null;
  canEdit: boolean;
}

export interface Holiday {
  date: IsoDate;
  name: string;
}

/** `POST /calendar/holidays`: one holiday or a pasted list (screens.js:149-150). */
export interface SaveHolidaysRequest {
  holidays: Holiday[];
}

/** Dates that already had a holiday are skipped and counted in `existing`. */
export interface SaveHolidaysResponse {
  added: number;
  existing: number;
}

/** type null → "On leave" */
export interface CalendarLeaveEntry {
  id: string;
  person: PersonRef;
  type: LeaveType | null;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
}

export interface CalendarMonth {
  month: MonthKey;
  holidays: Holiday[];
  events: CalendarEvent[];
  leave: CalendarLeaveEntry[];
}

export interface SaveEventRequest {
  title: string;
  type: EventType;
  startDate: IsoDate;
  endDate: IsoDate;
  description: string | null;
}

export interface UpcomingItem {
  date: IsoDate;
  title: string;
  sub: string;
  eventId: string | null;
}
