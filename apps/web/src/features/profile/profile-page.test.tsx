import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import { SessionProvider } from '@/features/auth/session-provider';
import { buildUser, mockApi } from '@/test/api-mock';

function renderProfile(role: 'ADMIN' | 'HR' | 'EMPLOYEE' = 'EMPLOYEE'): void {
  mockApi({
    user: buildUser(role),
    // `PATCH /users/me` shares this path with the GET, and the mock matches on path alone,
    // so one entry answers both.
    routes: { '/users/me': buildUser(role) },
  });

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/profile']}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The body of the last `PATCH /users/me`, or null if none was sent. */
function lastSelfUpdate(): Record<string, unknown> | null {
  const calls = vi.mocked(globalThis.fetch).mock.calls.filter(([input, init]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    return url.includes('/users/me') && init?.method === 'PATCH';
  });

  const last = calls.at(-1);

  if (!last) return null;

  const body = last[1]?.body;

  return typeof body === 'string' ? (JSON.parse(body) as Record<string, unknown>) : null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('your profile', () => {
  it('offers only the fields the server accepts', async () => {
    renderProfile();

    expect(await screen.findByLabelText(/first name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/last name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/phone number/i)).toBeInTheDocument();
  });

  it('gives an employee no way to edit their email, department, job title or access level', async () => {
    renderProfile();

    await screen.findByLabelText(/first name/i);

    // These four were previously editable controls that the API refuses outright. A form
    // offering them invites somebody to type a new email address and believe it saved.
    expect(screen.queryByLabelText(/^email/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/department/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/job title/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/role|access level/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('still shows those details, read-only, and says who changes them', async () => {
    renderProfile();

    // Removing the fields must not remove the facts: "what department am I in" is a
    // reasonable thing to come to this page for.
    const employment = await screen.findByRole('heading', { name: /^employment$/i });
    expect(employment).toBeInTheDocument();
    expect(screen.getByText(/set by hr and administrators/i)).toBeInTheDocument();
    expect(screen.getByText('Design')).toBeInTheDocument();
    expect(screen.getByText('UI/UX Designer')).toBeInTheDocument();
  });

  it('leaves the shift time to the dashboard, which is where the working day is shown', async () => {
    renderProfile();

    await screen.findByRole('heading', { name: /^employment$/i });
    /*
     * Attendance policy rather than profile: the dashboard banner already states it, and
     * repeating it here made the page look like somewhere it could be changed.
     *
     * The assertion is the time itself rather than the words "shift start", which it used to
     * be. The reminders section talks about shifts in prose -- it has to, since what it is
     * asking somebody to switch on is a message when their shift starts -- and matching on
     * the phrase would fail on a sentence that states no time at all and offers no field.
     */
    expect(screen.queryByText(/8:30 am/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/shift/i)).not.toBeInTheDocument();
  });

  it('is the same for HR and administrators, who also cannot self-serve these', async () => {
    // The server refuses department and joining date on `/users/me` for every role, so the
    // page does not gain fields for a privileged account. HR changes somebody else's
    // employment from the workforce screens instead.
    renderProfile('ADMIN');

    await screen.findByLabelText(/first name/i);
    expect(screen.queryByLabelText(/department/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^email/i)).not.toBeInTheDocument();
  });

  it('saves a name change, sending only the permitted fields', async () => {
    const user = userEvent.setup();
    renderProfile();

    const firstName = await screen.findByLabelText(/first name/i);

    // Nothing to save until something changes, so the button starts disabled.
    expect(screen.getByRole('button', { name: /save changes/i })).toBeDisabled();

    await user.clear(firstName);
    await user.type(firstName, 'Imrana');
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(lastSelfUpdate()).not.toBeNull();
    });

    const body = lastSelfUpdate();
    expect(body).toEqual({ firstName: 'Imrana', lastName: 'Hossain', phone: '+880 1700 000001' });
    // The guard that matters: nothing privileged can ride along in the request.
    expect(Object.keys(body ?? {})).not.toContain('email');
    expect(Object.keys(body ?? {})).not.toContain('role');
    expect(Object.keys(body ?? {})).not.toContain('departmentId');
  });

  it('does not send a request when nothing was edited', async () => {
    renderProfile();

    await screen.findByLabelText(/first name/i);
    expect(screen.getByRole('button', { name: /save changes/i })).toBeDisabled();
    expect(lastSelfUpdate()).toBeNull();
  });
});
