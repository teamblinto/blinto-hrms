import type { DataSource } from 'typeorm';

import { UserEntity } from '../../src/database/entities';
import { seed } from '../../src/database/seed';
import { cloneTemplate, dropDatabase, migrationDataSource } from '../support/db';
import { makeUser } from '../support/factories';

const PASSWORD = 'Seed-password-42';

describe('seed (SPEC §5.3)', () => {
  let database: string;
  let db: DataSource;
  let lines: string[];
  const log = (line: string): void => {
    lines.push(line);
  };

  beforeEach(async () => {
    lines = [];
    database = await cloneTemplate();
    db = migrationDataSource(database, []);
    await db.initialize();
  });

  afterEach(async () => {
    await db.destroy();
    await dropDatabase(database);
  });

  it('creates the first admin when there are no users, without printing the password', async () => {
    const outcome = await seed(
      db.manager,
      { SEED_ADMIN_EMAIL: 'First.Admin@Example.Test', SEED_ADMIN_PASSWORD: PASSWORD },
      log,
    );

    expect(outcome).toBe('created');
    const admin = await db
      .getRepository(UserEntity)
      .findOneByOrFail({ email: 'first.admin@example.test' });
    expect(admin).toMatchObject({ role: 'ADMIN', status: 'ACTIVE', mustChangePassword: true });
    expect(admin.employeeCode).toMatch(/^BLT-\d{4,}$/);
    expect(lines.join('\n')).not.toContain(PASSWORD);
  });

  it('dates the admin in the org timezone, not UTC (L9)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T20:00:00Z')); // already Dec 2 in Dhaka

    try {
      await seed(
        db.manager,
        { SEED_ADMIN_EMAIL: 'a@example.test', SEED_ADMIN_PASSWORD: PASSWORD },
        log,
      );
    } finally {
      vi.useRealTimers();
    }

    const admin = await db.getRepository(UserEntity).findOneByOrFail({ email: 'a@example.test' });
    expect([admin.joinedOn, admin.employmentTypeSince]).toEqual(['2026-12-02', '2026-12-02']);
  });

  it('skips when users exist, never touching them', async () => {
    const existing = await makeUser(db, { role: 'HR', email: 'first.admin@example.test' });

    const outcome = await seed(
      db.manager,
      { SEED_ADMIN_EMAIL: existing.email, SEED_ADMIN_PASSWORD: PASSWORD },
      log,
    );

    expect(outcome).toBe('skipped');
    expect(lines.join('\n')).toContain('Seed skipped.');
    const after = await db.getRepository(UserEntity).findOneByOrFail({ id: existing.id });
    expect(after.role).toBe('HR');
    expect(after.passwordHash).toBe(existing.passwordHash);
  });

  it.each([
    ['no configuration', {}],
    ['no password', { SEED_ADMIN_EMAIL: 'a@example.test' }],
    ['a blank password', { SEED_ADMIN_EMAIL: 'a@example.test', SEED_ADMIN_PASSWORD: '  ' }],
    [
      'a weak password',
      { SEED_ADMIN_EMAIL: 'a@example.test', SEED_ADMIN_PASSWORD: 'weakpassword' },
    ],
  ])('skips with %s', async (_label, env) => {
    expect(await seed(db.manager, env, log)).toBe('skipped');
    expect(await db.getRepository(UserEntity).count()).toBe(0);
    expect(lines.join('\n')).toContain('Seed skipped.');
  });
});
