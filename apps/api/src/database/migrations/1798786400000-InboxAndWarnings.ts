import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * UPDATE-2027-01 parts 2 and 3: announcements in the Inbox, messages that can go back to unread,
 * and attendance warnings with every step kept.
 */
export class InboxAndWarnings1798786400000 implements MigrationInterface {
  name = 'InboxAndWarnings1798786400000';

  public async up(q: QueryRunner): Promise<void> {
    // Older messages start as read, so "unread" has to be stored too.
    await q.query(
      `ALTER TABLE notification_reads ADD COLUMN is_read boolean NOT NULL DEFAULT true`,
    );
    await q.query(`
      CREATE TABLE announcements_v2 (
        id uuid CONSTRAINT pk_announcements_v2 PRIMARY KEY DEFAULT gen_random_uuid(),
        title varchar(120) NOT NULL,
        body varchar(2000) NOT NULL,
        category varchar(12) NOT NULL DEFAULT 'GENERAL'
          CONSTRAINT chk_av2_category CHECK (category IN ('GENERAL','POLICY','IT','EVENT')),
        department_id uuid CONSTRAINT fk_av2_department REFERENCES departments(id) ON DELETE SET NULL,
        publish_at timestamptz NOT NULL DEFAULT now(),
        created_by_id uuid CONSTRAINT fk_av2_created_by REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        removed_at timestamptz
      )`);
    await q.query(`CREATE INDEX ix_announcements_v2_publish ON announcements_v2 (publish_at DESC)`);
    await q.query(`
      CREATE TABLE attendance_warnings (
        id uuid CONSTRAINT pk_attendance_warnings PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL CONSTRAINT fk_aw_user REFERENCES users(id) ON DELETE CASCADE,
        month varchar(7) NOT NULL CONSTRAINT chk_aw_month CHECK (month ~ '^[0-9]{4}-[0-9]{2}$'),
        late_days int NOT NULL CONSTRAINT chk_aw_late_days CHECK (late_days > 0),
        status varchar(10) NOT NULL DEFAULT 'ISSUED'
          CONSTRAINT chk_aw_status CHECK (status IN ('ISSUED','EXPLAINED','CONFIRMED','WITHDRAWN')),
        issued_on date NOT NULL,
        decided_on date,
        acknowledged_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    // One warning at a time.
    await q.query(`
      CREATE UNIQUE INDEX uq_attendance_warnings_open ON attendance_warnings (user_id)
        WHERE status IN ('ISSUED','EXPLAINED')`);
    await q.query(
      `CREATE INDEX ix_attendance_warnings_user ON attendance_warnings (user_id, month)`,
    );
    await q.query(`
      CREATE TABLE attendance_warning_events (
        id uuid CONSTRAINT pk_attendance_warning_events PRIMARY KEY DEFAULT gen_random_uuid(),
        warning_id uuid NOT NULL
          CONSTRAINT fk_awe_warning REFERENCES attendance_warnings(id) ON DELETE CASCADE,
        kind varchar(10) NOT NULL
          CONSTRAINT chk_awe_kind CHECK (kind IN ('ISSUED','RESPONDED','CONFIRMED','WITHDRAWN','READ')),
        text varchar(1000) NOT NULL DEFAULT '',
        by_id uuid CONSTRAINT fk_awe_by REFERENCES users(id) ON DELETE SET NULL,
        at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX ix_awe_warning ON attendance_warning_events (warning_id, at)`);
    // Which category a line of the leave rules log is about, so only people who can use it see it.
    await q.query(`ALTER TABLE leave_rule_changes ADD COLUMN category_code varchar(20)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE leave_rule_changes DROP COLUMN category_code`);
    await q.query(`DROP TABLE attendance_warning_events`);
    await q.query(`DROP TABLE attendance_warnings`);
    await q.query(`DROP TABLE announcements_v2`);
    await q.query(`DELETE FROM notification_reads WHERE NOT is_read`);
    await q.query(`ALTER TABLE notification_reads DROP COLUMN is_read`);
  }
}
