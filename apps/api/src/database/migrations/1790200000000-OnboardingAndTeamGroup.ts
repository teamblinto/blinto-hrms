import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Onboarding checklists, and invites into the team's Telegram group.
 *
 * Three new tables and two new settings columns. No existing row is read, changed or
 * backfilled: an employee who was here before this migration has no onboarding row, which is
 * exactly what "already onboarded" looks like, and no team group is set until an
 * administrator chooses one -- so nothing changes for anybody until somebody acts.
 *
 * The new link purpose is added on its own and not used in this transaction, which
 * PostgreSQL would refuse. Constraint names are the ones TypeORM derives, so a later
 * `migration:generate` does not try to rename them.
 */
export class OnboardingAndTeamGroup1790200000000 implements MigrationInterface {
  name = 'OnboardingAndTeamGroup1790200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."telegram_link_purpose_enum" ADD VALUE IF NOT EXISTS 'TEAM_GROUP'`,
    );

    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_team_group_chat_id" character varying(32)`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "telegram_team_group_title" character varying(150)`,
    );

    await queryRunner.query(
      `CREATE TABLE "onboardings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "documents_not_required" boolean NOT NULL DEFAULT false,
        "gift_status" character varying(20) NOT NULL DEFAULT 'NOT_HANDED_OVER',
        "gift_updated_at" TIMESTAMP WITH TIME ZONE,
        "gift_updated_by_id" uuid,
        "completed_at" TIMESTAMP WITH TIME ZONE,
        "completed_by_id" uuid,
        "created_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_onboarding_gift_status" CHECK ("gift_status" IN ('HANDED_OVER', 'NOT_HANDED_OVER', 'NOT_APPLICABLE')),
        CONSTRAINT "PK_f062ffd56f2690a957e54bab976" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_onboarding_user" ON "onboardings" ("user_id")`,
    );

    await queryRunner.query(
      `CREATE TABLE "onboarding_documents" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "onboarding_id" uuid NOT NULL,
        "name" character varying(120) NOT NULL,
        "position" smallint NOT NULL DEFAULT '0',
        "submitted_at" TIMESTAMP WITH TIME ZONE,
        "submitted_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_f351e28d2299ffe9740f18518e8" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_onboarding_document_onboarding" ON "onboarding_documents" ("onboarding_id")`,
    );

    await queryRunner.query(
      `CREATE TABLE "telegram_team_invites" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "chat_id" character varying(32) NOT NULL,
        "invite_link" character varying(255),
        "status" character varying(10) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE,
        "joined_at" TIMESTAMP WITH TIME ZONE,
        "requester_telegram_id" character varying(32),
        "created_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_team_invite_status" CHECK ("status" IN ('SENT', 'JOINED', 'EXPIRED', 'REVOKED', 'LEFT')),
        CONSTRAINT "PK_e7fd8e61b9af5def2c0f203f9a3" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_team_invite_link" ON "telegram_team_invites" ("invite_link")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_team_invite_live" ON "telegram_team_invites" ("user_id", "chat_id") WHERE "status" = 'SENT'`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_team_invite_user" ON "telegram_team_invites" ("user_id", "created_at")`,
    );

    await queryRunner.query(
      `ALTER TABLE "onboardings" ADD CONSTRAINT "FK_e7d7cf95bb620a30d79383490d2" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboardings" ADD CONSTRAINT "FK_19bb04428429aab29f9be159c8b" FOREIGN KEY ("gift_updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboardings" ADD CONSTRAINT "FK_fe14f6e0ea6350c7845445c4ba6" FOREIGN KEY ("completed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboardings" ADD CONSTRAINT "FK_8c859464080ef680cf15d31e4cc" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboarding_documents" ADD CONSTRAINT "FK_f6795d39f11e1f2cd2d0897fad9" FOREIGN KEY ("onboarding_id") REFERENCES "onboardings"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboarding_documents" ADD CONSTRAINT "FK_2b2195e37ef8a221b6bdbb7b863" FOREIGN KEY ("submitted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "telegram_team_invites" ADD CONSTRAINT "FK_97782f2e5c71346ef280596088f" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "telegram_team_invites" ADD CONSTRAINT "FK_98b27c53c3dd65f1367c2f6884c" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "telegram_team_invites" DROP CONSTRAINT "FK_98b27c53c3dd65f1367c2f6884c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "telegram_team_invites" DROP CONSTRAINT "FK_97782f2e5c71346ef280596088f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboarding_documents" DROP CONSTRAINT "FK_2b2195e37ef8a221b6bdbb7b863"`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboarding_documents" DROP CONSTRAINT "FK_f6795d39f11e1f2cd2d0897fad9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboardings" DROP CONSTRAINT "FK_8c859464080ef680cf15d31e4cc"`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboardings" DROP CONSTRAINT "FK_fe14f6e0ea6350c7845445c4ba6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboardings" DROP CONSTRAINT "FK_19bb04428429aab29f9be159c8b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "onboardings" DROP CONSTRAINT "FK_e7d7cf95bb620a30d79383490d2"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_team_invite_user"`);
    await queryRunner.query(`DROP INDEX "public"."uq_team_invite_live"`);
    await queryRunner.query(`DROP INDEX "public"."idx_team_invite_link"`);
    await queryRunner.query(`DROP TABLE "telegram_team_invites"`);
    await queryRunner.query(`DROP INDEX "public"."idx_onboarding_document_onboarding"`);
    await queryRunner.query(`DROP TABLE "onboarding_documents"`);
    await queryRunner.query(`DROP INDEX "public"."uq_onboarding_user"`);
    await queryRunner.query(`DROP TABLE "onboardings"`);
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_team_group_title"`,
    );
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "telegram_team_group_chat_id"`,
    );
    // The enum value stays: PostgreSQL cannot drop one, and a value nothing references is
    // harmless. Tokens minted for it go, so none can bind a group the schema no longer has.
    await queryRunner.query(`DELETE FROM "telegram_link_tokens" WHERE "purpose" = 'TEAM_GROUP'`);
  }
}
