import type { MigrationInterface, QueryRunner } from 'typeorm';

/** SPEC §2.2 T3: department leads and their change log. Leads are assigned by the cut-over script. */
export class V2DepartmentLeads1796194063087 implements MigrationInterface {
  name = 'V2DepartmentLeads1796194063087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE departments ADD COLUMN IF NOT EXISTS lead_user_id uuid
        CONSTRAINT fk_departments_lead_user REFERENCES users(id) ON DELETE RESTRICT`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_departments_lead ON departments (lead_user_id)
        WHERE lead_user_id IS NOT NULL`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS department_lead_changes (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        department_id uuid NOT NULL CONSTRAINT fk_dlc_department REFERENCES departments(id),
        previous_lead_id uuid CONSTRAINT fk_dlc_previous_lead REFERENCES users(id),
        new_lead_id uuid CONSTRAINT fk_dlc_new_lead REFERENCES users(id),
        changed_by_id uuid CONSTRAINT fk_dlc_changed_by REFERENCES users(id),
        changed_at timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS ix_department_lead_changes_new_lead
        ON department_lead_changes (new_lead_id, changed_at DESC)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS department_lead_changes`);
    await queryRunner.query(`DROP INDEX IF EXISTS uq_departments_lead`);
    await queryRunner.query(`ALTER TABLE departments DROP COLUMN IF EXISTS lead_user_id`);
  }
}
