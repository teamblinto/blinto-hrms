import type { DataSource, EntityManager } from 'typeorm';

/** int8 advisory-lock keys (SPEC §5.5). */
export const JOB_LOCK = {
  AWARD_CLOSE: 7001,
  LEAVE_ROLLOVER: 7002,
  FILES_SWEEP: 7003,
  READS_PRUNE: 7004,
  LEAVE_SCHEDULED: 7005,
  OFFBOARDING: 7006,
  OFFICE_TIME: 7101,
  LEAVE_DECISION: 7102,
  HOLIDAYS: 7103,
} as const;

export type JobLock = (typeof JOB_LOCK)[keyof typeof JOB_LOCK];

/**
 * Runs `fn` in a transaction holding `pg_try_advisory_xact_lock(key)`. Returns `skipped` when
 * another instance holds the lock; the lock is released with the transaction.
 */
export async function runExclusive<T>(
  dataSource: DataSource,
  key: JobLock,
  fn: (manager: EntityManager) => Promise<T>,
): Promise<{ ran: true; result: T } | { ran: false }> {
  return dataSource.transaction(async (manager) => {
    const [row] = await manager.query<{ locked: boolean }[]>(
      'SELECT pg_try_advisory_xact_lock($1) AS locked',
      [key],
    );

    if (!row?.locked) {
      return { ran: false } as const;
    }

    return { ran: true, result: await fn(manager) } as const;
  });
}
