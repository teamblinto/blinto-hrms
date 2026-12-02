import type { ApiErrorResponse, FilePurpose, FileRef } from '@repo/types';
import { joinUrl } from '@repo/utils';

import { env } from './env';

/**
 * A failed request, carrying the API's uniform error body.
 *
 * Screens can branch on `code` -- `LEAVE_DATES_OVERLAP`, `NOT_CLOCKED_IN` -- rather than
 * matching on prose, and `details` maps directly onto per-field form errors.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, string[]> | undefined;

  constructor(status: number, body: Partial<ApiErrorResponse> | null) {
    super(body?.message ?? 'The request failed.');
    this.name = 'ApiError';
    this.status = status;
    this.code = body?.code ?? 'UNKNOWN';
    this.details = body?.details;
  }

  /** First message for a field, for rendering beside the input that caused it. */
  fieldError(field: string): string | undefined {
    return this.details?.[field]?.[0];
  }
}

/** Toast text for a failed action: the API's message, else a generic retry line. */
export const errorText = (cause: unknown): string =>
  cause instanceof ApiError ? cause.message : 'Something went wrong. Try again.';

export type QueryParams = Record<string, string | number | boolean | undefined>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: QueryParams;
  signal?: AbortSignal;
}

const API_PREFIX = '/api/v1';

/**
 * Where the API lives, prefix included. Exported for `fileUrl`, so image and download links
 * resolve the same origin every request does.
 */
export const API_BASE_URL = joinUrl(env.VITE_API_URL || globalThis.location.origin, API_PREFIX);

/**
 * Whether a refresh is already running.
 *
 * Several queries usually fail together when the access token expires, and each would
 * otherwise start its own rotation. Because the API treats a replayed refresh token as
 * theft and revokes the whole session family, a concurrent second rotation would sign the
 * user out. Sharing one in-flight promise is what makes expiry invisible instead of fatal.
 */
let refreshInFlight: Promise<boolean> | null = null;

/** Notified when the session ends, so the provider can clear its cached user. */
type SessionExpiredListener = () => void;
let onSessionExpired: SessionExpiredListener | null = null;

export function setSessionExpiredHandler(listener: SessionExpiredListener | null): void {
  onSessionExpired = listener;
}

/**
 * Calls the API.
 *
 * Tokens live in `httpOnly` cookies, so `credentials: 'include'` is the whole of the
 * authentication story here -- nothing reads or attaches a token, and script cannot see
 * one. A 401 triggers one rotation attempt and one replay of the original request; if
 * that also fails the session is genuinely over.
 */
export async function apiRequest<TResponse>(
  path: string,
  options: RequestOptions = {},
): Promise<TResponse> {
  return toResult<TResponse>(await sendWithRefresh(path, options));
}

/** Uploads one file (`POST /files`, multipart) and returns its reference (SPEC §4.9 Files). */
export function uploadFile(
  purpose: Exclude<FilePurpose, 'AVATAR'>,
  file: File,
  extra: Record<string, string> = {},
): Promise<FileRef> {
  const body = new FormData();
  body.append('purpose', purpose);
  for (const [key, value] of Object.entries(extra)) body.append(key, value);
  body.append('file', file);

  return apiRequest<FileRef>('/files', { method: 'POST', body });
}

/** Where a stored file is served (`GET /files/:id`): avatars, attachments, evidence. */
export function fileUrl(id: string): string {
  return `${API_BASE_URL}/files/${encodeURIComponent(id)}`;
}

/**
 * Routes that must never be retried after a 401, and the only ones.
 *
 * `/auth/refresh` because retrying it is the recursion this guard exists to prevent: a 401
 * there means the session is genuinely over. `/auth/login` because a 401 there is a wrong
 * password, and attempting a refresh before reporting it would only add a round trip to the
 * one response a user is waiting on.
 *
 * Everything else under `/auth` is retried, and `/auth/me` most of all -- see below.
 */
const NO_RETRY_PATHS = ['/auth/refresh', '/auth/login'];

/**
 * The refresh-once-and-retry dance.
 *
 * The exclusion list used to be the whole `/auth/` namespace, which quietly signed people
 * out. `/auth/me` is the first request the application makes on a cold start, and after the
 * fifteen minutes an access token lives it answers 401 -- so a hard refresh found no session,
 * declined to refresh because the path began with `/auth/`, and returned the user to the
 * sign-in screen while their refresh token was still good for another week.
 *
 * It only ever happened on a cold start. With the tab open, the dashboard and notification
 * queries hit ordinary paths, retried properly, and renewed the cookie before anybody noticed.
 */
async function sendWithRefresh(path: string, options: RequestOptions): Promise<Response> {
  const response = await send(path, options);

  if (response.status !== 401 || NO_RETRY_PATHS.some((prefix) => path.startsWith(prefix))) {
    return response;
  }

  if (!(await refreshSession())) {
    onSessionExpired?.();

    return response;
  }

  return send(path, options);
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const url = new URL(joinUrl(env.VITE_API_URL || globalThis.location.origin, API_PREFIX + path));

  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  const isForm = options.body instanceof FormData;

  return fetch(url, {
    method: options.method ?? 'GET',
    // Sends and accepts the auth cookies. Without it the API sees an anonymous request.
    credentials: 'include',
    // A FormData body sets its own multipart Content-Type, boundary included.
    headers: {
      Accept: 'application/json',
      ...(options.body === undefined || isForm ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(options.body === undefined
      ? {}
      : { body: isForm ? (options.body as FormData) : JSON.stringify(options.body) }),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

async function toResult<TResponse>(response: Response): Promise<TResponse> {
  if (response.status === 204) {
    return undefined as TResponse;
  }

  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new ApiError(response.status, body as Partial<ApiErrorResponse> | null);
  }

  return body as TResponse;
}

/** Rotates the session, collapsing concurrent callers onto one request. */
async function refreshSession(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      const response = await send('/auth/refresh', { method: 'POST' });

      return response.ok;
    } catch {
      return false;
    } finally {
      // Cleared in a microtask so callers awaiting this promise all observe the result
      // before a later failure can start a fresh attempt.
      queueMicrotask(() => {
        refreshInFlight = null;
      });
    }
  })();

  return refreshInFlight;
}
