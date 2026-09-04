import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Two things an organisation adopting this software in the middle of a leave year needs.
 *
 * `opening_used_days` records leave somebody had already taken before any of this existed.
 * It cannot be expressed as leave requests -- there are none, and inventing them would put
 * fabricated rows in the history everybody reads -- and it is not an entitlement adjustment
 * either: those say "you are owed two more days", where this says "you have already had
 * five". Both move the remaining balance, and only one of them is true about the past.
 *
 * `probation_default_days` is the second allocation a leave type can have, for employees
 * still in a qualifying period. Sick leave is the case it exists for: three days on
 * probation or an internship, the full allowance once confirmed. Null means the type makes
 * no distinction, which is every other type.
 *
 * The backfill sets three days for the type coded SICK, which is the figure the
 * organisation has been running on, and leaves every other type alone.
 */
export class OpeningBalanceAndProbationSickLeave1788500000000 implements MigrationInterface {
  name = 'OpeningBalanceAndProbationSickLeave1788500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_balances" ADD "opening_used_days" numeric(5,2) NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balances" ADD CONSTRAINT "chk_leave_balance_opening_used" CHECK ("opening_used_days" >= 0)`,
    );

    await queryRunner.query(`ALTER TABLE "leave_types" ADD "probation_default_days" numeric(5,2)`);
    await queryRunner.query(
      `UPDATE "leave_types" SET "probation_default_days" = 3 WHERE "code" = 'SICK'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "leave_types" DROP COLUMN "probation_default_days"`);
    await queryRunner.query(
      `ALTER TABLE "leave_balances" DROP CONSTRAINT "chk_leave_balance_opening_used"`,
    );
    await queryRunner.query(`ALTER TABLE "leave_balances" DROP COLUMN "opening_used_days"`);
  }
}
