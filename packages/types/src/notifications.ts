import type { IsoDate, Minutes } from './common';

export interface NotificationItem {
  key: string;
  kind: 'action' | 'info';
  icon: string;
  title: string;
  text: string;
  when: string;
  href: string;
  cta: string | null;
  read: boolean;
  /** An announcement the caller may delete. */
  canDelete?: boolean;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unread: number;
  actionCount: number;
}

/** 1..500 keys */
export interface MarkReadRequest {
  keys: string[];
  /** false = "Mark as unread"; read when omitted. */
  read?: boolean;
}

export const ANNOUNCEMENT_CATEGORIES = ['GENERAL', 'POLICY', 'IT', 'EVENT'] as const;
export type AnnouncementCategory = (typeof ANNOUNCEMENT_CATEGORIES)[number];

export interface CreateAnnouncementRequest {
  title: string;
  text: string;
  category: AnnouncementCategory;
  departmentId: string | null; // null = all employees
  /** "Schedule for later"; null = now. */
  publishOn: IsoDate | null;
  publishAt: Minutes | null;
}

/** badge counts (app.js) */
export interface NavCounts {
  onboarding: number; // HR: information to check and open HR checklists
  team: number;
  teamattendance: number;
}
