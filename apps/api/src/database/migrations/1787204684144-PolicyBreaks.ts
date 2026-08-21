import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Scheduled breaks in the working day: lunch, breakfast, tea, prayer.
 *
 * Hand-trimmed from `migration:generate`, which produced 86 statements for this one table.
 * The other 82 were the enum drop-and-recreate churn described in `entities/index.ts` --
 * TypeORM compares enums by its own derived name, so every column with an explicit
 * `enumName` looks absent to it on every generate -- plus a pointless drop and recreate of
 * `idx_notification_category_created`. Those statements rewrite whole columns to no effect.
 * The four below are the actual change.
 *
 * Constraint and index names are the ones TypeORM generated, not names chosen here: it
 * derives them from a hash of table and columns, so inventing prettier ones would make the
 * next `migration:generate` believe they were missing and try to recreate them.
 */
export class PolicyBreaks1787204684144 implements MigrationInterface {
  name = 'PolicyBreaks1787204684144';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "attendance_policy_breaks" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "policy_version_id" uuid NOT NULL, "name" character varying(60) NOT NULL, "start_time" TIME NOT NULL, "end_time" TIME NOT NULL, "display_order" integer NOT NULL DEFAULT '0', CONSTRAINT "chk_policy_break_range" CHECK ("end_time" > "start_time"), CONSTRAINT "PK_e0e4a3cef119dfda2eddec1baff" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f4bce723a2a781d38987f63876" ON "attendance_policy_breaks" ("policy_version_id", "start_time") `,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_policy_breaks" ADD CONSTRAINT "FK_6425affa14a86ad3bf683ba43bf" FOREIGN KEY ("policy_version_id") REFERENCES "attendance_policy_versions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    // Lunch for the policy already in force, so an existing database has the break the
    // organisation actually observes rather than an empty schedule waiting to be filled in.
    // Only the current version: back-filling closed versions would assert a lunch hour for
    // months nobody recorded one.
    await queryRunner.query(
      `INSERT INTO "attendance_policy_breaks" ("policy_version_id", "name", "start_time", "end_time", "display_order")
       SELECT v."id", 'Lunch', '13:00:00', '14:00:00', 0
       FROM "attendance_policy_versions" v
       JOIN "attendance_policies" p ON p."id" = v."policy_id"
       WHERE p."is_default" = true AND v."effective_to" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "attendance_policy_breaks" DROP CONSTRAINT "FK_6425affa14a86ad3bf683ba43bf"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_f4bce723a2a781d38987f63876"`);
    await queryRunner.query(`DROP TABLE "attendance_policy_breaks"`);
  }
}
