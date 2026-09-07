import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A second Telegram group, for leave, kept strictly apart from the attendance one.
 *
 * One bot serves both: a Telegram bot can be a member of any number of chats and every send
 * names the chat it is for, so a second token would buy nothing and add a credential to look
 * after. The separation is therefore two chat ids, not two bots -- and the code that reads
 * them never reads the other, which is the part that matters. A chat already bound to one
 * purpose is refused for the other, so the two feeds cannot be pointed at the same room by
 * accident.
 *
 * `telegram_digest_deliveries` is what stops the daily summary being sent twice. The
 * scheduler wakes every minute and fires whatever became due since it last looked, so "has
 * today's summary gone out" has to be a fact in the database rather than a flag in memory.
 * One row per kind per date, claimed before the message is sent, exactly as
 * `reminder_deliveries` works for the per-person reminders.
 *
 * The kind is a plain string rather than a second enum type: nothing outside the digest
 * service writes it, and a new digest -- birthdays, tomorrow's holidays -- should not need a
 * migration to name itself.
 */
export class LeaveGroupDigest1788900000000 implements MigrationInterface {
  name = 'LeaveGroupDigest1788900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Added on its own, never used in this transaction: PostgreSQL refuses a new enum value
    // in the same transaction that created it.
    await queryRunner.query(
      `ALTER TYPE "public"."telegram_link_purpose_enum" ADD VALUE IF NOT EXISTS 'LEAVE_GROUP'`,
    );

    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_leave_group_chat_id" character varying(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_leave_group_title" character varying(150)`,
    );

    await queryRunner.query(
      `CREATE TABLE "telegram_digest_deliveries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "digest_kind" character varying(40) NOT NULL,
        "digest_date" date NOT NULL,
        "sent_at" TIMESTAMP WITH TIME ZONE,
        "external_message_id" character varying(32),
        "failure_reason" character varying(300),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_telegram_digest_kind_date" UNIQUE ("digest_kind", "digest_date"),
        CONSTRAINT "PK_aed73898fc23137228f041bb3a3" PRIMARY KEY ("id")
      )`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "telegram_digest_deliveries"`);
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_leave_group_title"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_leave_group_chat_id"`,
    );
    // The enum value is left in place: PostgreSQL cannot drop one, and a value nothing
    // references is harmless.
  }
}
