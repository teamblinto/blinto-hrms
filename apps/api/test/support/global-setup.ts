import {
  migrationClasses,
  migrationDataSource,
  quoteIdent,
  TEMPLATE_DATABASE,
  withAdminClient,
} from './db';

/**
 * Builds `hrms_it_template` once per run: every migration from an empty database (which also
 * proves `migration:run` on an empty DB) plus the organisation settings row. Test files clone it.
 */
export default async function setup(): Promise<() => Promise<void>> {
  await withAdminClient(async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${TEMPLATE_DATABASE} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${quoteIdent(TEMPLATE_DATABASE)}`);
  });

  const dataSource = migrationDataSource(TEMPLATE_DATABASE, await migrationClasses());
  await dataSource.initialize();

  try {
    await dataSource.runMigrations({ transaction: 'each' });
    await dataSource.query(
      `INSERT INTO organization_settings (organization_name, timezone, employee_code_prefix)
       VALUES ('Blinto', 'Asia/Dhaka', 'BLT')`,
    );
  } finally {
    await dataSource.destroy();
  }

  return async () => {
    await withAdminClient((client) =>
      client.query(`DROP DATABASE IF EXISTS ${TEMPLATE_DATABASE} WITH (FORCE)`),
    );
  };
}
