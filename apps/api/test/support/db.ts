import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { Client } from 'pg';
import { DataSource, type MigrationInterface } from 'typeorm';
import type { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';

import { dataSourceOptions } from '../../src/database/data-source';

type MigrationClass = new () => MigrationInterface;

export const TEMPLATE_DATABASE = 'hrms_it_template';
export const MIGRATIONS_DIR = join(__dirname, '../../src/database/migrations');
/** The last V1 migration; everything after it is V2 (SPEC §2.1). */
export const LAST_V1_MIGRATION = 1790700000000;

/** `IT_DATABASE_URL`, e.g. postgres://postgres:postgres@localhost:5432/postgres (any existing DB). */
export function serverUrl(): URL {
  const raw = process.env.IT_DATABASE_URL;

  if (!raw) {
    throw new Error('IT_DATABASE_URL is not set; integration tests need a Postgres server.');
  }

  return new URL(raw);
}

/** Connects, retrying a reset or refused connection a few times (the server is busy cloning). */
async function connectAdmin(attempt = 1): Promise<Client> {
  const client = new Client({ connectionString: serverUrl().toString() });

  try {
    await client.connect();
    return client;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (attempt >= 5 || (code !== 'ECONNRESET' && code !== 'ECONNREFUSED')) throw error;
    await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    return connectAdmin(attempt + 1);
  }
}

export async function withAdminClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const client = await connectAdmin();

  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export const quoteIdent = (name: string): string => `"${name.replace(/"/g, '""')}"`;

export async function dropDatabase(name: string): Promise<void> {
  await withAdminClient((client) =>
    client.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`),
  );
}

/** A fresh database name ending in `_it`. */
export const randomDatabaseName = (label = 'test'): string =>
  `hrms_it_${label}_${randomBytes(4).toString('hex')}_it`;

/** Clones the migrated template into a new database and returns its name. */
export async function cloneTemplate(): Promise<string> {
  const name = randomDatabaseName();
  await withAdminClient((client) =>
    client.query(`CREATE DATABASE ${quoteIdent(name)} TEMPLATE ${TEMPLATE_DATABASE}`),
  );

  return name;
}

/** Points the app's DB_* variables at `database` on the IT server. */
export function databaseEnv(database: string): Record<string, string> {
  const url = serverUrl();

  return {
    DB_HOST: url.hostname,
    DB_PORT: url.port || '5432',
    DB_USERNAME: decodeURIComponent(url.username),
    DB_PASSWORD: decodeURIComponent(url.password),
    DB_DATABASE: database,
  };
}

/** Migration classes, optionally only those up to a timestamp (inclusive), in order. */
export async function migrationClasses(upTo = Number.POSITIVE_INFINITY): Promise<MigrationClass[]> {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => /^\d+-.+\.ts$/.test(file) && Number(file.split('-')[0]) <= upTo)
    .sort();
  const classes: MigrationClass[] = [];

  for (const file of files) {
    // Imported through Vitest so the TypeScript sources load without a build.
    const module = (await import(join(MIGRATIONS_DIR, file))) as Record<string, MigrationClass>;
    classes.push(...Object.values(module));
  }

  return classes;
}

/** A standalone DataSource on `database` with the given migrations. */
export function migrationDataSource(database: string, migrations: MigrationClass[]): DataSource {
  const env = databaseEnv(database);

  return new DataSource({
    ...(dataSourceOptions as PostgresConnectionOptions),
    host: env.DB_HOST,
    port: Number(env.DB_PORT),
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database,
    migrations,
    logging: false,
  });
}
