import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api-client';
import { renderWithApp } from '@/lib/test-utils';

import { ChangePasswordGate } from './change-password-gate';

describe('the change-password gate', () => {
  it('enforces D6 and the confirmation, then changes the password', async () => {
    const changePassword = vi.fn(() => Promise.resolve());
    renderWithApp(<ChangePasswordGate />, { auth: { changePassword } });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Current password'), 'old-password');
    await user.type(screen.getByLabelText('New password'), 'short');
    await user.type(screen.getByLabelText('Confirm new password'), 'other');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(screen.getByLabelText('New password')).toHaveAccessibleDescription(
      'Use at least 12 characters, 1 uppercase letter and 1 number.',
    );
    await user.clear(screen.getByLabelText('New password'));
    await user.type(screen.getByLabelText('New password'), 'Long-enough-pass1');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(screen.getByLabelText('Confirm new password')).toHaveAccessibleDescription(
      'Passwords do not match.',
    );
    await user.clear(screen.getByLabelText('Confirm new password'));
    await user.type(screen.getByLabelText('Confirm new password'), 'Long-enough-pass1');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(changePassword).toHaveBeenCalledWith('old-password', 'Long-enough-pass1');
  });

  it('puts a wrong current password under its field', async () => {
    const changePassword = vi.fn(() =>
      Promise.reject(
        new ApiError(400, {
          code: 'INVALID_CURRENT_PASSWORD',
          message: 'The current password is incorrect.',
          details: { currentPassword: ['The current password is incorrect.'] },
        }),
      ),
    );
    renderWithApp(<ChangePasswordGate />, { auth: { changePassword } });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Current password'), 'wrong');
    await user.type(screen.getByLabelText('New password'), 'Long-enough-pass1');
    await user.type(screen.getByLabelText('Confirm new password'), 'Long-enough-pass1');
    await user.click(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('The current password is incorrect.')).toBeInTheDocument();
    expect(screen.getByLabelText('Current password')).toHaveFocus();
  });
});
