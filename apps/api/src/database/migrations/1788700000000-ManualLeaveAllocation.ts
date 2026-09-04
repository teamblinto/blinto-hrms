import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * An allowance an administrator sets by hand for one employee and one leave type.
 *
 * Everything else in this table is derived from a rule: a granted type's allowance is the
 * leave type's own figure, an earned type's is whatever the accrual credited. Neither can
 * express "this person gets twenty days", which is a real thing an organisation decides --
 * a negotiated contract, a long-service allowance, somebody kept on different terms.
 *
 * Nullable, and that is the point. `NULL` means no figure has been set and the rule applies;
 * a number means somebody decided. A `NOT NULL DEFAULT 0` column could not tell those apart,
 * which is exactly the confusion that made `allocated_days` -- zero because nothing had
 * accrued into it -- silently replace a five-day allowance and report minus one day left.
 * Here zero is available as a real answer: an allowance of no days.
 *
 * Deliberately not `allocated_days`. That column belongs to the accrual, which rewrites it on
 * every pass and would erase anything set by hand.
 */
export class ManualLeaveAllocation1788700000000 implements MigrationInterface {
  name = 'ManualLeaveAllocation1788700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_balances" ADD "manual_allocated_days" numeric(5,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balances" ADD CONSTRAINT "chk_leave_balance_manual_allocated" CHECK ("manual_allocated_days" IS NULL OR "manual_allocated_days" >= 0)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_balances" DROP CONSTRAINT "chk_leave_balance_manual_allocated"`,
    );
    await queryRunner.query(`ALTER TABLE "leave_balances" DROP COLUMN "manual_allocated_days"`);
  }
}
