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
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unread: number;
  actionCount: number;
}

/** 1..500 keys */
export interface MarkReadRequest {
  keys: string[];
}

/** badge counts (app.js:31) */
export interface NavCounts {
  team: number;
  teamattendance: number;
}
