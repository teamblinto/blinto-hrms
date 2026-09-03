import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Announcing clock-ins to a Telegram group, and to the person who clocked in.
 *
 * The group chat id is on the settings row rather than in a table of its own because there is
 * one organisation and one feed; a per-department version would need the table, and this is
 * the migration that would add it.
 *
 * The token purpose is the part worth explaining. A connect token already existed for an
 * employee linking their own chat, and a group binding uses the same exchange -- Telegram
 * only ever tells a bot which chat it is in when somebody messages it there. But the two
 * carry different authority: a personal token connects one person's reminders, a group token
 * points the whole clock-in feed at a chat. Recording which kind a token is means an
 * employee's personal link, pasted into a group, cannot rebind that feed.
 *
 * `clock_alerts_enabled` defaults to true and is deliberately separate from the reminder
 * switch: a reminder is a favour to one person, an announcement is visibility for the office,
 * and turning off one should not silently turn off the other.
 */
export class TelegramGroupAlerts1788400000000 implements MigrationInterface {
  name = 'TelegramGroupAlerts1788400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."telegram_link_purpose_enum" AS ENUM('EMPLOYEE', 'GROUP')`,
    );
    await queryRunner.query(
      `ALTER TABLE "telegram_link_tokens" ADD "purpose" "public"."telegram_link_purpose_enum" NOT NULL DEFAULT 'EMPLOYEE'`,
    );

    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_group_chat_id" character varying(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_group_title" character varying(150)`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "clock_alerts_enabled" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "clock_alerts_enabled"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_group_title"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_group_chat_id"`,
    );
    await queryRunner.query(`ALTER TABLE "telegram_link_tokens" DROP COLUMN "purpose"`);
    await queryRunner.query(`DROP TYPE "public"."telegram_link_purpose_enum"`);
  }
}
