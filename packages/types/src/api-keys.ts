export const API_KEY_PREFIX = 'hrms_ak_';

/** The stored V1 strings; V2 routes use 'attendance:read:any' and 'leave:read:any'. */
export const API_KEY_SCOPES = [
  'attendance:read:any',
  'attendance:late-report',
  'attendance:board',
  'leave:read:any',
  'user:list',
  'user:read:any',
  'audit:read',
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];
