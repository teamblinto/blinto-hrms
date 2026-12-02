import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api-client';
import { renderWithApp } from '@/lib/test-utils';

import LoginPage from './login-page';

const setup = (signIn = vi.fn()) => {
  renderWithApp(<LoginPage />, { user: null, path: '/login', auth: { signIn } });

  return userEvent.setup();
};

describe('the login page (screens.js:107-109)', () => {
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

  it('answers "Forgot password?" with the D15 toast', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ask HR or Admin to reset your password.');
  });
});
