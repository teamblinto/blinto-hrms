import type { MigrationInterface, QueryRunner } from 'typeorm';

/** SPEC §2.2 T4: employment type history. No backfill (V1 kept no history). */
export class V2EmploymentHistory1796194064087 implements MigrationInterface {
  name = 'V2EmploymentHistory1796194064087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS employment_type_changes (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id uuid NOT NULL CONSTRAINT fk_etc_user REFERENCES users(id),
        from_type varchar(12) NOT NULL
          CONSTRAINT chk_etc_from_type CHECK (from_type IN ('FULL_TIME','PROBATION','INTERN')),
        to_type varchar(12) NOT NULL
          CONSTRAINT chk_etc_to_type CHECK (to_type IN ('FULL_TIME','PROBATION','INTERN')),
        previous_since date NOT NULL,
        previous_ends_on date,
        changed_by_id uuid CONSTRAINT fk_etc_changed_by REFERENCES users(id),
        changed_at timestamptz NOT NULL DEFAULT now(),
        effective_on date NOT NULL
      )`);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS ix_employment_type_changes_user
        ON employment_type_changes (user_id, effective_on DESC)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS employment_type_changes`);
  }
}
