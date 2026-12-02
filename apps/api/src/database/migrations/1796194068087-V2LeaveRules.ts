import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Prototype `RULES` (data.js:5-13) in V2 shape. */
const VERSION_1_RULES = {
  entitlement: { ANNUAL: 14, CASUAL: 10, SICK: 14 },
  trial: { PROBATION: 3, INTERN: 3 },
  notice: { ANNUAL: 21, CASUAL: 3, WEDDING: 20 },
  sickFree: 1,
  sickCert: 2,
  maxAnnualAtOnce: 7,
  maxCasualPerMonth: 2,
  maxCasualInRow: 3,
};
const VERSION_1_NOTES = ['Check with your team if someone is already on leave on your dates.'];

/** SPEC §2.2 T8: versioned leave rules and their change log, seeded with version 1. */
export class V2LeaveRules1796194068087 implements MigrationInterface {
  name = 'V2LeaveRules1796194068087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS leave_rule_versions (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        version int NOT NULL CONSTRAINT uq_leave_rule_versions_version UNIQUE,
        rules jsonb NOT NULL,
        notes jsonb NOT NULL,
        created_by_id uuid CONSTRAINT fk_lrv_created_by REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS leave_rule_changes (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        version_id uuid NOT NULL CONSTRAINT fk_lrc_version REFERENCES leave_rule_versions(id),
        rule varchar(80) NOT NULL,
        before_text text NOT NULL,
        after_text text NOT NULL,
        employment_type varchar(12)
          CONSTRAINT chk_lrc_employment_type CHECK (employment_type IN ('FULL_TIME','PROBATION','INTERN')),
        is_note boolean NOT NULL,
        changed_by_id uuid CONSTRAINT fk_lrc_changed_by REFERENCES users(id),
        changed_at timestamptz NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `INSERT INTO leave_rule_versions (version, rules, notes)
       VALUES (1, $1::jsonb, $2::jsonb) ON CONFLICT (version) DO NOTHING`,
      [JSON.stringify(VERSION_1_RULES), JSON.stringify(VERSION_1_NOTES)],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS leave_rule_changes`);
    await queryRunner.query(`DROP TABLE IF EXISTS leave_rule_versions`);
  }
}
