import type { ApiErrorResponse } from '@repo/types';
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

export type QueryParams = Record<string, string | number | boolean | undefined>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: QueryParams;
  signal?: AbortSignal;
}

const API_PREFIX = '/api/v1';

/**
 * Where the API lives, prefix included.
 *
 * Exported because the notification stream is opened with `EventSource` rather than
 * `fetch`, and it must resolve the same origin this module does -- otherwise the stream
 * would authenticate against a different host than every other request.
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

/**
 * Downloads a file the API generates, and hands it to the browser to save.
 *
 * Not a plain `<a href>`: the link would carry the session cookie but nothing would
 * refresh an expired access token, so a download attempted after a quiet fifteen minutes
 * would silently save a 401 error page as a `.csv`. Going through `fetch` means the same
 * refresh-and-retry every other request gets.
 *
 * The object URL is revoked immediately after the click. The browser has already taken
 * its copy of the blob by then, and leaving it alive holds the whole file in memory for
 * the life of the tab.
 */
export async function downloadFile(path: string, query: QueryParams = {}): Promise<void> {
  const response = await sendWithRefresh(path, { query });

  if (!response.ok) {
    const text = await response.text();
    throw new ApiError(
      response.status,
      text ? (JSON.parse(text) as Partial<ApiErrorResponse>) : null,
    );
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  // The server names the file in `Content-Disposition`; this is only the fallback for
  // browsers that ignore it on a blob URL.
  link.download = filenameFrom(response) ?? fallbackFilename(response);
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * What to call the file when the server's own name cannot be read.
 *
 * It usually can: the API exposes `Content-Disposition` through CORS for exactly this. But a
 * proxy is free to drop a header, and the name has to stay truthful when one does -- the
 * previous fallback was the literal string `export.csv`, so a certificate arrived as a
 * spreadsheet and opened in one. Named from what the response actually is instead, which is
 * the one thing still readable.
 */
function fallbackFilename(response: Response): string {
  const type = response.headers.get('Content-Type') ?? '';

  if (type.includes('pdf')) return 'download.pdf';
  if (type.includes('csv')) return 'download.csv';

  return 'download';
}

/** Reads the filename the server chose, if it sent one. */
function filenameFrom(response: Response): string | null {
  const header = response.headers.get('Content-Disposition');

  return /filename="([^"]+)"/.exec(header ?? '')?.[1] ?? null;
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
 * The refresh-once-and-retry dance, shared by JSON requests and file downloads.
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

  return fetch(url, {
    method: options.method ?? 'GET',
    // Sends and accepts the auth cookies. Without it the API sees an anonymous request.
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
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
