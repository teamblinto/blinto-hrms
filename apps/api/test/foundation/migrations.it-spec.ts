import type { DataSource } from 'typeorm';

import {
  dropDatabase,
  LAST_V1_MIGRATION,
  migrationClasses,
  migrationDataSource,
  quoteIdent,
  randomDatabaseName,
  withAdminClient,
} from '../support/db';

/*
 * SPEC §2: run T1–T11 on a V1-shaped database (the 38 V1 migrations plus a small fictional
 * dataset), assert every backfill of §2.2/§2.3, then revert back to the last V1 migration.
 */

const ID = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const U = {
  admin: ID(1),
  hr: ID(2),
  intern: ID(3),
  suspended: ID(4),
  pending: ID(5),
  partTime: ID(6),
};
const T = { full: ID(11), probation: ID(12), intern: ID(13), contract: ID(14), part: ID(15) };
const L = { annual: ID(21), casual: ID(22), sick: ID(23) };
const R = (n: number): string => ID(100 + n);
const A = (n: number): string => ID(200 + n);

const V1_FIXTURE = `
  INSERT INTO organization_settings (organization_name, timezone, employee_code_prefix)
    VALUES ('Fictional Org', 'Asia/Dhaka', 'BLT');
  INSERT INTO employee_types (id, name) VALUES
    ('${T.full}', 'Full-Time'), ('${T.probation}', 'Probation'), ('${T.intern}', 'Intern'),
    ('${T.contract}', 'Contractual'), ('${T.part}', 'Part-Time');
  INSERT INTO designations (id, name) VALUES ('${ID(31)}', 'Software Engineer');
  INSERT INTO departments (id, name) VALUES ('${ID(41)}', 'Engineering');
  SELECT setval('employee_code_seq', 6);
  INSERT INTO users (id, employee_code, email, first_name, last_name, role, status, joined_on,
                     employee_type_id, designation_id, department_id, employment_period_start_date,
                     employment_period_end_date, created_at, employee_id) VALUES
    ('${U.admin}', 'BLT-0001', 'Admin.One@Example.Test', 'Admin', 'One', 'ADMIN', 'ACTIVE', '2024-01-01',
       '${T.full}', '${ID(31)}', '${ID(41)}', NULL, NULL, '2024-01-01T03:00:00Z', 'HR-001'),
    ('${U.hr}', 'BLT-0002', 'hr.two@example.test', 'Hr', 'Two', 'HR', 'ACTIVE', '2026-09-01',
       '${T.probation}', NULL, '${ID(41)}', '2026-09-01', '2026-11-30', '2026-09-01T03:00:00Z', NULL),
    ('${U.intern}', 'BLT-0003', 'intern.three@example.test', 'Intern', 'Three', 'EMPLOYEE', 'ACTIVE',
       '2026-10-15', '${T.intern}', NULL, NULL, NULL, NULL, '2026-10-15T03:00:00Z', NULL),
    ('${U.suspended}', 'BLT-0004', 'former.four@example.test', 'Former', 'Four', 'EMPLOYEE', 'SUSPENDED',
       '2025-02-01', '${T.contract}', NULL, NULL, NULL, NULL, '2025-02-01T03:00:00Z', NULL),
    ('${U.pending}', NULL, 'pending.five@example.test', 'Pending', 'Five', 'EMPLOYEE', 'PENDING',
       NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-20T20:00:00Z', NULL),
    ('${U.partTime}', NULL, 'part.six@example.test', 'Part', 'Six', 'EMPLOYEE', 'ACTIVE',
       '2026-11-25', '${T.part}', NULL, NULL, NULL, NULL, '2026-11-25T03:00:00Z', NULL);
  INSERT INTO teams (id, name, lead_user_id) VALUES ('${ID(51)}', 'Alpha', '${U.admin}');
  UPDATE users SET team_id = '${ID(51)}', manager_user_id = '${U.admin}' WHERE id = '${U.suspended}';

  INSERT INTO leave_types (id, code, name, default_days, accrual_working_days, probation_default_days) VALUES
    ('${L.annual}', 'ANNUAL', 'Annual', 0, 18, NULL), ('${L.casual}', 'CASUAL', 'Casual', 10, NULL, NULL),
    ('${L.sick}', 'SICK', 'Sick', 5, NULL, 3);
  INSERT INTO leave_requests (id, user_id, leave_type_id, charged_leave_type_id, leave_year, start_date,
      end_date, requested_days, reason, status, urgency, applied_at, reviewed_by_id, reviewed_at,
      review_comment, cancelled_at, policy_exempt, duration_type, half_day_period, created_at, updated_at) VALUES
    ('${R(1)}', '${U.admin}', '${L.annual}', '${L.annual}', 2026, '2026-11-09', '2026-11-10', 2, 'Trip',
       'APPROVED', 'REGULAR', '2026-10-01T20:00:00Z', '${U.hr}', '2026-10-02T05:00:00Z', 'Enjoy',
       NULL, false, 'FULL_DAY', NULL, '2026-10-01T19:00:00Z', '2026-10-02T05:00:00Z'),
    ('${R(2)}', '${U.hr}', '${L.casual}', '${L.casual}', 2026, '2026-12-03', '2026-12-03', 0.5, 'Errand',
       'PENDING', 'REGULAR', '2026-11-30T04:00:00Z', NULL, NULL, NULL,
       NULL, false, 'HALF_DAY', 'FIRST_HALF', '2026-11-30T04:00:00Z', '2026-11-30T04:00:00Z'),
    ('${R(3)}', '${U.intern}', '${L.sick}', '${L.sick}', 2026, '2026-11-02', '2026-11-02', 1, 'Flu',
       'REJECTED', 'EMERGENCY', '2026-11-02T03:00:00Z', '${U.admin}', '2026-11-02T06:00:00Z', 'No note',
       NULL, false, 'FULL_DAY', NULL, '2026-11-02T03:00:00Z', '2026-11-02T06:00:00Z'),
    ('${R(4)}', '${U.admin}', '${L.casual}', '${L.casual}', 2026, '2026-11-20', '2026-11-20', 1, 'Plans',
       'CANCELLED', 'REGULAR', '2026-11-10T03:00:00Z', NULL, NULL, NULL,
       '2026-11-12T03:00:00Z', false, 'FULL_DAY', NULL, '2026-11-10T03:00:00Z', '2026-11-12T03:00:00Z'),
    ('${R(5)}', '${U.hr}', '${L.annual}', '${L.annual}', 2026, '2026-12-20', '2026-12-21', 2, 'Older draft',
       'DRAFT', 'REGULAR', NULL, NULL, NULL, NULL,
       NULL, false, 'FULL_DAY', NULL, '2026-11-01T03:00:00Z', '2026-11-01T03:00:00Z'),
    ('${R(6)}', '${U.hr}', '${L.annual}', '${L.annual}', 2026, '2026-12-22', '2026-12-23', 2, 'Newer draft',
       'DRAFT', 'REGULAR', NULL, NULL, NULL, NULL,
       NULL, false, 'FULL_DAY', NULL, '2026-11-15T03:00:00Z', '2026-11-15T03:00:00Z'),
    ('${R(7)}', '${U.intern}', '${L.casual}', '${L.casual}', 2026, '2026-11-05', '2026-11-05', 0.5, 'Exempt',
       'APPROVED', 'REGULAR', '2026-11-04T03:00:00Z', '${U.hr}', '2026-11-04T05:00:00Z', NULL,
       NULL, true, 'HALF_DAY', 'SECOND_HALF', '2026-11-04T03:00:00Z', '2026-11-04T07:00:00Z'),
    ('${R(8)}', '${U.admin}', '${L.annual}', '${L.annual}', 2026, '2026-12-28', '2026-12-28', 1, 'Pending',
       'PENDING', 'EMERGENCY', '2026-12-01T03:00:00Z', NULL, NULL, NULL,
       NULL, false, 'FULL_DAY', NULL, '2026-12-01T03:00:00Z', '2026-12-01T03:00:00Z');

  INSERT INTO attendance_policies (id, name, is_default) VALUES
    ('${ID(61)}', 'Standard', true), ('${ID(62)}', 'Other', false);
  INSERT INTO attendance_policy_versions (id, policy_id, version, effective_from, work_start_time,
      work_end_time, on_time_until, buffer_until) VALUES
    ('${ID(71)}', '${ID(61)}', 1, '2026-01-01', '08:30', '17:30', '08:30', '08:45'),
    ('${ID(72)}', '${ID(61)}', 2, '2026-06-01', '09:00', '18:00', '09:00', '09:10'),
    ('${ID(73)}', '${ID(62)}', 1, '2026-01-01', '10:00', '19:00', '10:00', '10:30');
  INSERT INTO attendance_policy_breaks (policy_version_id, name, start_time, end_time, display_order) VALUES
    ('${ID(71)}', 'Tea', '16:00', '16:15', 1), ('${ID(71)}', 'Lunch', '13:00', '14:00', 0);

  INSERT INTO attendance_records (id, user_id, attendance_date, first_clock_in_at, last_clock_out_at,
      attendance_status) VALUES
    ('${A(1)}', '${U.admin}', '2025-12-15', '2025-12-15T03:00:00Z', '2025-12-15T11:00:00Z', 'ON_TIME'),
    ('${A(2)}', '${U.admin}', '2026-11-02', '2026-11-02T02:40:00Z', '2026-11-02T06:00:00Z', 'ON_TIME'),
    ('${A(3)}', '${U.hr}', '2026-11-02', '2026-11-02T03:00:00Z', '2026-11-02T06:00:00Z', 'BUFFER'),
    ('${A(4)}', '${U.intern}', '2026-11-03', NULL, NULL, NULL);
  INSERT INTO attendance_sessions (attendance_record_id, user_id, started_at, ended_at) VALUES
    ('${A(1)}', '${U.admin}', '2025-12-15T03:00:00Z', '2025-12-15T11:00:00Z'),
    ('${A(2)}', '${U.admin}', '2026-11-02T02:40:00Z', '2026-11-02T06:00:00Z'),
    ('${A(2)}', '${U.admin}', '2026-11-02T07:00:00Z', '2026-11-02T11:30:00Z'),
    ('${A(3)}', '${U.hr}', '2026-11-02T03:00:00Z', '2026-11-02T06:00:00Z'),
    ('${A(3)}', '${U.hr}', '2026-11-02T07:00:00Z', NULL);

  INSERT INTO leave_balances (user_id, leave_type_id, leave_year, allocated_days, carried_forward_days,
      opening_used_days, manual_allocated_days) VALUES
    ('${U.admin}', '${L.annual}', 2026, 14, 2, 1, NULL),
    ('${U.admin}', '${L.casual}', 2026, 10, 0, 0, 8),
    ('${U.admin}', '${L.annual}', 2025, 14, 0, 0, NULL);
  INSERT INTO leave_balance_transactions (user_id, leave_type_id, leave_year, transaction_type, amount) VALUES
    ('${U.admin}', '${L.annual}', 2026, 'ADJUSTMENT', 1.5),
    ('${U.admin}', '${L.annual}', 2026, 'ADJUSTMENT', -0.5),
    ('${U.admin}', '${L.annual}', 2026, 'USED', -3);
`;

