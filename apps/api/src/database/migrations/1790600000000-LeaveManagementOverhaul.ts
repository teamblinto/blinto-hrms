import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mandatory HR approval, half-day leave, the monthly casual-leave cap, and team conflicts.
 *
 * Nothing here rewrites a decision already taken. Requests the policy approved before this
 * migration stay approved, keep `auto_approved = true`, and keep rendering as "approved by
 * policy"; requests still pending stay pending. What changes is the future: from this
 * release every request waits for HR, which is enforced in the service rather than here
 * because `auto_approval` remains the column that decides a request's notice verdict.
 *
 * - **Half days.** `duration_type` and `half_day_period` describe the request, and a half day
 *   is always one date (checked). `charged_leave_type_id` names the balance the days come out
 *   of, which for a half day may differ from the requested type; it is backfilled from
 *   `leave_type_id`, which is exactly what every existing request was charged to, and the
 *   ledger rows already written carry that same type, so no balance moves.
 * - **Monthly cap.** `leave_types.monthly_limit_days`, set to 2 for casual leave.
 * - **Half-day order.** `leave_types.half_day_funding_order`: casual leave pays first, annual
 *   leave second. Only these two types allow half days.
 * - **Teams.** `team_id` snapshots the team a request was filed or decided in, and the three
 *   `capacity_override_*` columns record an HR-authorised exception to the one-approved-per-
 *   team rule. Membership itself is the existing `users.team_id`, already a single column.
 */
export class LeaveManagementOverhaul1790600000000 implements MigrationInterface {
  name = 'LeaveManagementOverhaul1790600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "leave_types" ADD "monthly_limit_days" numeric(4,2)`);
    await queryRunner.query(`ALTER TABLE "leave_types" ADD "half_day_funding_order" integer`);
    await queryRunner.query(
      `ALTER TABLE "leave_types" ADD CONSTRAINT "chk_leave_type_monthly_limit" CHECK ("monthly_limit_days" IS NULL OR "monthly_limit_days" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_types" ADD CONSTRAINT "chk_leave_type_half_day_order" CHECK ("half_day_funding_order" IS NULL OR "half_day_funding_order" > 0)`,
    );

    // Two casual days a calendar month; a half day of casual or annual leave is paid from
    // casual leave first and annual leave second.
    await queryRunner.query(
      `UPDATE "leave_types" SET "monthly_limit_days" = 2, "half_day_funding_order" = 1 WHERE "code" = 'CASUAL'`,
    );
    await queryRunner.query(
      `UPDATE "leave_types" SET "half_day_funding_order" = 2 WHERE "code" = 'ANNUAL'`,
    );

    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "duration_type" character varying(10) NOT NULL DEFAULT 'FULL_DAY'`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "half_day_period" character varying(12)`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "charged_leave_type_id" uuid`);
    await queryRunner.query(
      `UPDATE "leave_requests" SET "charged_leave_type_id" = "leave_type_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ALTER COLUMN "charged_leave_type_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "projected_charged_leave_type_id" uuid`,
    );
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "team_id" uuid`);
    await queryRunner.query(`ALTER TABLE "leave_requests" ADD "capacity_override_by_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "capacity_override_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD "capacity_override_reason" character varying(200)`,
    );

    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "chk_leave_request_half_day" CHECK (("duration_type" = 'FULL_DAY' AND "half_day_period" IS NULL) OR ("duration_type" = 'HALF_DAY' AND "half_day_period" IN ('FIRST_HALF', 'SECOND_HALF') AND "start_date" = "end_date"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "chk_leave_request_capacity_override" CHECK (("capacity_override_at" IS NULL AND "capacity_override_reason" IS NULL) OR ("capacity_override_at" IS NOT NULL AND "capacity_override_reason" IS NOT NULL))`,
    );

    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_46b90034ba525525ab0be5aa209" FOREIGN KEY ("charged_leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_fefbd8cb473b4efd3ea08ce72cd" FOREIGN KEY ("projected_charged_leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_6ec01c645e88fba9d880b21f313" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_255aef51656248300e5cd6d43d3" FOREIGN KEY ("capacity_override_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    // "Active requests touching these dates", which both the team conflict view and the
    // monthly allowance ask, and the per-balance read the balance card makes.
    await queryRunner.query(
      `CREATE INDEX "idx_leave_request_status_dates" ON "leave_requests" ("status", "start_date", "end_date")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_leave_request_charged_type" ON "leave_requests" ("user_id", "charged_leave_type_id", "leave_year")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    /*
     * A half day cannot be represented once these columns are gone: its single day row
     * would read as a whole day charged to the requested type. Refusing is safer than
     * silently turning half days into full ones, so the rollback stops and says so.
     */
    const [{ count }] = (await queryRunner.query(
      `SELECT count(*)::int AS count FROM "leave_requests" WHERE "duration_type" = 'HALF_DAY' OR "charged_leave_type_id" <> "leave_type_id"`,
    )) as [{ count: number }];

    if (count > 0) {
      throw new Error(
        `Cannot revert: ${String(count)} leave request(s) are half days or charged to another leave type. Resolve them first.`,
      );
    }

    await queryRunner.query(`DROP INDEX "public"."idx_leave_request_charged_type"`);
    await queryRunner.query(`DROP INDEX "public"."idx_leave_request_status_dates"`);
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_255aef51656248300e5cd6d43d3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_6ec01c645e88fba9d880b21f313"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_fefbd8cb473b4efd3ea08ce72cd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_46b90034ba525525ab0be5aa209"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "chk_leave_request_capacity_override"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "chk_leave_request_half_day"`,
    );

    for (const column of [
      'capacity_override_reason',
      'capacity_override_at',
      'capacity_override_by_id',
      'team_id',
      'projected_charged_leave_type_id',
      'charged_leave_type_id',
      'half_day_period',
      'duration_type',
    ]) {
      await queryRunner.query(`ALTER TABLE "leave_requests" DROP COLUMN "${column}"`);
    }

    await queryRunner.query(
      `ALTER TABLE "leave_types" DROP CONSTRAINT "chk_leave_type_half_day_order"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_types" DROP CONSTRAINT "chk_leave_type_monthly_limit"`,
    );
    await queryRunner.query(`ALTER TABLE "leave_types" DROP COLUMN "half_day_funding_order"`);
    await queryRunner.query(`ALTER TABLE "leave_types" DROP COLUMN "monthly_limit_days"`);
  }
}
