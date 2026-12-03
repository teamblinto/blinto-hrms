import type { MigrationInterface, QueryRunner } from 'typeorm';

const minutes = (column: string): string =>
  `(extract(hour from ${column})::int * 60 + extract(minute from ${column})::int)`;

/** SPEC §2.2 T5: office time versions, backfilled from the V1 default attendance policy. */
export class V2OfficeTime1796194065087 implements MigrationInterface {
  name = 'V2OfficeTime1796194065087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS office_time_versions (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        effective_from date NOT NULL CONSTRAINT uq_office_time_versions_effective_from UNIQUE,
        start_minute smallint NOT NULL,
        end_minute smallint NOT NULL,
        break_start_minute smallint NOT NULL,
        break_end_minute smallint NOT NULL,
        grace_minutes smallint NOT NULL,
        latest_arrival_minute smallint NOT NULL,
        monthly_late_limit smallint NOT NULL,
        created_by_id uuid CONSTRAINT fk_otv_created_by REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_otv_end CHECK (end_minute > start_minute),
        CONSTRAINT chk_otv_break CHECK (break_end_minute > break_start_minute),
        CONSTRAINT chk_otv_grace CHECK (grace_minutes BETWEEN 0 AND 120),
        CONSTRAINT chk_otv_latest CHECK (latest_arrival_minute >= start_minute + grace_minutes
                                         AND latest_arrival_minute < end_minute),
        CONSTRAINT chk_otv_late_limit CHECK (monthly_late_limit BETWEEN 0 AND 31)
      )`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS office_time_changes (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        version_id uuid NOT NULL
          CONSTRAINT fk_otc_version REFERENCES office_time_versions(id) ON DELETE CASCADE,
        setting varchar(60) NOT NULL,
        before_text varchar(60) NOT NULL,
        after_text varchar(60) NOT NULL,
        starts_on date NOT NULL,
        changed_by_id uuid CONSTRAINT fk_otc_changed_by REFERENCES users(id),
        changed_at timestamptz NOT NULL DEFAULT now()
      )`);

    // BUFFER → grace: V1 ON_TIME and BUFFER both count as on time, so buffer_until is the boundary.
    // One version per effective date (the highest V1 version wins a tie).
    await queryRunner.query(`
      INSERT INTO office_time_versions (effective_from, start_minute, end_minute,
        break_start_minute, break_end_minute, grace_minutes, latest_arrival_minute, monthly_late_limit)
      SELECT DISTINCT ON (v.effective_from)
             v.effective_from, t.s, t.e,
             COALESCE(b.bs, 780), COALESCE(b.be, 855), t.g,
             LEAST(GREATEST(570, t.s + t.g), t.e - 1), 2
        FROM attendance_policy_versions v
        JOIN attendance_policies p ON p.id = v.policy_id AND p.is_default
        CROSS JOIN LATERAL (SELECT ${minutes('v.work_start_time')} AS s,
                                   ${minutes('v.work_end_time')} AS e,
                                   GREATEST(0, ${minutes('v.buffer_until')} - ${minutes('v.work_start_time')}) AS g) t
        LEFT JOIN LATERAL (SELECT ${minutes('x.start_time')} AS bs, ${minutes('x.end_time')} AS be
                             FROM attendance_policy_breaks x
                            WHERE x.policy_version_id = v.id
                            ORDER BY x.display_order, x.start_time LIMIT 1) b ON true
       ORDER BY v.effective_from, v.version DESC`);
    await queryRunner.query(`
      INSERT INTO office_time_versions (effective_from, start_minute, end_minute,
        break_start_minute, break_end_minute, grace_minutes, latest_arrival_minute, monthly_late_limit)
      SELECT '2000-01-01', 510, 1020, 780, 855, 15, 570, 2
       WHERE NOT EXISTS (SELECT 1 FROM office_time_versions)`);
    // Every recorded day must resolve a version.
    await queryRunner.query(`
      UPDATE office_time_versions SET effective_from = '2000-01-01'
       WHERE effective_from = (SELECT min(effective_from) FROM office_time_versions)
         AND effective_from > (SELECT COALESCE(min(attendance_date), 'infinity'::date) FROM attendance_records)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS office_time_changes`);
    await queryRunner.query(`DROP TABLE IF EXISTS office_time_versions`);
  }
}
