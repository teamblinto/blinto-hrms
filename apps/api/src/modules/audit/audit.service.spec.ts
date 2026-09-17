import { AuditAction, AuditService } from './audit.service';

interface Saved {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
}

function harnessFor(options: { failing?: boolean } = {}): {
  service: AuditService;
  /** What reached the default repository, outside any transaction. */
  loose: Saved[];
  /** What reached the transaction's repository instead. */
  transactional: Saved[];
  manager: { getRepository: () => unknown };
} {
  const loose: Saved[] = [];
  const transactional: Saved[] = [];

  const repository = (sink: Saved[]): unknown => ({
    create: (values: Saved) => values,
    save: (entry: Saved) => {
      if (options.failing) {
        return Promise.reject(new Error('audit table is gone'));
      }

      sink.push(entry);

      return Promise.resolve(entry);
    },
  });

  return {
    service: new AuditService(repository(loose) as never),
    loose,
    transactional,
    manager: { getRepository: () => repository(transactional) },
  };
}

describe('writing the audit trail', () => {
  it('records the actor, the action, and both sides of the change', async () => {
    const { service, loose } = harnessFor();

    await service.record({
      actorUserId: 'admin-1',
      action: AuditAction.LEAVE_APPROVED,
      entityType: 'leave_request',
      entityId: 'req-1',
      oldValues: { status: 'PENDING' },
      newValues: { status: 'APPROVED' },
    });

    expect(loose).toEqual([
      {
        actorUserId: 'admin-1',
        action: 'LEAVE_APPROVED',
        entityType: 'leave_request',
        entityId: 'req-1',
        oldValues: { status: 'PENDING' },
        newValues: { status: 'APPROVED' },
      },
    ]);
  });

  it('fills the optional halves with null rather than leaving them undefined', async () => {
    // They reach a jsonb column: `undefined` and `null` are the same to a caller and not to
    // the driver, and a row that stored neither would read as a change with no detail.
    const { service, loose } = harnessFor();

    await service.record({
      actorUserId: null,
      action: AuditAction.ORGANIZATION_UPDATED,
      entityType: 'organization_settings',
    });

    expect(loose[0]).toMatchObject({ entityId: null, oldValues: null, newValues: null });
  });

  it('writes through the caller’s transaction when it is given one', async () => {
    /*
     * The entry then commits or rolls back with the change it describes. An audit line for
     * an approval that never happened would be worse than no line at all.
     */
    const { service, loose, transactional, manager } = harnessFor();

    await service.record(
      { actorUserId: 'hr-1', action: AuditAction.LEAVE_REJECTED, entityType: 'leave_request' },
      manager as never,
    );

    expect(transactional).toHaveLength(1);
    expect(loose).toHaveLength(0);
  });

  it('never fails the user’s action because the log could not be written', async () => {
    // Auditing is a record of what happened, not a precondition for it happening.
    const { service } = harnessFor({ failing: true });

    await expect(
      service.record({
        actorUserId: 'admin-1',
        action: AuditAction.EMPLOYEE_UPDATED,
        entityType: 'user',
      }),
    ).resolves.toBeUndefined();
  });

  it('lets a transactional failure through, so the change rolls back with it', async () => {
    /*
     * The opposite of the case above, and deliberately so. Outside a transaction the action
     * has already happened and swallowing the error keeps the user working. Inside one, the
     * caller asked for the two to be atomic, and silently keeping the change while losing its
     * audit line is the one outcome they ruled out.
     */
    const { service, manager } = harnessFor({ failing: true });

    await expect(
      service.record(
        { actorUserId: 'admin-1', action: AuditAction.EMPLOYEE_DELETED, entityType: 'user' },
        manager as never,
      ),
    ).rejects.toThrow('audit table is gone');
  });
});
