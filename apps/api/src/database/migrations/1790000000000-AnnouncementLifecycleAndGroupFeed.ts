import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Announcements get the days they are about, and a third Telegram group gets the news.
 *
 * `effective_from` / `effective_until` say which days an announcement concerns, so the
 * dashboard can stop showing one once those days are over while the full list keeps it as a
 * record. Both are nullable and nothing is backfilled into them: null means "the day it was
 * released", which is exactly what every existing announcement meant.
 *
 * `telegram_posted_at` on announcements and company events is the claim that stops the group
 * hearing the same item twice. Every row that already existed is stamped here, because an
 * empty column means "not yet posted" and the first sweep after the feed is connected would
 * otherwise post the whole archive. Scheduled announcements that have not been released yet
 * are the exception: they are posted when they go out, which is what their authors expect.
 *
 * The new link purpose is added on its own and not used in this transaction, which
 * PostgreSQL would refuse.
 */
export class AnnouncementLifecycleAndGroupFeed1790000000000 implements MigrationInterface {
  name = 'AnnouncementLifecycleAndGroupFeed1790000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."telegram_link_purpose_enum" ADD VALUE IF NOT EXISTS 'ANNOUNCEMENT_GROUP'`,
    );

    await queryRunner.query(`ALTER TABLE "announcements" ADD "effective_from" date`);
    await queryRunner.query(`ALTER TABLE "announcements" ADD "effective_until" date`);
    await queryRunner.query(
      `ALTER TABLE "announcements" ADD CONSTRAINT "chk_announcement_effective_order" CHECK ("effective_from" IS NULL OR "effective_until" IS NULL OR "effective_until" >= "effective_from")`,
    );
    await queryRunner.query(
      `ALTER TABLE "announcements" ADD "telegram_posted_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `UPDATE "announcements" SET "telegram_posted_at" = COALESCE("notified_at", "publish_at")
       WHERE "publish_at" IS NOT NULL AND "publish_at" <= now()`,
    );

    await queryRunner.query(
      `ALTER TABLE "company_events" ADD "telegram_posted_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`UPDATE "company_events" SET "telegram_posted_at" = "created_at"`);

    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_announcement_group_chat_id" character varying(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_announcement_group_title" character varying(150)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_announcement_group_title"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_announcement_group_chat_id"`,
    );
    await queryRunner.query(`ALTER TABLE "company_events" DROP COLUMN "telegram_posted_at"`);
    await queryRunner.query(`ALTER TABLE "announcements" DROP COLUMN "telegram_posted_at"`);
    await queryRunner.query(
      `ALTER TABLE "announcements" DROP CONSTRAINT "chk_announcement_effective_order"`,
    );
    await queryRunner.query(`ALTER TABLE "announcements" DROP COLUMN "effective_until"`);
    await queryRunner.query(`ALTER TABLE "announcements" DROP COLUMN "effective_from"`);
    // Any group bound through a link of the new purpose is simply forgotten with the column.
    // The enum value is left in place: PostgreSQL cannot drop one, and a value nothing
    // references is harmless.
    await queryRunner.query(
      `DELETE FROM "telegram_link_tokens" WHERE "purpose" = 'ANNOUNCEMENT_GROUP'`,
    );
  }
}
