import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiRequest, setSessionExpiredHandler } from './api-client';

/** The path part of whatever the client was asked to fetch. */
function pathOf(call: unknown[]): string {
  return new URL(String(call[0])).pathname;
}

/**
 * A fetch that answers each call from a queue of statuses.
 *
 * Statuses rather than bodies, because everything under test here is about *which* requests
 * go out and in what order -- the payloads are beside the point.
 */
function stubFetch(statuses: number[]): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn();

  for (const status of statuses) {
    fetchMock.mockResolvedValueOnce(
      new Response(status === 204 ? null : JSON.stringify({ ok: true }), { status }),
    );
  }

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  setSessionExpiredHandler(null);
});

describe('recovering from an expired access token', () => {
  it('refreshes and retries when the session lookup itself expires', async () => {
    /*
     * The bug this pins down signed people out of a live session.
     *
     * `/auth/me` is the first request the application makes on a cold start, and after the
     * fifteen minutes an access token lives it answers 401. The retry was skipped for
     * everything whose path began with `/auth/`, so a hard refresh returned the user to the
     * sign-in screen while their refresh token was still good for another week.
     */
    const fetchMock = stubFetch([401, 200, 200]);

    await apiRequest('/auth/me');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(pathOf(fetchMock.mock.calls[0] as unknown[])).toMatch(/\/auth\/me$/);
    expect(pathOf(fetchMock.mock.calls[1] as unknown[])).toMatch(/\/auth\/refresh$/);
    // The original request, replayed with the renewed cookie.
    expect(pathOf(fetchMock.mock.calls[2] as unknown[])).toMatch(/\/auth\/me$/);
  });

  it('refreshes and retries an ordinary request too', async () => {
    const fetchMock = stubFetch([401, 200, 200]);

    await apiRequest('/dashboard/me');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(pathOf(fetchMock.mock.calls[1] as unknown[])).toMatch(/\/auth\/refresh$/);
  });

  it('gives up once, rather than looping, when the refresh also fails', async () => {
    // A 401 from the refresh means the session really is over. The handler is what returns
    // the user to the sign-in screen, and it must fire exactly here and nowhere earlier.
    const fetchMock = stubFetch([401, 401]);
    const expired = vi.fn();
    setSessionExpiredHandler(expired);

    await expect(apiRequest('/auth/me')).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(expired).toHaveBeenCalledTimes(1);
  });
});

describe('requests that must not be retried', () => {
  it('does not refresh when the refresh call itself is refused', async () => {
    // The recursion the guard exists to prevent.
    const fetchMock = stubFetch([401]);

    await expect(apiRequest('/auth/refresh', { method: 'POST' })).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reports a wrong password immediately instead of refreshing first', async () => {
    // A 401 from sign-in is a wrong password, not an expired token. Refreshing before saying
    // so would add a round trip to the one response somebody is actually waiting on.
    const fetchMock = stubFetch([401]);

    await expect(
      apiRequest('/auth/login', { method: 'POST', body: { email: 'a@b.co', password: 'x' } }),
    ).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
