import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

import { PrismaClient } from '../src/generated/prisma/client';
import { Role, UserStatus } from '../src/generated/prisma/enums';

/**
 * Provisions the first administrator.
 *
 * Public registration can only ever create an EMPLOYEE, so this script is the sole way
 * an ADMIN comes into existence. It is idempotent: running it again promotes and
 * reactivates the configured account rather than failing or resetting its password.
 */
async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error('DATABASE_URL must be set to seed the database.');
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

  try {
    const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@hrms.local').trim().toLowerCase();
    const firstName = process.env.SEED_ADMIN_FIRST_NAME ?? 'System';
    const lastName = process.env.SEED_ADMIN_LAST_NAME ?? 'Administrator';
    const existing = await prisma.user.findUnique({ where: { email } });

    if (existing) {
      if (existing.role === Role.ADMIN && existing.status === UserStatus.ACTIVE) {
        console.log(`Administrator ${email} already exists. Nothing to do.`);
        return;
      }

      await prisma.user.update({
        where: { email },
        data: { role: Role.ADMIN, status: UserStatus.ACTIVE },
      });
      console.log(`Promoted existing account ${email} to an active administrator.`);
      return;
    }

    // A generated password is printed once rather than persisted anywhere, so an
    // unconfigured seed still produces a usable and non-guessable account.
    const configuredPassword = process.env.SEED_ADMIN_PASSWORD;
    const password = configuredPassword ?? `${randomBytes(12).toString('base64url')}aA1!`;

    await prisma.user.create({
      data: {
        email,
        firstName,
        lastName,
        role: Role.ADMIN,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      },
    });

    console.log(`Created administrator ${email}`);

    if (!configuredPassword) {
      console.log(`Generated password (shown once): ${password}`);
      console.log('Set SEED_ADMIN_PASSWORD to choose your own.');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
