import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cancelling approved leave becomes a request rather than an act.
 *
 * An employee could withdraw leave HR had already approved, on their own, at any point --
 * including a day they had already taken. The days went straight back onto the balance and
 * nobody was asked. This records the ask instead: who wants to cancel, why, and what was
 * decided about it.
 *
 * Deliberately **not** a new value in `leave_request_status_enum`. A leave whose cancellation
 * is awaiting a decision is still approved leave: it still holds its days, still shows on the
 * calendar, still marks the person as away, and still stops the shift reminders. Four
 * separate places outside this module key on `status = 'APPROVED'` to decide those things,
 * and a new status would have had to be threaded through every one of them -- with each
 * omission being a silent bug, such as somebody vanishing from the calendar because they had
 * asked to cancel.
 *
 * So the stored truth stays "approved, with a cancellation pending", and the status a client
 * reads is derived from these columns on the way out. The same choice as the announcement
 * board and the polls, and for the same reason: a state that can be computed cannot fall out
 * of step with the columns it is computed from.
 */
export class LeaveCancellationApproval1788800000000 implements MigrationInterface {
  name = 'LeaveCancellationApproval1788800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "cancellation_requested_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "cancellation_reason" character varying(200)`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "cancellation_reviewed_by_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "cancellation_reviewed_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "cancellation_review_comment" character varying(200)`,
    );

    // The queue reads "asked for, not yet decided", so that pair is what is indexed.
    await queryRunner.query(
      `CREATE INDEX "idx_leave_request_cancellation" ON "leave_requests" ("cancellation_requested_at", "cancellation_reviewed_at")`,
    );

    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_d49cd8f9373b43de428de4e5f99" FOREIGN KEY ("cancellation_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_d49cd8f9373b43de428de4e5f99"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_leave_request_cancellation"`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP COLUMN "cancellation_review_comment"`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" DROP COLUMN "cancellation_reviewed_at"`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP COLUMN "cancellation_reviewed_by_id"`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" DROP COLUMN "cancellation_reason"`);
    await queryRunner.query(`ALTER TABLE "leave_requests" DROP COLUMN "cancellation_requested_at"`);
  }
}
