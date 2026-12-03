import type { MigrationInterface, QueryRunner } from 'typeorm';

const TZ = `COALESCE((SELECT timezone FROM organization_settings LIMIT 1), 'Asia/Dhaka')`;

/** SPEC §2.2 T9: leave requests to the V2 state machine and V2 columns. */
export class V2LeaveRequests1796194069087 implements MigrationInterface {
  name = 'V2LeaveRequests1796194069087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [foreign]: { n: number }[] = await queryRunner.query(`
      SELECT count(*)::int AS n FROM leave_requests r
        JOIN leave_types t ON t.id = r.charged_leave_type_id
       WHERE upper(t.code) NOT IN ('ANNUAL','CASUAL','SICK')`);
    if ((foreign?.n ?? 0) > 0) {
      throw new Error(
        `${String(foreign?.n)} leave request(s) are charged to a type other than ANNUAL, CASUAL or SICK.`,
      );
    }

    // 1–2. Status and urgency to varchar. V1 had no manager step: PENDING waits at the final step.
    await queryRunner.query(`ALTER TABLE leave_requests ALTER COLUMN status DROP DEFAULT`);
    await queryRunner.query(`
      ALTER TABLE leave_requests ALTER COLUMN status TYPE varchar(20) USING (CASE status::text
        WHEN 'PENDING' THEN 'PENDING_FINAL' WHEN 'CANCELLED' THEN 'WITHDRAWN' ELSE status::text END)`);
    await queryRunner.query(`
      ALTER TABLE leave_requests ADD CONSTRAINT chk_leave_requests_status CHECK (status IN
        ('DRAFT','PENDING_MANAGER','PENDING_FINAL','APPROVED','REJECTED','WITHDRAWN'))`);
    await queryRunner.query(`ALTER TABLE leave_requests ALTER COLUMN urgency DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE leave_requests ALTER COLUMN urgency TYPE varchar(10) USING urgency::text`,
    );
    await queryRunner.query(
      `ALTER TABLE leave_requests ALTER COLUMN urgency SET DEFAULT 'REGULAR'`,
    );
    await queryRunner.query(`
      ALTER TABLE leave_requests ADD CONSTRAINT chk_leave_requests_urgency
        CHECK (urgency IN ('REGULAR','EMERGENCY','SICKNESS'))`);

    // 3. New columns.
    await queryRunner.query(`
      ALTER TABLE leave_requests
        ADD COLUMN IF NOT EXISTS leave_type varchar(20),
        ADD COLUMN IF NOT EXISTS half varchar(2),
        ADD COLUMN IF NOT EXISTS handover text,
        ADD COLUMN IF NOT EXISTS attachment_file_id uuid CONSTRAINT fk_lr_attachment REFERENCES files(id),
        ADD COLUMN IF NOT EXISTS certificate_file_id uuid CONSTRAINT fk_lr_certificate REFERENCES files(id),
        ADD COLUMN IF NOT EXISTS applied_on date,
        ADD COLUMN IF NOT EXISTS manager_id uuid CONSTRAINT fk_lr_manager REFERENCES users(id),
        ADD COLUMN IF NOT EXISTS manager_decision varchar(10)
          CONSTRAINT chk_leave_requests_manager_decision CHECK (manager_decision IN ('APPROVED','REJECTED')),
        ADD COLUMN IF NOT EXISTS manager_decided_at timestamptz,
        ADD COLUMN IF NOT EXISTS manager_note varchar(500),
        ADD COLUMN IF NOT EXISTS final_by_id uuid CONSTRAINT fk_lr_final_by REFERENCES users(id),
        ADD COLUMN IF NOT EXISTS final_at timestamptz,
        ADD COLUMN IF NOT EXISTS final_note varchar(500),
        ADD COLUMN IF NOT EXISTS review_state varchar(10)
          CONSTRAINT chk_leave_requests_review_state CHECK (review_state IN ('REQUESTED','KEPT','REOPENED')),
        ADD COLUMN IF NOT EXISTS rules_version_id uuid CONSTRAINT fk_lr_rules_version REFERENCES leave_rule_versions(id),
        ADD COLUMN IF NOT EXISTS excused_by_id uuid CONSTRAINT fk_lr_excused_by REFERENCES users(id),
        ADD COLUMN IF NOT EXISTS excused_at timestamptz,
        ADD COLUMN IF NOT EXISTS excused_reason text,
        ADD COLUMN IF NOT EXISTS excused_evidence_file_id uuid CONSTRAINT fk_lr_excused_evidence REFERENCES files(id),
        ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz`);

    // 4. The type whose balance was charged.
    await queryRunner.query(`
      UPDATE leave_requests r SET leave_type = upper(t.code)
        FROM leave_types t WHERE t.id = r.charged_leave_type_id`);

    // 5. Half days (Casual only).
    const [badHalf]: { n: number }[] = await queryRunner.query(`
      SELECT count(*)::int AS n FROM leave_requests
       WHERE duration_type = 'HALF_DAY' AND leave_type <> 'CASUAL'`);
    if ((badHalf?.n ?? 0) > 0) {
      throw new Error(`${String(badHalf?.n)} half-day leave request(s) are not Casual leave.`);
    }
    await queryRunner.query(`
      UPDATE leave_requests SET half = CASE half_day_period
          WHEN 'FIRST_HALF' THEN 'AM' WHEN 'SECOND_HALF' THEN 'PM' END
       WHERE duration_type = 'HALF_DAY'`);

    // 6–10.
    await queryRunner.query(`
      UPDATE leave_requests SET applied_on = (COALESCE(applied_at, created_at) AT TIME ZONE ${TZ})::date
       WHERE status <> 'DRAFT'`);
    await queryRunner.query(`
      UPDATE leave_requests SET final_by_id = reviewed_by_id, final_at = reviewed_at, final_note = review_comment
       WHERE status IN ('APPROVED','REJECTED')`);
    await queryRunner.query(`
      UPDATE leave_requests SET withdrawn_at = COALESCE(cancelled_at, updated_at)
       WHERE status = 'WITHDRAWN'`);
    await queryRunner.query(`
      UPDATE leave_requests SET rules_version_id = (SELECT id FROM leave_rule_versions WHERE version = 1)
       WHERE status IN ('APPROVED','REJECTED')`);
    await queryRunner.query(`
      UPDATE leave_requests
         SET excused_at = updated_at,
             excused_reason = 'Exempt from the leave policy in the previous system.'
       WHERE policy_exempt`);

    // 11. One draft per person: keep the newest.
    await queryRunner.query(`
      UPDATE leave_requests SET status = 'WITHDRAWN', withdrawn_at = now()
       WHERE id IN (SELECT id FROM (
               SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY created_at DESC, id DESC) AS n
                 FROM leave_requests WHERE status = 'DRAFT') d
              WHERE d.n > 1)`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_leave_requests_one_draft ON leave_requests (user_id)
        WHERE status = 'DRAFT'`);

    // 12. Relax V1 columns, V2 checks and indexes.
    await queryRunner.query(`
      ALTER TABLE leave_requests
        ALTER COLUMN leave_type_id DROP NOT NULL,
        ALTER COLUMN charged_leave_type_id DROP NOT NULL,
        DROP CONSTRAINT IF EXISTS chk_leave_request_half_day,
        ALTER COLUMN leave_type SET NOT NULL,
        ADD CONSTRAINT chk_leave_requests_leave_type CHECK (leave_type IN
          ('ANNUAL','CASUAL','SICK','MATERNITY','PATERNITY','BEREAVEMENT','WEDDING','UNPAID')),
        ADD CONSTRAINT chk_leave_requests_half CHECK (half IS NULL OR
          (half IN ('AM','PM') AND start_date = end_date AND leave_type = 'CASUAL'))`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS ix_leave_requests_user_start ON leave_requests (user_id, start_date)`,
    );
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS ix_leave_requests_approved_range ON leave_requests (start_date, end_date)
        WHERE status = 'APPROVED'`);
  }

  /**
   * Rehearsal only. Lossy: PENDING_MANAGER/PENDING_FINAL → PENDING, WITHDRAWN → CANCELLED,
   * SICKNESS → EMERGENCY; rows created by V2 (no V1 type ids) make the NOT NULL restore fail.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS ix_leave_requests_approved_range`);
    await queryRunner.query(`DROP INDEX IF EXISTS ix_leave_requests_user_start`);
    await queryRunner.query(`DROP INDEX IF EXISTS uq_leave_requests_one_draft`);
    await queryRunner.query(`
      ALTER TABLE leave_requests
        DROP CONSTRAINT IF EXISTS chk_leave_requests_half,
        DROP CONSTRAINT IF EXISTS chk_leave_requests_leave_type,
        DROP CONSTRAINT IF EXISTS chk_leave_requests_urgency,
        DROP CONSTRAINT IF EXISTS chk_leave_requests_status,
        DROP COLUMN IF EXISTS withdrawn_at,
        DROP COLUMN IF EXISTS excused_evidence_file_id,
        DROP COLUMN IF EXISTS excused_reason,
        DROP COLUMN IF EXISTS excused_at,
        DROP COLUMN IF EXISTS excused_by_id,
        DROP COLUMN IF EXISTS rules_version_id,
        DROP COLUMN IF EXISTS review_state,
        DROP COLUMN IF EXISTS final_note,
        DROP COLUMN IF EXISTS final_at,
        DROP COLUMN IF EXISTS final_by_id,
        DROP COLUMN IF EXISTS manager_note,
        DROP COLUMN IF EXISTS manager_decided_at,
        DROP COLUMN IF EXISTS manager_decision,
        DROP COLUMN IF EXISTS manager_id,
        DROP COLUMN IF EXISTS applied_on,
        DROP COLUMN IF EXISTS certificate_file_id,
        DROP COLUMN IF EXISTS attachment_file_id,
        DROP COLUMN IF EXISTS handover,
        DROP COLUMN IF EXISTS half,
        DROP COLUMN IF EXISTS leave_type`);
    await queryRunner.query(`
      ALTER TABLE leave_requests
        ALTER COLUMN leave_type_id SET NOT NULL,
        ALTER COLUMN charged_leave_type_id SET NOT NULL,
        ADD CONSTRAINT chk_leave_request_half_day CHECK (
          ((duration_type)::text = 'FULL_DAY' AND half_day_period IS NULL) OR
          ((duration_type)::text = 'HALF_DAY' AND (half_day_period)::text IN ('FIRST_HALF','SECOND_HALF')
            AND start_date = end_date))`);

    await queryRunner.query(`ALTER TABLE leave_requests ALTER COLUMN urgency DROP DEFAULT`);
    await queryRunner.query(`
      ALTER TABLE leave_requests ALTER COLUMN urgency TYPE leave_urgency_enum
        USING (CASE urgency WHEN 'SICKNESS' THEN 'EMERGENCY' ELSE urgency END)::leave_urgency_enum`);
    await queryRunner.query(
      `ALTER TABLE leave_requests ALTER COLUMN urgency SET DEFAULT 'REGULAR'::leave_urgency_enum`,
    );
    await queryRunner.query(`
      ALTER TABLE leave_requests ALTER COLUMN status TYPE leave_request_status_enum
        USING (CASE status WHEN 'PENDING_MANAGER' THEN 'PENDING' WHEN 'PENDING_FINAL' THEN 'PENDING'
                           WHEN 'WITHDRAWN' THEN 'CANCELLED' ELSE status END)::leave_request_status_enum`);
    await queryRunner.query(
      `ALTER TABLE leave_requests ALTER COLUMN status SET DEFAULT 'DRAFT'::leave_request_status_enum`,
    );
  }
}
