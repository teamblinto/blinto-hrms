import type { MigrationInterface, QueryRunner } from 'typeorm';

const TZ = `COALESCE((SELECT timezone FROM organization_settings LIMIT 1), 'Asia/Dhaka')`;

/** SPEC §2.2 T1: role/status to varchar + CHECK, V2 person columns and their backfills. */
export class V2UsersAndRoles1796194061087 implements MigrationInterface {
  name = 'V2UsersAndRoles1796194061087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1–2. Enums → varchar + CHECK (identity mapping).
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN role DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE users ALTER COLUMN role TYPE varchar(20) USING role::text`,
    );
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN role SET DEFAULT 'EMPLOYEE'`);
    await queryRunner.query(
      `ALTER TABLE users ADD CONSTRAINT chk_users_role CHECK (role IN ('EMPLOYEE','HR','ADMIN','OWNER'))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_users_single_owner ON users (role) WHERE role = 'OWNER'`,
    );
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN status DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE users ALTER COLUMN status TYPE varchar(20) USING status::text`,
    );
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN status SET DEFAULT 'ACTIVE'`);
    await queryRunner.query(
      `ALTER TABLE users ADD CONSTRAINT chk_users_status CHECK (status IN ('ACTIVE','SUSPENDED','PENDING'))`,
    );

    // 3. New columns.
    await queryRunner.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS is_system_account boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS employment_type varchar(12),
        ADD COLUMN IF NOT EXISTS employment_type_since date,
        ADD COLUMN IF NOT EXISTS trial_ends_on date,
        ADD COLUMN IF NOT EXISTS job_title varchar(150),
        ADD COLUMN IF NOT EXISTS avatar_file_id uuid`);

    // Originals of the two in-place backfills below (4, 10), so down() can put them back
    // exactly. Dropped by down(); harmless after go-live.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS migration_t1_users_original (
        user_id uuid PRIMARY KEY,
        joined_on_backfilled boolean NOT NULL,
        email varchar NOT NULL)`);
    await queryRunner.query(`
      INSERT INTO migration_t1_users_original (user_id, joined_on_backfilled, email)
      SELECT id, joined_on IS NULL, email FROM users WHERE joined_on IS NULL OR email <> lower(email)
      ON CONFLICT (user_id) DO NOTHING`);

    // 4. joined_on.
    await queryRunner.query(
      `UPDATE users SET joined_on = (created_at AT TIME ZONE ${TZ})::date WHERE joined_on IS NULL`,
    );
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN joined_on SET NOT NULL`);

    // 5. employment_type from the V1 employee type name (SPEC §2.3). A name outside the map
    // needs a human decision, so it stops the migration instead of becoming FULL_TIME.
    await queryRunner.query(`
      DO $$
      DECLARE unmapped text;
      BEGIN
        SELECT string_agg(DISTINCT et.name, ', ') INTO unmapped
          FROM users u JOIN employee_types et ON et.id = u.employee_type_id
         WHERE lower(regexp_replace(et.name, '[^a-z]', '', 'gi')) NOT IN
               ('fulltime', 'probation', 'intern', 'internship', 'contractual', 'contract', 'parttime');
        IF unmapped IS NOT NULL THEN
          RAISE EXCEPTION 'V1 employee type(s) not in the SPEC 2.3 map: %', unmapped;
        END IF;
      END $$`);
    await queryRunner.query(`
      UPDATE users u SET employment_type = CASE lower(regexp_replace(et.name, '[^a-z]', '', 'gi'))
          WHEN 'probation' THEN 'PROBATION'
          WHEN 'intern' THEN 'INTERN'
          WHEN 'internship' THEN 'INTERN'
          ELSE 'FULL_TIME' END
        FROM employee_types et WHERE et.id = u.employee_type_id`);
    await queryRunner.query(
      `UPDATE users SET employment_type = 'FULL_TIME' WHERE employment_type IS NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE users
        ALTER COLUMN employment_type SET NOT NULL,
        ALTER COLUMN employment_type SET DEFAULT 'FULL_TIME',
        ADD CONSTRAINT chk_users_employment_type
          CHECK (employment_type IN ('FULL_TIME','PROBATION','INTERN'))`);

    // 6. employment_type_since.
    await queryRunner.query(
      `UPDATE users SET employment_type_since = COALESCE(employment_period_start_date, joined_on)`,
    );
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN employment_type_since SET NOT NULL`);

    // 7. trial_ends_on.
    await queryRunner.query(`
      UPDATE users SET trial_ends_on = CASE WHEN employment_type <> 'FULL_TIME'
        THEN COALESCE(employment_period_end_date,
                      (employment_type_since + interval '3 months' - interval '1 day')::date) END`);
    await queryRunner.query(`
      ALTER TABLE users ADD CONSTRAINT chk_users_trial_ends_on
        CHECK (employment_type = 'FULL_TIME' OR trial_ends_on IS NOT NULL)`);

    // 8. job_title from designations.
    await queryRunner.query(
      `UPDATE users u SET job_title = d.name FROM designations d WHERE d.id = u.designation_id`,
    );

    // 9. employee_code for rows without one, in creation order.
    await queryRunner.query(`
      WITH ordered AS (
        SELECT id, row_number() OVER (ORDER BY created_at, id) AS n
          FROM users WHERE employee_code IS NULL
      ), coded AS (
        SELECT id, nextval('employee_code_seq') AS value FROM ordered ORDER BY n
      )
      UPDATE users u
         SET employee_code = COALESCE((SELECT employee_code_prefix FROM organization_settings LIMIT 1), 'BLT')
                             || '-' || lpad(c.value::text, 4, '0')
        FROM coded c WHERE c.id = u.id`);
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN employee_code SET NOT NULL`);

    // 10. Case-insensitive email uniqueness (fails loudly on duplicates).
    await queryRunner.query(`UPDATE users SET email = lower(email) WHERE email <> lower(email)`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (lower(email))`,
    );

    // 11.
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS ix_users_active ON users (status, is_system_account)`,
    );
  }

  /**
   * Rehearsal only. Lossy: OWNER becomes ADMIN; backfilled employee codes stay. Backfilled
   * joined_on values and lower-cased emails are put back from migration_t1_users_original.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS ix_users_active`);
    await queryRunner.query(`DROP INDEX IF EXISTS uq_users_email_lower`);
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN employee_code DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN joined_on DROP NOT NULL`);
    await queryRunner.query(`
      UPDATE users u
         SET joined_on = CASE WHEN o.joined_on_backfilled THEN NULL ELSE u.joined_on END,
             email = o.email
        FROM migration_t1_users_original o WHERE o.user_id = u.id`);
    await queryRunner.query(`DROP TABLE IF EXISTS migration_t1_users_original`);
    await queryRunner.query(`
      ALTER TABLE users
        DROP CONSTRAINT IF EXISTS chk_users_trial_ends_on,
        DROP CONSTRAINT IF EXISTS chk_users_employment_type,
        DROP COLUMN IF EXISTS avatar_file_id,
        DROP COLUMN IF EXISTS job_title,
        DROP COLUMN IF EXISTS trial_ends_on,
        DROP COLUMN IF EXISTS employment_type_since,
        DROP COLUMN IF EXISTS employment_type,
        DROP COLUMN IF EXISTS is_system_account`);

    await queryRunner.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_status`);
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN status DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE users ALTER COLUMN status TYPE users_status_enum USING status::users_status_enum`,
    );
    await queryRunner.query(
      `ALTER TABLE users ALTER COLUMN status SET DEFAULT 'ACTIVE'::users_status_enum`,
    );

    await queryRunner.query(`DROP INDEX IF EXISTS uq_users_single_owner`);
    await queryRunner.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_role`);
    await queryRunner.query(`UPDATE users SET role = 'ADMIN' WHERE role = 'OWNER'`);
    await queryRunner.query(`ALTER TABLE users ALTER COLUMN role DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE users ALTER COLUMN role TYPE users_role_enum USING role::users_role_enum`,
    );
    await queryRunner.query(
      `ALTER TABLE users ALTER COLUMN role SET DEFAULT 'EMPLOYEE'::users_role_enum`,
    );
  }
}
