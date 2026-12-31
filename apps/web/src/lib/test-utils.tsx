/* eslint-disable react-refresh/only-export-components -- test helpers, never hot-reloaded */
import type { FirstDayGate, SessionResponse, SessionUser } from '@repo/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { vi } from 'vitest';

import { ConfirmProvider } from '@/design/confirm';
import { ToastProvider } from '@/design/toast';
import { AuthContext, type AuthValue } from '@/features/auth/session-context';

/** A fictional signed-in person; override what a test is about. */
export function makeUser(over: Partial<SessionUser> = {}): SessionUser {
  return {
    id: 'u-employee',
    employeeCode: 'BLT-0001',
    fullName: 'Employee Person',
    legalName: 'Employee Person',
    nickname: null,
    jobTitle: 'Designer',
    role: 'EMPLOYEE',
    employmentType: 'FULL_TIME',
    trialEndsOn: null,
    departmentId: 'd-design',
    departmentName: 'Design',
    avatarFileId: null,
    joinedOn: '2024-01-01',
    email: 'employee@example.test',
    phone: null,
    employmentTypeSince: '2024-01-01',
    leadsDepartmentId: null,
    leadsDepartmentName: null,
    hasPassword: true,
    mustChangePassword: false,
    isSystemAccount: false,
    ...over,
  };
}

/**
 * Answers `fetch` from a path → body map (path without `/api/v1`); anything else is a 404,
 * like an endpoint another work package has not built yet.
 */
export function stubApi(routes: Record<string, unknown> = {}): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((input: string | URL) => {
    const path = new URL(input).pathname.replace(/^\/api\/v1/, '');
    const hit = Object.hasOwn(routes, path);

    return Promise.resolve(
      new Response(
        JSON.stringify(
          hit ? routes[path] : { statusCode: 404, code: 'NOT_FOUND', message: 'Not found.' },
        ),
        {
          status: hit ? 200 : 404,
        },
      ),
    );
  });
  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

/** Shows the current path and query, so tests can assert redirects. */
export function LocationProbe(): React.JSX.Element {
  const { pathname, search } = useLocation();

  return <div data-testid="location">{pathname + search}</div>;
}

export interface RenderOptions {
  /** Signed-in user; `null` renders signed out. */
  user?: SessionUser | null;
  path?: string;
  auth?: Partial<AuthValue>;
  gate?: FirstDayGate;
}

/** Renders with the app's providers around `ui`, a fake session and a memory router. */
export function renderWithApp(ui: ReactNode, options: RenderOptions = {}): RenderResult {
  const user = options.user === undefined ? makeUser() : options.user;
  const session: SessionResponse | null = user
    ? {
        user,
        orgTimezone: 'Asia/Dhaka',
        today: '2026-12-02',
        serverNow: '2026-12-02T03:00:00Z',
        gate: options.gate ?? null,
      }
    : null;
  const auth: AuthValue = {
    session,
    isLoading: false,
    signIn: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOut: vi.fn(() => Promise.resolve()),
    changePassword: vi.fn(() => Promise.resolve()),
    reload: vi.fn(() => Promise.resolve()),
    ...options.auth,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[options.path ?? '/']}>
        <AuthContext value={auth}>
          <ToastProvider>
            <ConfirmProvider>
              {ui}
              <LocationProbe />
            </ConfirmProvider>
          </ToastProvider>
        </AuthContext>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
