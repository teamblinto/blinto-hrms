import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Moves the Telegram bot token from the server's environment into the settings row.
 *
 * The environment alone meant that switching the reminders on required shell access to the
 * host and a restart, which put a feature nobody in the organisation could enable behind
 * whoever owned the deployment. An administrator now saves the token from Settings, and the
 * API picks it up without being restarted.
 *
 * `TELEGRAM_BOT_TOKEN` stays supported as the fallback, so a deployment can arrive already
 * configured and an installation already using it keeps working. Nothing is backfilled here:
 * the environment is read at request time when this column is null, so a host that has a
 * token continues to use it without the value being copied into a table.
 *
 * The column holds a credential. No endpoint returns it -- the settings response publishes
 * only whether a bot is configured and its public @username -- and the audit entry that
 * records a change deliberately stores the bot, not the token.
 */
export class TelegramTokenInSettings1788300000000 implements MigrationInterface {
  name = 'TelegramTokenInSettings1788300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_bot_token" character varying(200)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "organization_settings" DROP COLUMN "telegram_bot_token"`);
  }
}
