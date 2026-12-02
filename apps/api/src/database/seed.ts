import 'dotenv/config';

import { PASSWORD_RULE } from '@repo/types';
import argon2 from 'argon2';
import type { EntityManager } from 'typeorm';

import { businessDate } from '../common/time/business-date';
import { dataSource } from './data-source';
import { nextEmployeeCode } from './employee-code';
import { OrganizationSettingsEntity, UserEntity } from './entities';

export type SeedOutcome = 'created' | 'skipped';

/** Blank counts as unset (compose passes unset variables as empty strings). */
const read = (env: NodeJS.ProcessEnv, name: string): string | undefined => {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
};

/**
 * First-run bootstrap (SPEC §5.3). Ensures the settings row, then creates the first ADMIN only
 * when `users` is empty and both `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` are set. It never
 * updates, re-promotes or resets an existing account and never prints the password.
 */
export async function seed(
  manager: EntityManager,
  env: NodeJS.ProcessEnv,
  log: (line: string) => void,
): Promise<SeedOutcome> {
  const settings = manager.getRepository(OrganizationSettingsEntity);

  if ((await settings.count()) === 0) {
    await settings.save(settings.create({ organizationName: 'Blinto' }));
    log('Created organization settings.');
  }

  const users = manager.getRepository(UserEntity);
  const email = read(env, 'SEED_ADMIN_EMAIL')?.toLowerCase();
  const password = read(env, 'SEED_ADMIN_PASSWORD');

  let reason: string | null = null;
  if ((await users.count()) > 0) reason = 'users already exist';
  else if (!email || !password)
    reason = 'SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are not both set';
  else if (!PASSWORD_RULE.test(password))
    reason = 'SEED_ADMIN_PASSWORD does not meet the password rule';

  if (reason || !email || !password) {
    log(`Seed skipped. (${reason ?? 'missing configuration'})`);
    return 'skipped';
  }

  // L9: the org timezone's date, not UTC's (before 06:00 Dhaka they differ).
  const { timezone } = await settings.findOneOrFail({ where: {} });
  const today = businessDate(timezone);
  const employeeCode = await nextEmployeeCode(manager);

  await users.save(
    users.create({
      employeeCode,
      email,
      firstName: email.split('@')[0] ?? 'admin',
      lastName: '',
      role: 'ADMIN',
      status: 'ACTIVE',
      joinedOn: today,
      employmentType: 'FULL_TIME',
      employmentTypeSince: today,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      mustChangePassword: true,
    }),
  );
  log(
    `Created administrator ${email} (${employeeCode}). The password must be changed at first sign-in.`,
  );

  return 'created';
}

async function main(): Promise<void> {
  await dataSource.initialize();

  try {
    await dataSource.transaction((manager) => seed(manager, process.env, console.log));
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
