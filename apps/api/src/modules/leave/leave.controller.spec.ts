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
 * The guard on each decision route, pinned.
 *
 * The service decides *which* request an actor may answer (`mayDecide`); the guard only
 * decides whether they answer leave at all, and it has to let a plain employee who manages
 * somebody through. Requiring the broad `leave:approve` here once locked every manager out
 * of their own queue with a 403 that no unit test saw, because the tests called the service
 * directly and the UI tests mocked the API. This is the test that would have caught it.
 */
describe('who the leave decision routes let through', () => {
  it.each(['approve', 'reject'] as const)(
    '%s asks for the manager’s capability, not HR’s',
    (method) => {
      expect(required(method)).toEqual([Permission.LEAVE_APPROVE_REPORTS]);
    },
  );

  it.each(['setHandover', 'proposeChange', 'proposeCancellation', 'overseen'] as const)(
    '%s is reachable by a manager',
    (method) => {
      expect(required(method)).toEqual([Permission.LEAVE_APPROVE_REPORTS]);
    },
  );

  it('answering a proposal is the employee’s own', () => {
    expect(required('respondToProposal')).toEqual([Permission.LEAVE_SELF]);
  });
});
