import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Who each employee reports to, replacing teams as the thing that routes a leave request.
 *
 * A team was a row naming a lead and holding members; this is one column on the person. The
 * difference that matters is not the shape but the flexibility: one manager can hold any
 * number of reports without anybody creating a container for them, and moving somebody is an
 * edit to their own record rather than to two teams.
 *
 * Self-reference is allowed, and is how the organisation records the people nobody sits
 * above: somebody set as their own manager decides their own leave. Every other self-review
 * is still refused, so this is a deliberate appointment rather than a hole.
 *
 * The `teams` table is left exactly where it is. Nothing reads it any more, but the rows are
 * somebody's work and dropping them to tidy up would be a one-way trade for a table that
 * costs nothing to keep.
 */
export class EmployeeManager1789400000000 implements MigrationInterface {
  name = 'EmployeeManager1789400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "manager_user_id" uuid`);
    await queryRunner.query(
      `CREATE INDEX "IDX_users_manager_user_id" ON "users" ("manager_user_id")`,
    );
    /*
     * `SET NULL` rather than cascade or restrict.
     *
     * Offboarding a manager must not take their reports with them, and must not be refused
     * either -- people leave, and the rule already has an answer for a report with no manager:
     * their leave goes to HR until somebody names a replacement.
     */
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_users_manager" FOREIGN KEY ("manager_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    /*
     * Whoever led a team becomes the manager of the people who were in it.
     *
     * Without this, replacing teams with managers would silently send every request back to
     * HR and somebody would have to rebuild the chart by hand. A lead does not become their
     * own manager here: they were routed to HR under teams, and no manager named keeps them
     * exactly there.
     */
    await queryRunner.query(
      `UPDATE "users" u
       SET "manager_user_id" = t."lead_user_id"
       FROM "teams" t
       WHERE u."team_id" = t."id"
         AND t."is_active" = true
         AND t."lead_user_id" IS NOT NULL
         AND t."lead_user_id" <> u."id"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_users_manager"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_users_manager_user_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "manager_user_id"`);
  }
}
