import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Records when a scheduled announcement's audience was notified.
 *
 * Its Draft/Scheduled/Live status stays derived from `publish_at`, so it can never be
 * stale -- but a notification has to be pushed at the moment of release, and the sweep
 * that does so needs a way to tell what it has already sent.
 */
export class AnnouncementNotifiedAt1787114500000 implements MigrationInterface {
  name = 'AnnouncementNotifiedAt1787114500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "announcements" ADD COLUMN IF NOT EXISTS "notified_at" TIMESTAMP WITH TIME ZONE`,
    );
    // Anything already published predates notifications; back-stamping stops the first
    // sweep announcing the entire history at once.
    await queryRunner.query(
      `UPDATE "announcements" SET "notified_at" = "publish_at" WHERE "publish_at" IS NOT NULL AND "notified_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "announcements" DROP COLUMN "notified_at"`);
  }
}
