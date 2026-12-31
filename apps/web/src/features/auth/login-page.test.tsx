import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api-client';
import { renderWithApp } from '@/lib/test-utils';

import LoginPage from './login-page';

const setup = (signIn = vi.fn()) => {
  renderWithApp(<LoginPage />, { user: null, path: '/login', auth: { signIn } });

  return userEvent.setup();
};

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
});

describe('the login page (screens.js:112-116)', () => {
  it('shows the prototype messages under empty and malformed fields', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('This field is required.');
    expect(screen.getByLabelText('Email')).toHaveFocus();
    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.type(screen.getByLabelText('Password'), 'x');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      'Enter a valid email address.',
    );
  });

  it('signs in and goes to the dashboard', async () => {
    const signIn = vi.fn(() => Promise.resolve());
    const user = setup(signIn);
    await user.type(screen.getByLabelText('Email'), 'person@example.test');
    await user.type(screen.getByLabelText('Password'), 'Secret-password-1');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(signIn).toHaveBeenCalledWith('person@example.test', 'Secret-password-1');
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/dashboard');
    });
  });

  it('shows the API message when sign-in is refused', async () => {
    const signIn = vi.fn(() =>
      Promise.reject(
        new ApiError(401, {
          code: 'INVALID_CREDENTIALS',
          message: 'Email or password is incorrect.',
        }),
      ),
    );
    const user = setup(signIn);
    await user.type(screen.getByLabelText('Email'), 'person@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Email or password is incorrect.')).toHaveAttribute(
      'role',
      'alert',
    );
  });

  it('offers only Google when it is set up; the system account still has its form', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client');
    const { unmount } = renderWithApp(<LoginPage />, { user: null, path: '/login' });
    expect(screen.getByText('Continue with Google')).toBeInTheDocument();
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    expect(screen.queryByText('Forgot password?')).not.toBeInTheDocument();
    unmount();
    renderWithApp(<LoginPage />, { user: null, path: '/login?password' });
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.queryByText('Forgot password?')).not.toBeInTheDocument();
  });
});
