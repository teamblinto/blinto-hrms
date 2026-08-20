import type { EntityManager } from 'typeorm';

import { OrganizationSettingsEntity } from './entities';

/** Name of the PostgreSQL sequence created by the initial migration. */
export const EMPLOYEE_CODE_SEQUENCE = 'employee_code_seq';

const CODE_DIGITS = 4;

/**
 * Reserves the next employee code, for example `BLT-0007`.
 *
 * The number comes from a PostgreSQL sequence, so two administrators creating an
 * employee at the same moment are handed different numbers without either transaction
 * waiting on the other. `nextval` is deliberately not transactional: a rolled-back
 * creation burns a number rather than reusing it, which is the right trade -- a gap in
 * the codes is harmless, a duplicate is not.
 *
 * The leading `#` seen in the interface is presentation and is never stored.
 */
export async function nextEmployeeCode(manager: EntityManager): Promise<string> {
  const settings = await manager
    .getRepository(OrganizationSettingsEntity)
    .findOne({ where: {}, select: { employeeCodePrefix: true } });

  const rows = await manager.query<{ value: string }[]>(
    `SELECT nextval('${EMPLOYEE_CODE_SEQUENCE}')::text AS value`,
  );
  const value = rows[0]?.value ?? '1';

  return `${settings?.employeeCodePrefix ?? 'BLT'}-${value.padStart(CODE_DIGITS, '0')}`;
}
