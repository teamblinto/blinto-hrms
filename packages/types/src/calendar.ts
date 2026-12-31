import type { IsoDate, Minutes, MonthKey, PersonRef } from './common';
import type { Half, LeaveType } from './leave';

/** "Company event", "Team event", "Work anniversary", "Training" */
export const EVENT_TYPES = ['COMPANY', 'TEAM', 'WORK_ANNIVERSARY', 'TRAINING'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Who sees an event. HR, Admin and the Owner see every one. */
export type EventAudience = 'ALL' | 'LEADS' | 'DEPARTMENT';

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
  startTime: Minutes | null; // null = all day
  endTime: Minutes | null;
  place: string | null;
  audience: EventAudience;
  departmentId: string | null; // with audience DEPARTMENT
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
  typeName: string | null;
  everyDay: boolean; // also shown on weekends and holidays; false when the type is hidden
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
  startTime: Minutes | null;
  endTime: Minutes | null;
  place: string | null;
  audience: EventAudience;
  departmentId: string | null;
}

export interface UpcomingItem {
  date: IsoDate;
  title: string;
  sub: string;
  eventId: string | null;
}
