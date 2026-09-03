/**
 * Events that are not notifications.
 *
 * `NotificationEvent` carries things somebody should be told about, and the dispatcher turns
 * each one into a bell entry. These are the other kind: one part of the application telling
 * another that a fact it depends on has changed, with nothing to show anyone.
 *
 * Here rather than in either module, because both ends import it and the modules must not
 * import each other. `LeaveModule` already depends on `UsersModule` -- entitlement reads the
 * roster -- so the reverse dependency needed to call the entitlement service directly would
 * be a cycle. The bus removes the direction from the problem: HR changes an employment, and
 * whatever cares recomputes.
 */
export const DomainEvent = {
  /**
   * Somebody's employment changed in a way annual leave is computed from: the type, the
   * duration, the joining date, or the day a qualifying period ended.
   */
  EMPLOYMENT_CHANGED: 'employment.changed',
} as const;

export type DomainEvent = (typeof DomainEvent)[keyof typeof DomainEvent];

/** Whose employment changed. One employee, so the recompute need not sweep the organisation. */
export interface EmploymentChangedEvent {
  userId: string;
}
