export * from './common';
export * from './auth';
export * from './api-keys';
export * from './files';
export * from './onboarding';
export * from './people';
export * from './attendance';
export * from './leave';
export * from './leave-rules';
export * from './calendar';
export * from './notifications';
export * from './integration';

export type ServiceStatus = 'ok' | 'error' | 'shutting_down';

export interface HealthIndicatorResult {
  status: 'up' | 'down';
  [key: string]: unknown;
}

export interface ApiHealthResponse {
  status: ServiceStatus;
  info?: Record<string, HealthIndicatorResult | undefined>;
  error?: Record<string, HealthIndicatorResult | undefined>;
  details: Record<string, HealthIndicatorResult>;
}

export interface ApiRootResponse {
  name: string;
  status: 'running';
  timestamp: string;
  version: string;
}
