import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The team group's welcome messages, as an administrator wrote them in Settings. */
export class WelcomeMessageTemplates1790400000000 implements MigrationInterface {
  name = 'WelcomeMessageTemplates1790400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_team_group_welcome_template" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_team_group_direct_welcome_template" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_team_group_direct_welcome_template"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_team_group_welcome_template"`,
    );
  }
}
