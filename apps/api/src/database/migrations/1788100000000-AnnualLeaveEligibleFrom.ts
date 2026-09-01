import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One date per employee that says when their annual leave starts counting.
 *
 * Until now this was derived on every pass from the employee's *current* type: probation
 * counted from the period end, everything else from the joining date. That reads correctly
 * until somebody changes type, and then it is wrong in the one direction that matters --
 * moving an intern to Full-Time made the rule "count from the joining date" apply, granting
 * a year of annual leave for months the internship carried none.
 *
 * Derivation cannot fix that, because the answer depends on employment that has already
 * ended and the row no longer describes. So it is stored, moved forward at each transition,
 * and never recomputed from scratch.
 *
 * Backfilled from what the current type implies, which is right for every existing row: none
 * of them has changed type yet.
 */
export class AnnualLeaveEligibleFrom1788100000000 implements MigrationInterface {
  name = 'AnnualLeaveEligibleFrom1788100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "annual_leave_eligible_from" date`);

    /*
     * Every employee gets a period end, including permanent staff, where it is the joining
     * date. One field that is always populated is what makes the conversion case work: when
     * an intern becomes full-time, the date their internship ended is already there to be
     * kept, rather than having to be reconstructed from a duration nobody stored.
     */
    await queryRunner.query(
      `UPDATE "users" SET "employment_period_start_date" = "joined_on" WHERE "employment_period_start_date" IS NULL AND "joined_on" IS NOT NULL`,
    );
    await queryRunner.query(
      `UPDATE "users" SET "employment_period_end_date" = "joined_on" WHERE "employment_period_end_date" IS NULL AND "joined_on" IS NOT NULL`,
    );

    // Eligible from the end of the period, which for permanent staff is the joining date.
    // Types that carry no annual leave at all are left null: an intern is not eligible from
    // any date, which is different from being eligible from today.
    await queryRunner.query(
      `UPDATE "users" u SET "annual_leave_eligible_from" = u."employment_period_end_date"
       FROM "employee_types" t
       WHERE t."id" = u."employee_type_id" AND t."annual_leave_eligible" = true`,
    );
    await queryRunner.query(
      `UPDATE "users" SET "annual_leave_eligible_from" = "employment_period_end_date"
       WHERE "employee_type_id" IS NULL AND "annual_leave_eligible_from" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "annual_leave_eligible_from"`);
  }
}
