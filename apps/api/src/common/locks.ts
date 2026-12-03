import type { EntityManager } from 'typeorm';

import { JOB_LOCK } from './jobs';

/**
 * Per-person leave lock: `pg_advisory_xact_lock(7102, hashtext(key))` (SPEC §5.5). Leave
 * submit/decide (WP4) and `PUT /departments/:id/lead` (WP2) both take it for the requester, so a
 * request routed against the old lead cannot commit after the lead's requests are moved.
 */
export async function lockPerson(manager: EntityManager, key: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [
    JOB_LOCK.LEAVE_DECISION,
    key,
  ]);
}