const COUNTED_TABLES = [
  'users',
  'leave_requests',
  'attendance_records',
  'attendance_sessions',
  'leave_balances',
  'teams',
  'designations',
  'employee_types',
  'api_keys',
];

async function createV1Database(fixture: string): Promise<string> {
  const database = randomDatabaseName('v1');
  await withAdminClient((client) => client.query(`CREATE DATABASE ${quoteIdent(database)}`));

  const v1 = migrationDataSource(database, await migrationClasses(LAST_V1_MIGRATION));
  await v1.initialize();
  try {
    await v1.runMigrations({ transaction: 'each' });
    await v1.query(fixture);
  } finally {
    await v1.destroy();
  }

  return database;
}

async function counts(db: DataSource): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const table of COUNTED_TABLES) {
    const [row] = await db.query<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
    result[table] = row?.n ?? -1;
  }
  return result;
}

// L1: down() must put back the joined_on and email values T1 backfilled.
const USERS_BACKFILLED = `SELECT id, email, joined_on::text AS joined FROM users ORDER BY id`;

const LEAVE_CHECKSUM = `
  SELECT md5(string_agg(id::text || start_date || end_date || requested_days, ',' ORDER BY id)) AS sum
    FROM leave_requests`;

describe('V2 migrations on a V1-shaped database', () => {
  let database: string;
  let db: DataSource;
  let before: Record<string, number>;
  let checksumBefore: string;
  let usersBefore: unknown[];

  beforeAll(async () => {
    database = await createV1Database(V1_FIXTURE);
    db = migrationDataSource(database, await migrationClasses());
    await db.initialize();
    before = await counts(db);
    checksumBefore = (await db.query<{ sum: string }[]>(LEAVE_CHECKSUM))[0]?.sum ?? '';
    usersBefore = await db.query(USERS_BACKFILLED);
    await db.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await db.destroy();
    await dropDatabase(database);
  });

  const one = async <T>(sql: string, params: unknown[] = []): Promise<T> =>
    (await db.query<T[]>(sql, params))[0] as T;

  it('loses no rows and keeps leave request dates and days (V-C1, V-L4)', async () => {
    expect(await counts(db)).toEqual(before);
    expect((await one<{ sum: string }>(LEAVE_CHECKSUM)).sum).toBe(checksumBefore);
  });

  it('T1: users get V2 columns per §2.3', async () => {
    const rows = await db.query<Record<string, unknown>[]>(
      `SELECT id, role, status, employment_type, employment_type_since::text AS since,
              trial_ends_on::text AS trial, job_title, joined_on::text AS joined, employee_code, email,
              is_system_account, employee_id
         FROM users ORDER BY id`,
    );
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

    expect(byId[U.admin]).toMatchObject({
      role: 'ADMIN',
      status: 'ACTIVE',
      employment_type: 'FULL_TIME',
      since: '2024-01-01',
      trial: null,
      job_title: 'Software Engineer',
      email: 'admin.one@example.test',
      is_system_account: false,
      employee_id: 'HR-001',
    });
    expect(byId[U.hr]).toMatchObject({
      role: 'HR',
      employment_type: 'PROBATION',
      since: '2026-09-01',
      trial: '2026-11-30',
    });
    expect(byId[U.intern]).toMatchObject({
      employment_type: 'INTERN',
      since: '2026-10-15',
      trial: '2027-01-14',
    });
    expect(byId[U.suspended]).toMatchObject({ status: 'SUSPENDED', employment_type: 'FULL_TIME' });
    expect(byId[U.pending]).toMatchObject({
      status: 'PENDING',
      employment_type: 'FULL_TIME',
      joined: '2026-11-21', // created 20:00Z = next day in Dhaka
      employee_code: 'BLT-0007',
    });
    expect(byId[U.partTime]).toMatchObject({
      employment_type: 'FULL_TIME',
      employee_code: 'BLT-0008',
    });

    const nulls = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM users WHERE employee_code IS NULL OR joined_on IS NULL
          OR employment_type IS NULL OR employment_type_since IS NULL`,
    );
    expect(nulls.n).toBe(0); // V-U2
  });

  it('T1: enforces one owner, case-insensitive email and the role check', async () => {
    await expect(
      db.query(`UPDATE users SET role = 'MANAGER' WHERE id = $1`, [U.admin]),
    ).rejects.toThrow();
    await db.query(`UPDATE users SET role = 'OWNER' WHERE id = $1`, [U.admin]);
    await expect(
      db.query(`UPDATE users SET role = 'OWNER' WHERE id = $1`, [U.hr]),
    ).rejects.toThrow();
    await expect(
      db.query(`UPDATE users SET email = 'ADMIN.ONE@example.test' WHERE id = $1`, [U.hr]),
    ).rejects.toThrow();
    await db.query(`UPDATE users SET role = 'ADMIN' WHERE id = $1`, [U.admin]);
  });

  it('T5: office time versions from the default policy (BUFFER → grace)', async () => {
    const rows = await db.query<Record<string, unknown>[]>(
      `SELECT effective_from::text AS f, start_minute AS s, end_minute AS e, break_start_minute AS bs,
              break_end_minute AS be, grace_minutes AS g, latest_arrival_minute AS l, monthly_late_limit AS m
         FROM office_time_versions ORDER BY effective_from`,
    );

    expect(rows).toEqual([
      // Moved back from 2026-01-01 so the 2025-12-15 record resolves a version (V-O1).
      { f: '2000-01-01', s: 510, e: 1050, bs: 780, be: 840, g: 15, l: 570, m: 2 },
      { f: '2026-06-01', s: 540, e: 1080, bs: 780, be: 855, g: 10, l: 570, m: 2 },
    ]);
  });

  it('T6: multi-session days become first-in/last-out; open sessions leave no clock-out', async () => {
    const rows = await db.query<
      { id: string; i: Date | null; o: Date | null; si: string; so: string | null }[]
    >(
      `SELECT id, first_clock_in_at AS i, last_clock_out_at AS o, clock_in_source AS si,
              clock_out_source AS so FROM attendance_records ORDER BY id`,
    );
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

    expect(byId[A(2)]?.i?.toISOString()).toBe('2026-11-02T02:40:00.000Z');
    expect(byId[A(2)]?.o?.toISOString()).toBe('2026-11-02T11:30:00.000Z');
    expect(byId[A(2)]).toMatchObject({ si: 'V1', so: 'V1' });
    expect(byId[A(3)]).toMatchObject({ o: null, si: 'V1', so: null });
    expect(byId[A(4)]).toMatchObject({ i: null, o: null, si: 'WEB', so: null });
  });

  it('T9: leave requests follow the status, type, half and decision maps', async () => {
    const rows = await db.query<Record<string, unknown>[]>(
      `SELECT id, status, leave_type, half, urgency, applied_on::text AS applied, final_by_id,
              final_note, withdrawn_at, rules_version_id IS NOT NULL AS has_rules, excused_at IS NOT NULL AS excused,
              excused_reason, leave_type_id IS DISTINCT FROM charged_leave_type_id AS drift
         FROM leave_requests ORDER BY id`,
    );
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

    expect(byId[R(1)]).toMatchObject({
      status: 'APPROVED',
      leave_type: 'ANNUAL',
      applied: '2026-10-02', // 20:00Z = next day in Dhaka
      final_by_id: U.hr,
      final_note: 'Enjoy',
      has_rules: true,
    });
    expect(byId[R(2)]).toMatchObject({ status: 'PENDING_FINAL', leave_type: 'CASUAL', half: 'AM' });
    expect(byId[R(3)]).toMatchObject({ status: 'REJECTED', leave_type: 'SICK', has_rules: true });
    expect(byId[R(4)]).toMatchObject({ status: 'WITHDRAWN' });
    expect((byId[R(4)]?.withdrawn_at as Date).toISOString()).toBe('2026-11-12T03:00:00.000Z');
    expect(byId[R(5)]).toMatchObject({ status: 'WITHDRAWN', applied: null }); // older duplicate draft
    expect(byId[R(6)]).toMatchObject({ status: 'DRAFT', applied: null });
    expect(byId[R(7)]).toMatchObject({
      half: 'PM',
      excused: true,
      excused_reason: 'Exempt from the leave policy in the previous system.',
    });
    expect(byId[R(8)]).toMatchObject({
      status: 'PENDING_FINAL',
      urgency: 'EMERGENCY',
      has_rules: false,
    });
    expect(rows.every((row) => row.drift === false)).toBe(true); // V-L2

    await expect(
      db.query(`UPDATE leave_requests SET status = 'DRAFT' WHERE id = $1`, [R(5)]),
    ).rejects.toThrow(); // one draft per person
  });

  it('T10: 2026 opening balances follow V1 composeBalance for every user and type', async () => {
    const rows = await db.query<Record<string, unknown>[]>(
      `SELECT leave_type, entitled_days::float AS entitled, opening_used_days::float AS used,
              carried_days::float AS carried, source FROM leave_year_balances
        WHERE user_id = $1 AND leave_year = 2026 ORDER BY leave_type`,
      [U.admin],
    );

    expect(rows).toEqual([
      { leave_type: 'ANNUAL', entitled: 17, used: 1, carried: 0, source: 'V1_OPENING' },
      { leave_type: 'CASUAL', entitled: 8, used: 0, carried: 0, source: 'V1_OPENING' },
      { leave_type: 'SICK', entitled: 5, used: 0, carried: 0, source: 'V1_OPENING' },
    ]);
    // No V1 balance row: a granted type still opens at its default (V1 never stored those rows).
    const users = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM users WHERE deleted_at IS NULL`,
    );
    expect((await one<{ n: number }>(`SELECT count(*)::int AS n FROM leave_year_balances`)).n).toBe(
      users.n * 3,
    );
  });

  it('sick leave needs approval: a new rules version that changes only sickFree', async () => {
    const versions: { id: string; version: number; rules: Record<string, unknown> }[] =
      await db.query(`SELECT id, version, rules FROM leave_rule_versions ORDER BY version`);
    expect(versions.map((v) => [v.version, v.rules.sickFree])).toEqual([
      [1, 1],
      [2, 0],
    ]);
    expect(versions[1]?.rules).toEqual({ ...versions[0]?.rules, sickFree: 0 });
    expect(
      await db.query(`SELECT version_id, rule, before_text, after_text FROM leave_rule_changes`),
    ).toEqual([
      {
        version_id: versions[1]?.id,
        rule: 'Sick leave: days in a row without approval',
        before_text: '1',
        after_text: '0',
      },
    ]);
    // A decision made under the new version must not block the revert below.
    await db.query(
      `UPDATE leave_requests SET rules_version_id = $1 WHERE rules_version_id IS NOT NULL`,
      [versions[1]?.id],
    );
  });

  it('T8/T11: rules version 1, event type default, holiday and read-state tables', async () => {
    const rules = await one<{ version: number; rules: { entitlement: { ANNUAL: number } } }>(
      `SELECT version, rules FROM leave_rule_versions ORDER BY version LIMIT 1`,
    );
    expect(rules.version).toBe(1);
    expect(rules.rules.entitlement.ANNUAL).toBe(14);
    await db.query(
      `INSERT INTO holidays (name, holiday_date) VALUES ('Fictional Day', '2026-12-16')`,
    );
    await expect(
      db.query(`INSERT INTO holidays (name, holiday_date) VALUES ('Again', '2026-12-16')`),
    ).rejects.toThrow();
  });

  it('reverts to the last V1 migration', async () => {
    for (let i = 0; i < 12; i += 1) {
      await db.undoLastMigration({ transaction: 'each' });
    }

    const last = await one<{ t: string }>(`SELECT max(timestamp)::text AS t FROM migrations`);
    expect(Number(last.t)).toBe(LAST_V1_MIGRATION);

    const types = await db.query<{ column_name: string; udt_name: string }[]>(
      `SELECT column_name, udt_name FROM information_schema.columns
        WHERE (table_name = 'users' AND column_name IN ('role', 'status'))
           OR (table_name = 'leave_requests' AND column_name IN ('status', 'urgency'))
        ORDER BY table_name, column_name`,
    );
    expect(types.map((row) => row.udt_name)).toEqual([
      'leave_request_status_enum',
      'leave_urgency_enum',
      'users_role_enum',
      'users_status_enum',
    ]);

    const statuses = await db.query<{ s: string; n: number }[]>(
      `SELECT status::text AS s, count(*)::int AS n FROM leave_requests GROUP BY 1 ORDER BY 1`,
    );
    expect(statuses).toEqual([
      { s: 'APPROVED', n: 2 },
      { s: 'CANCELLED', n: 2 }, // lossy: the withdrawn duplicate draft stays cancelled
      { s: 'DRAFT', n: 1 },
      { s: 'PENDING', n: 2 },
      { s: 'REJECTED', n: 1 },
    ]);
    expect(await counts(db)).toEqual(before);
    expect(await db.query(USERS_BACKFILLED)).toEqual(usersBefore);
    expect(
      await db.query(`SELECT to_regclass('migration_t1_users_original') IS NULL AS gone`),
    ).toEqual([{ gone: true }]);
  });
});

describe('V2 migrations refuse data that needs a human decision', () => {
  it('throws on a V1 employee type outside the SPEC 2.3 map', async () => {
    const database = await createV1Database(
      `${V1_FIXTURE}
       UPDATE employee_types SET name = 'Probationary' WHERE id = '${T.probation}';`,
    );
    const db = migrationDataSource(database, await migrationClasses());
    await db.initialize();

    try {
      await expect(db.runMigrations({ transaction: 'each' })).rejects.toThrow(/Probationary/);
    } finally {
      await db.destroy();
      await dropDatabase(database);
    }
  });

  it('throws when V1 attendance absences exist (DECISIONS 10)', async () => {
    const database = await createV1Database(
      `${V1_FIXTURE}
       INSERT INTO attendance_absences (user_id, absence_date, note, marked_by_id)
         VALUES ('${U.admin}', '2026-11-04', 'Fictional', '${U.hr}');`,
    );
    const db = migrationDataSource(database, await migrationClasses());
    await db.initialize();

    try {
      await expect(db.runMigrations({ transaction: 'each' })).rejects.toThrow(
        /attendance_absences/,
      );
    } finally {
      await db.destroy();
      await dropDatabase(database);
    }
  });
});
