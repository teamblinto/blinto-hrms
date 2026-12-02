import type { MigrationInterface, QueryRunner } from 'typeorm';

/** SPEC §2.2 T7: stored monthly awards. No backfill (months before go-live are not closed). */
export class V2MonthlyAwards1796194067087 implements MigrationInterface {
  name = 'V2MonthlyAwards1796194067087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS monthly_awards (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id uuid NOT NULL CONSTRAINT fk_ma_user REFERENCES users(id),
        month char(7) NOT NULL CONSTRAINT chk_ma_month CHECK (month ~ '^\\d{4}-(0[1-9]|1[0-2])$'),
        award varchar(20) NOT NULL
          CONSTRAINT chk_ma_award CHECK (award IN ('PERFECT_ATTENDANT','TIME_CHAMPION','NONE')),
        late_count smallint NOT NULL,
        late_limit smallint NOT NULL,
        working_days smallint NOT NULL,
        days_attended smallint NOT NULL,
        closed_at timestamptz NOT NULL,
        CONSTRAINT uq_monthly_awards_user_month UNIQUE (user_id, month)
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS monthly_awards`);
  }
}
