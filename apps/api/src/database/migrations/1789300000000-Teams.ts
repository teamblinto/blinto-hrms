import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Teams, and with them the first thing in this schema that routes a decision to a person.
 *
 * Until now any holder of `leave:approve` could decide any request, so the approval queue was
 * the whole organisation's and HR worked all of it. A team names a lead, and that lead decides
 * their own members' leave; the lead's own requests go to HR, which is why the lead is a
 * member of the team they lead rather than something standing outside it.
 *
 * Every existing account keeps `team_id` null, which routes to HR exactly as before. Nothing
 * changes until somebody creates the first team, so this migration is not a behaviour change
 * on its own -- it is the table that lets one be made.
 */
export class Teams1789300000000 implements MigrationInterface {
  name = 'Teams1789300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "teams" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(100) NOT NULL,
        "description" text,
        "planned_size" integer,
        "lead_user_id" uuid,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_teams_planned_size" CHECK ("planned_size" IS NULL OR "planned_size" > 0),
        CONSTRAINT "UQ_teams_name" UNIQUE ("name"),
        CONSTRAINT "PK_teams" PRIMARY KEY ("id")
      )`,
    );

    /*
     * One person leads at most one team.
     *
     * A partial index rather than a plain unique constraint, because every leaderless team
     * holds a NULL here and any number of those must coexist. The rule it enforces is what
     * keeps "the team this person leads" a single answer, which is what the permission
     * resolution reads when it decides whether somebody has an approval queue at all.
     */
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_teams_lead" ON "teams" ("lead_user_id") WHERE "lead_user_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "teams" ADD CONSTRAINT "FK_teams_lead" FOREIGN KEY ("lead_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`ALTER TABLE "users" ADD "team_id" uuid`);
    await queryRunner.query(`CREATE INDEX "IDX_users_team_id" ON "users" ("team_id")`);
    /*
     * `SET NULL` on both sides, and for the same reason on each: neither deleting a team nor
     * offboarding its lead may take anything else with it. A dissolved team returns its
     * members to HR's queue, and a departed lead leaves the team intact and leaderless until
     * somebody else is appointed.
     */
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_users_team" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_users_team"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_users_team_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "team_id"`);
    await queryRunner.query(`ALTER TABLE "teams" DROP CONSTRAINT "FK_teams_lead"`);
    await queryRunner.query(`DROP INDEX "public"."uq_teams_lead"`);
    await queryRunner.query(`DROP TABLE "teams"`);
  }
}
