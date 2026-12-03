// Shared by the Playwright config, the server launchers and the fixtures (plain ESM so node
// can run the launchers without a TypeScript loader).

/** Any database on a Postgres 18 server; the suite creates and owns `hrms_e2e` on it. */
export const SERVER_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres';
export const DATABASE = 'hrms_e2e';
export const API_PORT = Number(process.env.E2E_API_PORT ?? 3100);
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4180);
export const BASE_URL = `http://127.0.0.1:${WEB_PORT}`;
/** Fictional demo password (seed-demo) — never a real credential. */
export const PASSWORD = 'E2e-demo-password-1';

export function databaseUrl(database = DATABASE) {
  const url = new URL(SERVER_URL);
  url.pathname = `/${database}`;
  return url.toString();
}
