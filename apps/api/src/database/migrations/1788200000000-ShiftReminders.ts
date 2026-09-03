import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Shift reminders over Telegram: where a chat is remembered, what has been sent, and when.
 *
 * Three pieces, and each of them is here rather than in application state for the same
 * reason. The chat id has to survive a restart or people would have to reconnect. The
 * delivery rows are what make sending idempotent -- the scheduler catches up on a minute it
 * missed, so "have I already told this person today" must be a fact in the database and not
 * a set in memory. The link tokens are bearer credentials for somebody's notifications and
 * have to be single-use across processes.
 *
 * The settings default to enabled with a thirty-minute chase, so an organisation that adds a
 * bot token gets the behaviour without having to go and find a switch. Nothing is sent while
 * the token is absent, and nothing is sent to anybody who has not connected a chat, so the
 * default is safe on a deployment that never configures either.
 */
export class ShiftReminders1788200000000 implements MigrationInterface {
  name = 'ShiftReminders1788200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."reminder_kind_enum" AS ENUM('SHIFT_START', 'MISSING_CLOCK_IN', 'SHIFT_END', 'MISSING_CLOCK_OUT')`,
    );

    await queryRunner.query(`ALTER TABLE "users" ADD "telegram_chat_id" character varying(32)`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "UQ_d008c578c984d10bd5fc4f0c90e" UNIQUE ("telegram_chat_id")`,
    );
    await queryRunner.query(`ALTER TABLE "users" ADD "telegram_username" character varying(64)`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD "telegram_linked_at" TIMESTAMP WITH TIME ZONE`,
    );

    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "reminders_enabled" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "clock_in_reminder_minutes" smallint NOT NULL DEFAULT '30'`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "clock_out_reminder_minutes" smallint NOT NULL DEFAULT '30'`,
    );

    await queryRunner.query(
      `CREATE TABLE "telegram_link_tokens" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "token" character varying(64) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "used_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_4855819645db015eac282d56342" UNIQUE ("token"),
        CONSTRAINT "PK_81cd2af0a51ee9ba6afb7d8707e" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_48e2180101b8f6013a724f6ac1" ON "telegram_link_tokens" ("user_id")`,
    );

    await queryRunner.query(
      `CREATE TABLE "reminder_deliveries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "reminder_kind" "public"."reminder_kind_enum" NOT NULL,
        "reminder_date" date NOT NULL,
        "sent_at" TIMESTAMP WITH TIME ZONE,
        "external_message_id" character varying(32),
        "failure_reason" character varying(300),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_reminder_deliveries_user_kind_date" UNIQUE ("user_id", "reminder_kind", "reminder_date"),
        CONSTRAINT "PK_27a51a312a6045e6390716e6de0" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5958f3134e41d90e962a23335e" ON "reminder_deliveries" ("reminder_date")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "reminder_deliveries"`);
    await queryRunner.query(`DROP TABLE "telegram_link_tokens"`);
    await queryRunner.query(`DROP TYPE "public"."reminder_kind_enum"`);

    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "clock_out_reminder_minutes"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "clock_in_reminder_minutes"`,
    );
    await queryRunner.query(`ALTER TABLE "organization_settings" DROP COLUMN "reminders_enabled"`);

    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "telegram_linked_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "telegram_username"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_d008c578c984d10bd5fc4f0c90e"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "telegram_chat_id"`);
  }
}
