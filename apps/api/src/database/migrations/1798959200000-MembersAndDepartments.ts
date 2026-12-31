import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UPDATE-2027-01 part 6: nickname, offboarding with a last working day, and people who work in
 * more than one department. The main department stays on `users`.
 */
export class MembersAndDepartments1798959200000 implements MigrationInterface {
  name = 'MembersAndDepartments1798959200000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE users
        ADD COLUMN nickname varchar(60),
        ADD COLUMN last_working_day date,
        ADD COLUMN offboard_note varchar(500),
        ADD COLUMN offboarded_at timestamptz,
        ADD COLUMN offboarded_by_id uuid
          CONSTRAINT fk_users_offboarded_by REFERENCES users(id) ON DELETE SET NULL`);
    await q.query(`
      CREATE TABLE user_departments (
        user_id uuid NOT NULL CONSTRAINT fk_ud_user REFERENCES users(id) ON DELETE CASCADE,
        department_id uuid NOT NULL
          CONSTRAINT fk_ud_department REFERENCES departments(id) ON DELETE CASCADE,
        CONSTRAINT pk_user_departments PRIMARY KEY (user_id, department_id)
      )`);
    await q.query(
      `CREATE INDEX ix_user_departments_department ON user_departments (department_id)`,
    );
    // Events can be for department leads only. varchar + CHECK, like the other V2 columns.
    await q.query(`
      ALTER TABLE company_events DROP CONSTRAINT chk_company_event_audience,
        ALTER COLUMN visibility_scope DROP DEFAULT,
        ALTER COLUMN visibility_scope TYPE varchar(10) USING visibility_scope::text,
        ALTER COLUMN visibility_scope SET DEFAULT 'ALL'`);
    await q.query(`
      ALTER TABLE company_events ADD CONSTRAINT chk_company_event_audience CHECK (
        (visibility_scope = 'DEPARTMENT' AND department_id IS NOT NULL)
        OR (visibility_scope IN ('ALL','LEADS') AND department_id IS NULL))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE company_events SET visibility_scope = 'ALL' WHERE visibility_scope = 'LEADS'`,
    );
    await q.query(`
      ALTER TABLE company_events DROP CONSTRAINT chk_company_event_audience,
        ALTER COLUMN visibility_scope DROP DEFAULT,
        ALTER COLUMN visibility_scope TYPE company_events_visibility_scope_enum
          USING visibility_scope::company_events_visibility_scope_enum,
        ALTER COLUMN visibility_scope SET DEFAULT 'ALL'`);
    await q.query(`
      ALTER TABLE company_events ADD CONSTRAINT chk_company_event_audience CHECK (
        (visibility_scope = 'DEPARTMENT' AND department_id IS NOT NULL)
        OR (visibility_scope = 'ALL' AND department_id IS NULL))`);
    await q.query(`DROP TABLE user_departments`);
    await q.query(`
      ALTER TABLE users
        DROP COLUMN offboarded_by_id, DROP COLUMN offboarded_at, DROP COLUMN offboard_note,
        DROP COLUMN last_working_day, DROP COLUMN nickname`);
  }
}
