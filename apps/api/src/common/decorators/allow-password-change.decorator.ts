import { SetMetadata } from '@nestjs/common';

export const ALLOW_PASSWORD_CHANGE_KEY = 'auth:allowWhileMustChangePassword';

/**
 * Lets a route be reached by an account that still owes a password change.
 *
 * The inverse is the default: while `mustChangePassword` is set, every authenticated route
 * is refused. Forgetting this decorator therefore locks a route rather than leaving a hole,
 * which is the same inversion {@link Public} relies on.
 *
 * Only three kinds of route need it: changing the password (the way out), reading your own
 * session (so the client knows to ask), and ending the session.
 */
export const AllowPasswordChange = (): MethodDecorator & ClassDecorator =>
  SetMetadata(ALLOW_PASSWORD_CHANGE_KEY, true);
