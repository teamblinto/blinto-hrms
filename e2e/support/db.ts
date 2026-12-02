import { randomBytes } from 'node:crypto';

import pg from 'pg';

import { databaseUrl } from './env.mjs';

/**
 * Direct access to the E2E database for per-test fixtures: fictional people with fresh,
 * unique names (so journeys never share records and the per-email login limit never trips),
 * and cross-worker locks for the two org-wide settings (office time, leave rules).
 */
let pool: pg.Pool | undefined;
const db = (): pg.Pool => (pool ??= new pg.Pool({ connectionString: databaseUrl(), max: 4 }));

export type Role = 'EMPLOYEE' | 'HR' | 'ADMIN' | 'OWNER';
export type EmploymentType = 'FULL_TIME' | 'PROBATION' | 'INTERN';

export interface Person {
  id: string;
  email: string;
  first: string;
  last: string;
  fullName: string;
  role: Role;
}

/** A short unique, letters-only tag (names in the UI are plain words). */
export const tag = (): string =>
  Array.from(randomBytes(6), (b) => String.fromCharCode(97 + (b % 26))).join('');

const today = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());

export async function department(name: string): Promise<string> {
  const { rows } = await db().query<{ id: string }>(
    'INSERT INTO departments (name) VALUES ($1) RETURNING id',
    [name],
  );
  return rows[0]!.id;
}

export async function setLead(departmentId: string, userId: string | null): Promise<void> {
  await db().query('UPDATE departments SET lead_user_id = $2 WHERE id = $1', [
    departmentId,
    userId,
  ]);
}

export interface PersonInput {
  first: string;
  role?: Role;
  departmentId?: string | null;
  type?: EmploymentType;
  joinedDaysAgo?: number;
  mustChangePassword?: boolean;
}

/** A signable person (the demo password) with a unique last name and email. */
export async function person(input: PersonInput): Promise<Person> {
  const last = tag().replace(/^./, (c) => c.toUpperCase());
  const role = input.role ?? 'EMPLOYEE';
  const type = input.type ?? 'FULL_TIME';
  const email = `${input.first.toLowerCase()}.${last.toLowerCase()}@example.test`;
  const { rows } = await db().query<{ id: string }>(
    `INSERT INTO users (employee_code, email, first_name, last_name, role, employment_type,
       employment_type_since, trial_ends_on, joined_on, department_id, job_title, password_hash,
       must_change_password)
     SELECT 'BLT-' || lpad(nextval('employee_code_seq')::text, 4, '0'), $1, $2, $3, $4,
       $5::varchar, $6::date - $7::int,
       CASE WHEN $5::varchar = 'FULL_TIME' THEN NULL ELSE $6::date + 60 END,
       $6::date - $7::int, $8, 'Team member', password_hash, $9
     FROM users WHERE email = 'hr.person@example.test'
     RETURNING id`,
    [
      email,
      input.first,
      last,
      role,
      type,
      today(),
      input.joinedDaysAgo ?? 400,
      input.departmentId ?? null,
      input.mustChangePassword ?? false,
    ],
  );
  return {
    id: rows[0]!.id,
    email,
    first: input.first,
    last,
    fullName: `${input.first} ${last}`,
    role,
  };
}

/** A fresh department with a lead and one member (the lead's team). */
export async function team(): Promise<{
  departmentId: string;
  name: string;
  lead: Person;
  member: Person;
}> {
  const name = `Team ${tag()}`;
  const departmentId = await department(name);
  const lead = await person({ first: 'Lead', departmentId });
  const member = await person({ first: 'Member', departmentId });
  await setLead(departmentId, lead.id);
  return { departmentId, name, lead, member };
}

/** An approved one-day Annual leave (as if decided earlier). */
export async function approvedLeave(userId: string, date: string): Promise<void> {
  await db().query(
    `INSERT INTO leave_requests (user_id, leave_type, leave_year, start_date, end_date,
       requested_days, urgency, reason, status, applied_on)
     VALUES ($1, 'ANNUAL', $3, $2::date, $2::date, 1, 'REGULAR', 'Holiday', 'APPROVED', $2::date - 30)`,
    [userId, date, Number(date.slice(0, 4))],
  );
}

/** A cross-worker mutex (Postgres advisory lock) for journeys that change org-wide settings. */
export async function exclusive<T>(key: number, fn: () => Promise<T>): Promise<T> {
  const client = await db().connect();
  try {
    await client.query('SELECT pg_advisory_lock(424200, $1)', [key]);
    return await fn();
  } finally {
    await client.query('SELECT pg_advisory_unlock(424200, $1)', [key]);
    client.release();
  }
}
export const LOCK = { OFFICE_TIME: 1, LEAVE_RULES: 2, DEPARTMENT_LEADS: 3 } as const;

export async function query<R extends pg.QueryResultRow>(sql: string, params: unknown[] = []) {
  return (await db().query<R>(sql, params)).rows;
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
