import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Access becomes a decision about a person rather than a fact about their role.
 *
 * Until now what somebody could do was a function of one column, `users.role`, through a
 * table in code. That stays as the starting point -- a new account gets its role's bundle --
 * and this table holds the exceptions: one row per person per capability that differs from
 * the bundle, granted or revoked. Nothing is copied at creation, so an account with no rows
 * is exactly as it was before this migration ran.
 *
 * The capability is stored as its catalogue string rather than an enum, so that adding one to
 * the catalogue never needs a migration of its own.
 */
export class UserPermissionOverrides1789000000000 implements MigrationInterface {
  name = 'UserPermissionOverrides1789000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "user_permission_overrides" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "permission" character varying(64) NOT NULL,
        "granted" boolean NOT NULL,
        "changed_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_user_permission_overrides_user_permission" UNIQUE ("user_id", "permission"),
        CONSTRAINT "PK_user_permission_overrides" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_user_permission_overrides_permission" ON "user_permission_overrides" ("permission")`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "FK_user_permission_overrides_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "FK_user_permission_overrides_changed_by" FOREIGN KEY ("changed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_permission_overrides" DROP CONSTRAINT "FK_user_permission_overrides_changed_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user_permission_overrides" DROP CONSTRAINT "FK_user_permission_overrides_user"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_user_permission_overrides_permission"`);
    await queryRunner.query(`DROP TABLE "user_permission_overrides"`);
  }
}
