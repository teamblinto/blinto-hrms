const resets = new Set<() => void>();

/** Registers module state that belongs to the signed-in person, wiped when the session changes. */
export function onUserChange(reset: () => void): void {
  resets.add(reset);
}

/** Wipes every registered per-user state (sign-out, expired session, another person signs in). */
export function resetUserState(): void {
  for (const reset of resets) reset();
}
