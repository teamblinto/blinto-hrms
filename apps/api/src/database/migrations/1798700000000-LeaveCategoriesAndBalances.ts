import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UPDATE-2027-01 parts 1 and 5: leave types become categories HR edits, one person's allocated
 * days can change, changes can wait for a date, and the line manager confirms the handover.
 *
 * Yearly days move from the rules to the categories with the values in use, so no balance
 * changes. The new rules version drops "days without approval" (all leave needs approval now)
 * and asks for a medical certificate from 3 sick days. Requests already decided keep the rules
 * version they were decided under.
 */
export class LeaveCategoriesAndBalances1798700000000 implements MigrationInterface {
  name = 'LeaveCategoriesAndBalances1798700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE leave_categories (
        code varchar(20) CONSTRAINT pk_leave_categories PRIMARY KEY,
        name varchar(30) NOT NULL,
        days numeric(5,1) NOT NULL CONSTRAINT chk_leave_categories_days CHECK (days >= 0 AND days <= 365),
        per varchar(5) NOT NULL CONSTRAINT chk_leave_categories_per CHECK (per IN ('YEAR','EVENT')),
        count varchar(4) NOT NULL CONSTRAINT chk_leave_categories_count CHECK (count IN ('WORK','ALL')),
        employment_types text[] NOT NULL,
        months_of_service int NOT NULL DEFAULT 0
          CONSTRAINT chk_leave_categories_months CHECK (months_of_service BETWEEN 0 AND 120),
        assigned_only boolean NOT NULL DEFAULT false,
        core boolean NOT NULL DEFAULT false,
        active boolean NOT NULL DEFAULT true,
        position int NOT NULL,
        created_by_id uuid CONSTRAINT fk_lc_created_by REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX uq_leave_categories_name ON leave_categories (lower(name))`);
    await q.query(`
      WITH r AS (SELECT rules FROM leave_rule_versions ORDER BY version DESC LIMIT 1)
      INSERT INTO leave_categories
        (code, name, days, per, count, employment_types, assigned_only, core, position)
      SELECT v.code, v.name, v.days, v.per, v.count, '{FULL_TIME}', v.assigned_only, v.core, v.position
        FROM r, LATERAL (VALUES
          ('ANNUAL', 'Annual', COALESCE((r.rules->'entitlement'->>'ANNUAL')::numeric, 14), 'YEAR', 'WORK', false, true, 1),
          ('CASUAL', 'Casual', COALESCE((r.rules->'entitlement'->>'CASUAL')::numeric, 10), 'YEAR', 'WORK', false, true, 2),
          ('SICK', 'Sick', COALESCE((r.rules->'entitlement'->>'SICK')::numeric, 14), 'YEAR', 'WORK', false, true, 3),
          ('MATERNITY', 'Maternity', 120, 'EVENT', 'ALL', true, false, 4),
          ('PATERNITY', 'Paternity', 7, 'EVENT', 'WORK', true, false, 5),
          ('WEDDING', 'Wedding', 3, 'EVENT', 'WORK', false, false, 6),
          ('BEREAVEMENT', 'Bereavement', 3, 'EVENT', 'WORK', false, false, 7)
        ) AS v (code, name, days, per, count, assigned_only, core, position)`);

    await q.query(`
      CREATE TABLE leave_category_members (
        category_code varchar(20) NOT NULL
          CONSTRAINT fk_lcm_category REFERENCES leave_categories(code) ON DELETE CASCADE,
        user_id uuid NOT NULL CONSTRAINT fk_lcm_user REFERENCES users(id) ON DELETE CASCADE,
        added_by_id uuid CONSTRAINT fk_lcm_added_by REFERENCES users(id) ON DELETE SET NULL,
        added_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_leave_category_members PRIMARY KEY (category_code, user_id)
      )`);
    // Every time HR gives or takes a category, for the person's Inbox.
    await q.query(`
      CREATE TABLE leave_category_member_changes (
        id uuid CONSTRAINT pk_leave_category_member_changes PRIMARY KEY DEFAULT uuid_generate_v4(),
        category_code varchar(20) NOT NULL
          CONSTRAINT fk_lcmc_category REFERENCES leave_categories(code) ON DELETE CASCADE,
        user_id uuid NOT NULL CONSTRAINT fk_lcmc_user REFERENCES users(id) ON DELETE CASCADE,
        added boolean NOT NULL,
        changed_by_id uuid CONSTRAINT fk_lcmc_changed_by REFERENCES users(id) ON DELETE SET NULL,
        changed_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX ix_lcmc_user ON leave_category_member_changes (user_id, changed_at)`,
    );

    await q.query(`
      CREATE TABLE leave_balance_adjustments (
        id uuid CONSTRAINT pk_leave_balance_adjustments PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id uuid NOT NULL CONSTRAINT fk_lba_user REFERENCES users(id) ON DELETE CASCADE,
        category_code varchar(20) NOT NULL CONSTRAINT fk_lba_category REFERENCES leave_categories(code),
        before_days numeric(5,1) NOT NULL,
        after_days numeric(5,1) NOT NULL,
        starts_on date NOT NULL,
        employment_type varchar(12) NOT NULL
          CONSTRAINT chk_lba_employment_type CHECK (employment_type IN ('FULL_TIME','PROBATION','INTERN')),
        reason varchar(500) NOT NULL,
        changed_by_id uuid CONSTRAINT fk_lba_changed_by REFERENCES users(id) ON DELETE SET NULL,
        changed_at timestamptz NOT NULL DEFAULT now(),
        removed_by_id uuid CONSTRAINT fk_lba_removed_by REFERENCES users(id) ON DELETE SET NULL,
        removed_at timestamptz,
        CONSTRAINT chk_lba_days CHECK (
          before_days BETWEEN 0 AND 365 AND after_days BETWEEN 0 AND 365 AND before_days <> after_days)
      )`);
    await q.query(`CREATE INDEX ix_lba_user ON leave_balance_adjustments (user_id)`);

    await q.query(`
      CREATE TABLE leave_scheduled_changes (
        id uuid CONSTRAINT pk_leave_scheduled_changes PRIMARY KEY DEFAULT uuid_generate_v4(),
        kind varchar(10) NOT NULL CONSTRAINT chk_lsc_kind CHECK (kind IN ('RULES','CATEGORY')),
        payload jsonb NOT NULL,
        text varchar(1000) NOT NULL,
        employment_type varchar(12),
        starts_on date NOT NULL,
        set_by_id uuid CONSTRAINT fk_lsc_set_by REFERENCES users(id) ON DELETE SET NULL,
        set_at timestamptz NOT NULL DEFAULT now(),
        applied_at timestamptz,
        removed_at timestamptz
      )`);
    await q.query(`
      CREATE INDEX ix_lsc_waiting ON leave_scheduled_changes (starts_on)
        WHERE applied_at IS NULL AND removed_at IS NULL`);

    // The type is a category code or leave without pay; HR adds categories, so no fixed list.
    await q.query(
      `ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS chk_leave_requests_leave_type`,
    );
    await q.query(`
      ALTER TABLE leave_requests ADD CONSTRAINT chk_leave_requests_leave_type
        CHECK (leave_type ~ '^[A-Z][A-Z0-9_]{0,19}$')`);
    await q.query(`ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS chk_leave_requests_half`);
    await q.query(`
      ALTER TABLE leave_requests ADD CONSTRAINT chk_leave_requests_half CHECK (
        half IS NULL
        OR (half IN ('AM','PM') AND start_date = end_date AND leave_type IN ('CASUAL','SICK')))`);
    await q.query(`
      ALTER TABLE leave_requests
        ADD COLUMN handover_confirmed_by_id uuid
          CONSTRAINT fk_lr_handover_confirmed_by REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN handover_confirmed_at timestamptz`);

    await q.query(`
      WITH latest AS (
        SELECT version, rules, notes FROM leave_rule_versions ORDER BY version DESC LIMIT 1
      ), published AS (
        INSERT INTO leave_rule_versions (version, rules, notes)
        SELECT version + 1, jsonb_set(rules - 'sickFree' - 'entitlement', '{sickCert}', '3'), notes
          FROM latest
        RETURNING id
      )
      INSERT INTO leave_rule_changes (version_id, rule, before_text, after_text, is_note, changed_at)
      SELECT published.id, c.rule, c.before_text, c.after_text, false, now() + c.n * interval '1 millisecond'
        FROM published, latest, LATERAL (VALUES
          (1, 'Sick leave: medical certificate needed from', latest.rules->>'sickCert', '3'),
          (2, 'Sick leave: days in a row without approval', latest.rules->>'sickFree', '0')
        ) AS c (n, rule, before_text, after_text)
       WHERE c.before_text IS DISTINCT FROM c.after_text AND c.before_text IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Going back is refused when it would lose something: a request in a category V2 did not have.
    const [extra] = (await q.query(`
      SELECT count(*)::int AS n FROM leave_requests
       WHERE leave_type NOT IN ('ANNUAL','CASUAL','SICK','MATERNITY','PATERNITY','BEREAVEMENT','WEDDING','UNPAID')
          OR (half IS NOT NULL AND leave_type = 'SICK')`)) as { n: number }[];
    if (extra?.n) {
      throw new Error(
        `${String(extra.n)} leave requests use a new category or half day sick leave. Restore the pre-migration dump instead.`,
      );
    }
    const [published] = (await q.query(`
      SELECT id, version FROM leave_rule_versions
       WHERE created_by_id IS NULL AND version > 1 ORDER BY version DESC LIMIT 1`)) as {
      id: string;
      version: number;
    }[];
    if (published) {
      await q.query(
        `UPDATE leave_requests SET rules_version_id =
           (SELECT id FROM leave_rule_versions WHERE version < $2 ORDER BY version DESC LIMIT 1)
          WHERE rules_version_id = $1`,
        [published.id, published.version],
      );
      await q.query(`DELETE FROM leave_rule_changes WHERE version_id = $1`, [published.id]);
      await q.query(`DELETE FROM leave_rule_versions WHERE id = $1`, [published.id]);
    }
    await q.query(`
      ALTER TABLE leave_requests
        DROP COLUMN IF EXISTS handover_confirmed_by_id, DROP COLUMN IF EXISTS handover_confirmed_at`);
    await q.query(`ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS chk_leave_requests_half`);
    await q.query(`
      ALTER TABLE leave_requests ADD CONSTRAINT chk_leave_requests_half CHECK (
        half IS NULL
        OR (half IN ('AM','PM') AND start_date = end_date AND leave_type = 'CASUAL'))`);
    await q.query(
      `ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS chk_leave_requests_leave_type`,
    );
    await q.query(`
      ALTER TABLE leave_requests ADD CONSTRAINT chk_leave_requests_leave_type CHECK (leave_type IN
        ('ANNUAL','CASUAL','SICK','MATERNITY','PATERNITY','BEREAVEMENT','WEDDING','UNPAID'))`);
    await q.query(`DROP TABLE IF EXISTS leave_scheduled_changes`);
    await q.query(`DROP TABLE IF EXISTS leave_balance_adjustments`);
    await q.query(`DROP TABLE IF EXISTS leave_category_member_changes`);
    await q.query(`DROP TABLE IF EXISTS leave_category_members`);
    await q.query(`DROP TABLE IF EXISTS leave_categories`);
  }
}
