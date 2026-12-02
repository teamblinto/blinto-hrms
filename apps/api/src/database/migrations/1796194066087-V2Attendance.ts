import type { MigrationInterface, QueryRunner } from 'typeorm';

/** SPEC §2.2 T6: clock sources, multi-session collapse, corrections and exceptions. */
export class V2Attendance1796194066087 implements MigrationInterface {
  name = 'V2Attendance1796194066087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // DECISIONS 10: absences need a human decision; production has none.
    const [absences]: { n: number }[] = await queryRunner.query(
      `SELECT count(*)::int AS n FROM attendance_absences`,
    );
    if ((absences?.n ?? 0) > 0) {
      throw new Error(
        `attendance_absences has ${String(absences?.n)} row(s); convert or archive them before running V2.`,
      );
    }

    await queryRunner.query(`
      ALTER TABLE attendance_records
        ADD COLUMN IF NOT EXISTS clock_in_source varchar(12) NOT NULL DEFAULT 'WEB'
          CONSTRAINT chk_attendance_clock_in_source CHECK (clock_in_source IN ('WEB','CORRECTION','V1')),
        ADD COLUMN IF NOT EXISTS clock_out_source varchar(12)
          CONSTRAINT chk_attendance_clock_out_source CHECK (clock_out_source IN ('WEB','CORRECTION','V1'))`);

    // Multi-session → first-in / last-out; an open session leaves no clock-out (not auto-closed).
    await queryRunner.query(`
      UPDATE attendance_records r
         SET first_clock_in_at = s.first_in,
             last_clock_out_at = CASE WHEN s.has_open THEN NULL ELSE s.last_out END
        FROM (SELECT attendance_record_id, min(started_at) AS first_in, max(ended_at) AS last_out,
                     bool_or(ended_at IS NULL) AS has_open
                FROM attendance_sessions GROUP BY attendance_record_id) s
       WHERE s.attendance_record_id = r.id`);
    await queryRunner.query(
      `UPDATE attendance_records SET clock_in_source = 'V1' WHERE first_clock_in_at IS NOT NULL`,
    );
    await queryRunner.query(
      `UPDATE attendance_records SET clock_out_source = 'V1' WHERE last_clock_out_at IS NOT NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS attendance_corrections (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id uuid NOT NULL CONSTRAINT fk_ac_user REFERENCES users(id),
        attendance_date date NOT NULL,
        kind varchar(10) NOT NULL CONSTRAINT chk_ac_kind CHECK (kind IN ('TIME','EXCEPTION')),
        requested_in_minute smallint,
        requested_out_minute smallint,
        recorded_in_at timestamptz,
        recorded_out_at timestamptz,
        reason varchar(500) NOT NULL,
        evidence_file_id uuid CONSTRAINT fk_ac_evidence REFERENCES files(id),
        status varchar(10) NOT NULL DEFAULT 'PENDING'
          CONSTRAINT chk_ac_status CHECK (status IN ('PENDING','APPROVED','REJECTED')),
        approved_as_exception boolean NOT NULL DEFAULT false,
        decided_by_id uuid CONSTRAINT fk_ac_decided_by REFERENCES users(id),
        decided_at timestamptz,
        decision_note varchar(500),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_attendance_corrections_user_date UNIQUE (user_id, attendance_date),
        CONSTRAINT chk_ac_time_needs_in CHECK (kind <> 'TIME' OR requested_in_minute IS NOT NULL),
        CONSTRAINT chk_ac_out_after_in
          CHECK (requested_out_minute IS NULL OR requested_out_minute > requested_in_minute)
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS ix_attendance_corrections_status ON attendance_corrections (status)`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS attendance_exceptions (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id uuid NOT NULL CONSTRAINT fk_ae_user REFERENCES users(id),
        attendance_date date NOT NULL,
        reason text NOT NULL,
        evidence_file_id uuid CONSTRAINT fk_ae_evidence REFERENCES files(id),
        created_by_id uuid CONSTRAINT fk_ae_created_by REFERENCES users(id),
        correction_id uuid CONSTRAINT fk_ae_correction REFERENCES attendance_corrections(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_attendance_exceptions_user_date UNIQUE (user_id, attendance_date)
      )`);
  }

  /** Rehearsal only. Lossy: the collapsed first-in/last-out values are not restored. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS attendance_exceptions`);
    await queryRunner.query(`DROP TABLE IF EXISTS attendance_corrections`);
    await queryRunner.query(`
      ALTER TABLE attendance_records
        DROP COLUMN IF EXISTS clock_out_source,
        DROP COLUMN IF EXISTS clock_in_source`);
  }
}
