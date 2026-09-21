import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A manager's cancellation becomes a question the employee answers.
 *
 * Calling off somebody's approved leave used to happen in one step. It now goes through the
 * same columns as a suggested change of dates -- proposed by, proposed at, decided at,
 * accepted -- and this column says which of the two was asked. `CHANGE` carries dates;
 * `CANCEL` carries none, and the note is the reason. The employee's own cancellation is
 * untouched and still needs nobody's agreement.
 */
export class LeaveCancellationNeedsAgreement1789900000000 implements MigrationInterface {
  name = 'LeaveCancellationNeedsAgreement1789900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "proposal_kind" character varying(10)`,
    );
    // Every proposal on record so far suggested dates; nothing else could be proposed.
    await queryRunner.query(
      `UPDATE "leave_requests" SET "proposal_kind" = 'CHANGE' WHERE "proposed_at" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "leave_requests" DROP COLUMN "proposal_kind"`);
  }
}
