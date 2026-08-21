import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { PasswordInput } from './password-input';

describe('password input', () => {
  it('hides the value until the eye is used', async () => {
    const user = userEvent.setup();
    render(<PasswordInput aria-label="Password" />);

    const field = screen.getByLabelText('Password');
    expect(field).toHaveAttribute('type', 'password');

    await user.click(screen.getByRole('button', { name: /show password/i }));
    expect(field).toHaveAttribute('type', 'text');

    await user.click(screen.getByRole('button', { name: /hide password/i }));
    expect(field).toHaveAttribute('type', 'password');
  });

  it('names what the next click will do, not the state it is in', async () => {
    const user = userEvent.setup();
    render(<PasswordInput aria-label="Password" />);

    // A control labelled with its current state leaves a screen reader user guessing what
    // pressing it achieves; `aria-pressed` is what carries the state.
    const toggle = screen.getByRole('button', { name: /show password/i });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);
    expect(screen.getByRole('button', { name: /hide password/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('keeps what was typed when the value is revealed', async () => {
    const user = userEvent.setup();
    render(<PasswordInput aria-label="Password" />);

    const field = screen.getByLabelText('Password');
    await user.type(field, 'Corr3ct-Horse');
    await user.click(screen.getByRole('button', { name: /show password/i }));

    // Switching the input type must not reset it -- the whole point is to check a value that
    // has already been typed.
    expect(field).toHaveValue('Corr3ct-Horse');
  });

  it('does not submit the form it sits in', async () => {
    const user = userEvent.setup();
    let submitted = false;

    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitted = true;
        }}
      >
        <PasswordInput aria-label="Password" />
      </form>,
    );

    await user.click(screen.getByRole('button', { name: /show password/i }));

    // `type="button"` is load-bearing: a bare button inside a form submits it, so revealing a
    // password would have attempted a sign-in with whatever was typed so far.
    expect(submitted).toBe(false);
  });

  it('leaves room for the eye so a long value cannot run under it', () => {
    render(<PasswordInput aria-label="Password" />);

    expect(screen.getByLabelText('Password').className).toContain('pr-11');
  });

  it('carries the shared control styling unless a caller replaces it', () => {
    const { rerender } = render(<PasswordInput aria-label="Password" />);
    expect(screen.getByLabelText('Password').className).toContain('rounded-xl');

    // Replaced rather than merged: `cn` is a plain joiner, so two sets of padding utilities
    // would both survive and the winner would be whichever Tailwind emitted last.
    rerender(<PasswordInput aria-label="Password" className="my-own-field" />);
    const field = screen.getByLabelText('Password');
    expect(field.className).toContain('my-own-field');
    expect(field.className).not.toContain('rounded-xl');
  });
});
