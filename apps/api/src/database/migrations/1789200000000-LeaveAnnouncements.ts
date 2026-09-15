import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The leave group is told about each day of leave, once.
 *
 * The summary it replaces was claimed once per calendar date in `telegram_digest_deliveries`
 * and sent inside a five-minute window at the shift start. Two consequences, both of which
 * looked like "the notification did not arrive": a restart or a slow query anywhere in those
 * five minutes lost the whole day silently, and leave approved after the window had closed
 * was never announced at all, because the day was already spoken for.
 *
 * Claiming per person per day instead is what lets a pass run as often as it likes: a leave
 * approved at eleven is announced at the next pass, the two mornings after it are announced
 * on their own mornings, and nothing is ever announced twice.
 *
 * The old table stays. It is the clock-in feed's as well, and dropping rows that record what
 * was already sent would only invite re-sending it.
 */
export class LeaveAnnouncements1789200000000 implements MigrationInterface {
  name = 'LeaveAnnouncements1789200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "leave_announcements" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "leave_request_id" uuid NOT NULL,
        "leave_date" date NOT NULL,
        "sent_at" TIMESTAMP WITH TIME ZONE,
        "external_message_id" character varying(32),
        "failure_reason" character varying(300),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_leave_announcements_request_date" UNIQUE ("leave_request_id", "leave_date"),
        CONSTRAINT "PK_leave_announcements" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_leave_announcements_date" ON "leave_announcements" ("leave_date")`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_announcements" ADD CONSTRAINT "FK_leave_announcements_request" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    /*
     * Everything already past is treated as announced.
     *
     * Without this the first pass after deploying would announce every approved leave day
     * still in the table -- months of them, in one message. Only dates strictly before today
     * are claimed: today's leave has genuinely not been announced yet under the new scheme,
     * and announcing it this morning is the correct first act.
     */
    await queryRunner.query(
      `INSERT INTO "leave_announcements" ("leave_request_id", "leave_date", "sent_at")
       SELECT DISTINCT d."leave_request_id", d."leave_date", now()
       FROM "leave_request_days" d
       WHERE d."leave_date" < CURRENT_DATE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_announcements" DROP CONSTRAINT "FK_leave_announcements_request"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_leave_announcements_date"`);
    await queryRunner.query(`DROP TABLE "leave_announcements"`);
  }
}
