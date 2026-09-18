import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Leave filed before the notice policy existed is exempt from the leave score.
 *
 * The policy is for future requests. Nobody filing leave in August was told how much notice
 * it needed or that a manager would be asked about a handover, so scoring those months would
 * deduct for rules that were not yet in force -- and every employee would open the new card
 * to a figure below 100 for something they could not have done differently.
 *
 * Recorded per row rather than as a cutoff date, because "filed before the policy" is a
 * fact about each request that this migration is the one moment able to state: every row
 * that exists as it runs predates the policy, and every row written afterwards does not.
 */
export class LeavePolicyExemptsEarlierRequests1789600000000 implements MigrationInterface {
  name = 'LeavePolicyExemptsEarlierRequests1789600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "policy_exempt" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`UPDATE "leave_requests" SET "policy_exempt" = true`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "leave_requests" DROP COLUMN "policy_exempt"`);
  }
}
