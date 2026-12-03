import type { DataSource } from 'typeorm';

import { dataSourceOptions } from '../../src/database/data-source';
import {
  ArchiveV1Tables1796199745831,
  DEAD_TABLES,
} from '../../src/database/migrations-contract/1796199745831-ArchiveV1Tables';
import { cloneTemplate, dropDatabase, migrationClasses, migrationDataSource } from '../support/db';

/* SPEC §1.20 contract migration (written by WP6, not registered): up() then down() on a migrated DB. */

const CROSS_FKS = `
  SELECT count(*)::int AS n FROM pg_constraint c
    JOIN pg_class s ON s.oid = c.conrelid JOIN pg_class d ON d.oid = c.confrelid
   WHERE c.contype = 'f' AND s.relnamespace <> d.relnamespace`;
const IN_SCHEMA = `
  SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = $1 AND tablename = ANY($2)`;

describe('ArchiveV1Tables (contract release)', () => {
  let database: string;
  let ds: DataSource;

  beforeAll(async () => {
    database = await cloneTemplate();
    ds = migrationDataSource(database, []);
    await ds.initialize();
  });

  afterAll(async () => {
    await ds.destroy();
    await dropDatabase(database);
  });

  it('is not picked up by the migrations glob', async () => {
    const names = (await migrationClasses()).map((m) => m.name);

    expect(names).not.toContain(ArchiveV1Tables1796199745831.name);
    expect(dataSourceOptions.migrations).toEqual([
      expect.stringMatching(/[\\/]database[\\/]migrations[\\/]\*\.\{ts,js\}$/),
    ]);
  });

  it('archives the dead tables and the telegram token, and down() restores them', async () => {
    await ds.query(`DELETE FROM organization_settings`);
    await ds.query(
      `INSERT INTO organization_settings (organization_name, telegram_bot_token, telegram_group_chat_id)
       VALUES ('Fictional Org', '123:secret', '-100')`,
    );
    const fksBefore = await ds.query(
      `SELECT count(*)::int AS n FROM pg_constraint WHERE contype = 'f'`,
    );
    const runner = ds.createQueryRunner();
    const migration = new ArchiveV1Tables1796199745831();

    await runner.startTransaction();
    await migration.up(runner);
    await runner.commitTransaction();

    expect(await ds.query(IN_SCHEMA, ['public', DEAD_TABLES])).toEqual([{ n: 0 }]);
    expect(await ds.query(IN_SCHEMA, ['archive_v1', DEAD_TABLES])).toEqual([
      { n: DEAD_TABLES.length },
    ]);
    expect(await ds.query(CROSS_FKS)).toEqual([{ n: 0 }]);
    expect(await ds.query(`SELECT telegram_bot_token FROM organization_settings`)).toEqual([
      { telegram_bot_token: null },
    ]);
    expect(
      await ds.query(
        `SELECT telegram_bot_token, telegram_group_chat_id FROM archive_v1.organization_settings_telegram`,
      ),
    ).toEqual([{ telegram_bot_token: '123:secret', telegram_group_chat_id: '-100' }]);
    await runner.startTransaction();
    await migration.down(runner);
    await runner.commitTransaction();
    await runner.release();

    expect(await ds.query(IN_SCHEMA, ['public', DEAD_TABLES])).toEqual([{ n: DEAD_TABLES.length }]);
    expect(
      await ds.query(`SELECT count(*)::int AS n FROM pg_namespace WHERE nspname = 'archive_v1'`),
    ).toEqual([{ n: 0 }]);
    expect(
      await ds.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE contype = 'f'`),
    ).toEqual(fksBefore);
    expect(await ds.query(`SELECT telegram_bot_token FROM organization_settings`)).toEqual([
      { telegram_bot_token: '123:secret' },
    ]);
  });

  it('down() keeps archive_v1 when the cut-over put its own table there (M3)', async () => {
    await ds.query(`CREATE SCHEMA IF NOT EXISTS archive_v1`);
    await ds.query(`CREATE TABLE archive_v1.users_employee_id (user_id uuid PRIMARY KEY)`);
    const runner = ds.createQueryRunner();
    const migration = new ArchiveV1Tables1796199745831();

    await runner.startTransaction();
    await migration.up(runner);
    await migration.down(runner);
    await runner.commitTransaction();
    await runner.release();

    expect(await ds.query(IN_SCHEMA, ['public', DEAD_TABLES])).toEqual([{ n: DEAD_TABLES.length }]);
    expect(
      await ds.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'archive_v1'`),
    ).toEqual([{ tablename: 'users_employee_id' }]);
  });
});
