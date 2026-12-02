// Playwright web server #1: a fresh `hrms_e2e` database (migrations + seed-demo), then the
// built API. Runs from the repository root. Refuses to touch anything but `hrms_e2e`.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

import pg from 'pg';

import { API_PORT, BASE_URL, DATABASE, PASSWORD, SERVER_URL } from './env.mjs';

const admin = new pg.Client({ connectionString: SERVER_URL });
await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${DATABASE}`);
await admin.end();

const server = new URL(SERVER_URL);
const env = {
  ...process.env,
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: String(API_PORT),
  CORS_ORIGINS: BASE_URL,
  LOG_LEVEL: 'warn',
  SWAGGER_ENABLED: 'false',
  DB_HOST: server.hostname,
  DB_PORT: server.port || '5432',
  DB_USERNAME: decodeURIComponent(server.username),
  DB_PASSWORD: decodeURIComponent(server.password),
  DB_DATABASE: DATABASE,
  DB_SYNCHRONIZE: 'false',
  FILES_DRIVER: 'memory',
  JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
  COOKIE_SECURE: 'false',
  // Each browser context sends its own X-Forwarded-For (fixtures), so the per-IP limits apply
  // per test, as they would per person in production; the global limit is not under test here.
  TRUST_PROXY_HOPS: '1',
  THROTTLE_LIMIT: '100000',
  ARGON2_MEMORY_COST: '8192',
  DEMO_PASSWORD: PASSWORD,
};

/** @param {string} script */
const run = (script) => {
  // One string: pnpm is a .cmd shim on Windows, which needs a shell.
  const result = spawnSync(`pnpm --filter @repo/api ${script}`, {
    env,
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run('migration:run');
run('db:seed-demo');

const api = spawn(process.execPath, ['apps/api/dist/main.js'], { env, stdio: 'inherit' });
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
  process.on(signal, () => api.kill(signal));
}
api.on('exit', (code) => process.exit(code ?? 0));
