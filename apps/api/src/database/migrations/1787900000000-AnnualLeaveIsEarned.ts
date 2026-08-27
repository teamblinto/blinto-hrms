import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Makes Annual Leave an earned type, because that is what it is.
 *
 * The previous migration added the *capability* to earn and left every type granted, so that
 * merging could not change anybody's entitlement. That was the wrong default here: annual
 * leave at Blinto is earned leave, and leaving it switched off meant the only editable number
 * on the Settings panel was still a flat allocation -- exactly the thing earning replaces.
 *
 * Eighteen office working days per earned day is the figure from the Labour Act, and it stays
 * editable: HR changes the rate from Settings, and raising it only slows what has not been
 * earned yet.
 *
 * Guarded on `accrual_working_days IS NULL` so a deployment where somebody has already set a
 * rate by hand keeps theirs. `default_days` is deliberately left alone: nothing reads it while
 * a type earns, so zeroing it would gain nothing and would make this migration irreversible --
 * and if earning is ever switched off, the previous allocation is what should come back rather
 * than zero.
 */
export class AnnualLeaveIsEarned1787900000000 implements MigrationInterface {
  name = 'AnnualLeaveIsEarned1787900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "leave_types" SET "accrual_working_days" = 18 WHERE "code" = 'ANNUAL' AND "accrual_working_days" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Returns Annual Leave to a flat grant. `default_days` was never touched, so whatever
    // allocation it had before earning was switched on is still there.
    await queryRunner.query(
      `UPDATE "leave_types" SET "accrual_working_days" = NULL WHERE "code" = 'ANNUAL'`,
    );
  }
}
