import 'reflect-metadata';

import { Permission } from '@repo/types';

import { PERMISSIONS_KEY } from '../../common/decorators/permissions.decorator';
import { LeaveController } from './leave.controller';

function required(method: keyof LeaveController): Permission[] {
  // The function object is read for its metadata, never called, so no `this` is at stake.
  const handler: unknown = Object.getOwnPropertyDescriptor(
    LeaveController.prototype,
    method,
  )?.value;

  return Reflect.getMetadata(PERMISSIONS_KEY, handler as object) as Permission[];
}

/**
 * The guard on each leave route, pinned.
 *
 * Two capabilities, two jobs, and getting them the wrong way round is invisible until
 * somebody clicks the button. `leave:approve` is HR and the administrators, who decide
 * requests and may ask an employee to cancel granted leave. `leave:approve:reports` is what
 * a line manager holds by managing somebody, and it opens the handover and the suggested
 * dates and nothing else. A 403 from a button the page offered is the failure this catches,
 * and neither the service tests nor the mocked UI tests can see it.
 */
describe('who the leave decision routes let through', () => {
  it.each(['approve', 'reject', 'proposeCancellation'] as const)(
    '%s belongs to HR and the administrators',
    (method) => {
      expect(required(method)).toEqual([Permission.LEAVE_APPROVE]);
    },
  );

  it.each(['setHandover', 'proposeChange', 'overseen'] as const)(
    '%s is the line manager’s, and reachable with nothing broader',
    (method) => {
      expect(required(method)).toEqual([Permission.LEAVE_APPROVE_REPORTS]);
    },
  );

  it('answering a proposal is the employee’s own', () => {
    expect(required('respondToProposal')).toEqual([Permission.LEAVE_SELF]);
  });

  it('the certificate opens on the capability every employee has', () => {
    /*
     * Deliberately the broad one. An employee downloading the certificate for their own
     * approved leave is the ordinary case, so the guard cannot be the capability that reads
     * everybody's -- the narrowing to "yours, your reports', or everybody's" happens inside
     * the handler, against the request that was actually asked for.
     */
    expect(required('noc')).toEqual([Permission.LEAVE_SELF]);
  });
});
