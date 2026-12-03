import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SPEC §2.2 T11: event types, one active holiday per date, notification read state.
 * `audit_logs (entity_type, entity_id)` is already indexed by V1 (InitialSchema), so no new index.
 */
export class V2CalendarAndNotifications1796194071087 implements MigrationInterface {
  name = 'V2CalendarAndNotifications1796194071087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE company_events ADD COLUMN IF NOT EXISTS event_type varchar(20) NOT NULL DEFAULT 'COMPANY'
        CONSTRAINT chk_company_events_event_type
          CHECK (event_type IN ('COMPANY','TEAM','WORK_ANNIVERSARY','TRAINING'))`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_holidays_active_date ON holidays (holiday_date)
        WHERE is_active`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS notification_reads (
        user_id uuid NOT NULL CONSTRAINT fk_nr_user REFERENCES users(id) ON DELETE CASCADE,
        notification_key varchar(200) NOT NULL,
        read_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_notification_reads PRIMARY KEY (user_id, notification_key)
      )`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS ix_notification_reads_read_at ON notification_reads (read_at)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS notification_reads`);
    await queryRunner.query(`DROP INDEX IF EXISTS uq_holidays_active_date`);
    await queryRunner.query(`ALTER TABLE company_events DROP COLUMN IF EXISTS event_type`);
  }
}
