import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The leave notice policy, auto-approval, the handover, and the manager's proposed changes.
 *
 * Three things arrive together because they are one feature: a request that obeys its type's
 * notice rule approves itself and goes to the manager to oversee rather than to decide; one
 * that does not still goes to the manager for a decision and costs the employee ten points on
 * their leave score. The handover and the proposal are the two things the manager can then do
 * about leave nobody had to approve.
 *
 * The seeded bands are Blinto's own, and every existing type keeps the old behaviour unless
 * it is named here: `NEVER` sends the request to a manager, which is exactly what happened
 * before this migration. Compensatory and maternity leave therefore carry on unchanged.
 */
export class LeavePolicyAndScore1789500000000 implements MigrationInterface {
  name = 'LeavePolicyAndScore1789500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "leave_auto_approval_enum" AS ENUM('ALWAYS', 'BY_NOTICE', 'NEVER')`,
    );
    await queryRunner.query(
      `CREATE TYPE "leave_policy_verdict_enum" AS ENUM('IN_POLICY', 'OUT_OF_POLICY', 'NOT_ASSESSED')`,
    );

    await queryRunner.query(
      `ALTER TABLE "leave_types" ADD "auto_approval" "leave_auto_approval_enum" NOT NULL DEFAULT 'NEVER'`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_types" ADD "policy_tiers" jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_types" ADD "requires_handover" boolean NOT NULL DEFAULT true`,
    );

    /*
     * Sick leave is an emergency: it approves itself whenever it is filed, and nobody can
     * hand over work they did not know they would be missing.
     */
    await queryRunner.query(
      `UPDATE "leave_types" SET "auto_approval" = 'ALWAYS', "requires_handover" = false WHERE "code" = 'SICK'`,
    );

    // One casual day needs three days' notice, two or three need ten, and four at a time is
    // past every band -- which is how "no more than three at a time" is said without a
    // separate maximum.
    await queryRunner.query(
      `UPDATE "leave_types" SET "auto_approval" = 'BY_NOTICE', "policy_tiers" = '[{"upToDays":1,"noticeDays":3},{"upToDays":3,"noticeDays":10}]'::jsonb WHERE "code" = 'CASUAL'`,
    );

    // Annual leave: up to five working days at a time, twenty-one days ahead.
    await queryRunner.query(
      `UPDATE "leave_types" SET "auto_approval" = 'BY_NOTICE', "policy_tiers" = '[{"upToDays":5,"noticeDays":21}]'::jsonb WHERE "code" = 'ANNUAL'`,
    );

    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "policy_verdict" "leave_policy_verdict_enum" NOT NULL DEFAULT 'NOT_ASSESSED'`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "out_of_policy_reason" character varying(200)`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "auto_approved" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "handover_done" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "handover_marked_by_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "handover_marked_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "proposed_start_date" date`);
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "proposed_end_date" date`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "proposed_note" character varying(200)`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "proposed_by_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "proposed_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "proposal_decided_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "proposal_accepted" boolean`);

    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_leave_request_handover_marked_by" FOREIGN KEY ("handover_marked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_leave_request_proposed_by" FOREIGN KEY ("proposed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    /*
     * Leave already approved before this existed is left with its handover unanswered, which
     * is what it is: nobody was asked. It costs those months ten points a leave until a
     * manager answers, and a manager can answer a past leave at any time -- which is the
     * honest position rather than inventing a handover nobody performed.
     */
    await queryRunner.query(
      `CREATE INDEX "idx_leave_request_proposal" ON "leave_requests" ("proposed_at", "proposal_decided_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "idx_leave_request_proposal"`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_leave_request_proposed_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_leave_request_handover_marked_by"`,
    );

    for (const column of [
      'proposal_accepted',
      'proposal_decided_at',
      'proposed_at',
      'proposed_by_id',
      'proposed_note',
      'proposed_end_date',
      'proposed_start_date',
      'handover_marked_at',
      'handover_marked_by_id',
      'handover_done',
      'auto_approved',
      'out_of_policy_reason',
      'policy_verdict',
    ]) {
      await queryRunner.query(`ALTER TABLE "leave_requests" DROP COLUMN "${column}"`);
    }

    for (const column of ['requires_handover', 'policy_tiers', 'auto_approval']) {
      await queryRunner.query(`ALTER TABLE "leave_types" DROP COLUMN "${column}"`);
    }

    await queryRunner.query(`DROP TYPE "leave_policy_verdict_enum"`);
    await queryRunner.query(`DROP TYPE "leave_auto_approval_enum"`);
  }
}
