import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api-client';
import { makeUser, renderWithApp } from '@/lib/test-utils';

import { mockApi } from '../people/test-api';
import ProfilePage from './profile-page';

const intern = makeUser({
  fullName: 'Ivy Intern',
  legalName: 'Ivy Intern',
  employmentType: 'INTERN',
  trialEndsOn: '2027-01-31',
  jobTitle: 'Junior designer',
});

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
});

describe('Profile', () => {
  it('has no password card for people who sign in with Google', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client');
    mockApi({});
    renderWithApp(<ProfilePage />, { user: intern });
    expect(screen.queryByText('Change password')).not.toBeInTheDocument();
  });

  it('shows read-only facts and saves name and nickname', async () => {
    const calls = mockApi({ 'PATCH /me': { ...intern, fullName: 'Ivy New' } });
    renderWithApp(<ProfilePage />, { user: intern });
    const user = userEvent.setup();

    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Role')).toHaveValue('Junior designer');
    expect(screen.getByLabelText('Employment type')).toHaveValue('Intern');
    expect(
      screen.getByText('Internship ends Jan 31, 2027. Managed by HR and Admin.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Min 400 x 400 px, PNG or JPEG.')).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Full name'));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByLabelText('Full name')).toHaveAccessibleDescription(
      'This field is required.',
    );

    await user.type(screen.getByLabelText('Full name'), 'Ivy New');
    await user.type(screen.getByLabelText(/Nickname/), 'Ivy');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Profile saved')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      fullName: 'Ivy New',
      nickname: 'Ivy',
    });
  });

  it('hides Employment type for the owner', () => {
    mockApi({});
    renderWithApp(<ProfilePage />, { user: makeUser({ role: 'OWNER' }) });
    expect(screen.queryByLabelText('Employment type')).not.toBeInTheDocument();
  });

  it('uploads a new photo', async () => {
    const calls = mockApi({ 'PUT /me/avatar': intern });
    renderWithApp(<ProfilePage />, { user: intern });
    const user = userEvent.setup();
    await user.upload(
      screen.getByLabelText('Change photo', { selector: 'input' }),
      new File(['png'], 'me.png', { type: 'image/png' }),
    );
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT' && c.path === '/me/avatar')).toBe(true);
    });
    expect(calls.find((c) => c.method === 'PUT')?.body).toBeInstanceOf(FormData);
  });

  it('changes the password with the prototype messages', async () => {
    mockApi({});
    const changePassword = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(400, {
          code: 'INVALID_CURRENT_PASSWORD',
          message: 'The current password is incorrect.',
        }),
      )
      .mockResolvedValueOnce(undefined);
    renderWithApp(<ProfilePage />, { user: intern, auth: { changePassword } });
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Current password'), 'old');
    await user.type(screen.getByLabelText('New password'), 'Long-enough-pass1');
    await user.type(screen.getByLabelText('Confirm new password'), 'Long-enough-pass2');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(screen.getByLabelText('Confirm new password')).toHaveAccessibleDescription(
      'Passwords do not match.',
    );

    await user.clear(screen.getByLabelText('Confirm new password'));
    await user.type(screen.getByLabelText('Confirm new password'), 'Long-enough-pass1');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('Current password is incorrect.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('Password updated')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveValue('');
  });
});
