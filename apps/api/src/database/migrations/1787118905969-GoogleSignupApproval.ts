import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Replaces administrator-issued invitations with Google self-signup and approval.
 *
 * Accounts now arrive by signing in with Google and wait in `PENDING` until somebody
 * already here admits them, which is where the role, department, designation, and
 * employee code are decided. Three columns become nullable as a result: a pending row has
 * no password (Google is the credential), no employee code (spending a number on somebody
 * who may be rejected would leave gaps in the sequence), and no approver yet.
 *
 * `employee_invitations` is dropped outright. Its rows only ever described work in
 * progress -- an address awaiting confirmation -- and none of that survives the change to
 * mean anything. Existing `users` rows are untouched and keep working: they simply have a
 * password and no linked Google account until their owner uses the button, which links the
 * two on a verified address match.
 *
 * Enum churn TypeORM wanted to generate for `users_role_enum`, the announcement and event
 * scopes, and the notification category has been stripped: those types are unchanged, and
 * recreating them would rewrite every dependent column for nothing.
 */
export class GoogleSignupApproval1787118905969 implements MigrationInterface {
  name = 'GoogleSignupApproval1787118905969';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "employee_invitations"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."employee_invitations_role_enum"`);

    await queryRunner.query(`ALTER TABLE "users" ADD "google_sub" character varying(255)`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "UQ_users_google_sub" UNIQUE ("google_sub")`,
    );
    await queryRunner.query(`ALTER TABLE "users" ADD "approved_by_id" uuid`);
    await queryRunner.query(`ALTER TABLE "users" ADD "approved_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_users_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "employee_code" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL`);

    // The default flips because it now describes the exception rather than the rule: only
    // the seeded administrator starts with a password somebody else has seen.
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "must_change_password" SET DEFAULT false`,
    );

    // PENDING is genuinely new, so this type does have to be rebuilt.
    await queryRunner.query(
      `ALTER TYPE "public"."users_status_enum" RENAME TO "users_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_status_enum" AS ENUM('PENDING', 'ACTIVE', 'SUSPENDED')`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "status" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "status" TYPE "public"."users_status_enum" USING "status"::"text"::"public"."users_status_enum"`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "status" SET DEFAULT 'ACTIVE'`);
    await queryRunner.query(`DROP TYPE "public"."users_status_enum_old"`);

    // As is SIGNUP_REQUESTED, the notification managers get when somebody is waiting.
    await queryRunner.query(
      `ALTER TYPE "public"."notifications_type_enum" ADD VALUE IF NOT EXISTS 'SIGNUP_REQUESTED'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Any row still pending has no password and no employee code, so it cannot be made to
    // satisfy the old NOT NULL constraints. Deleting them is the only honest reversal:
    // they were never accounts, and the flow that would have admitted them is being undone.
    await queryRunner.query(`DELETE FROM "users" WHERE "status" = 'PENDING'`);

    await queryRunner.query(
      `CREATE TYPE "public"."users_status_enum_old" AS ENUM('ACTIVE', 'SUSPENDED')`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "status" DROP DEFAULT`);
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "status" TYPE "public"."users_status_enum_old" USING "status"::"text"::"public"."users_status_enum_old"`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "status" SET DEFAULT 'ACTIVE'`);
    await queryRunner.query(`DROP TYPE "public"."users_status_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."users_status_enum_old" RENAME TO "users_status_enum"`,
    );

    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "must_change_password" SET DEFAULT true`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "password_hash" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "employee_code" SET NOT NULL`);

    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_users_approved_by"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "approved_at"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "approved_by_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_users_google_sub"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "google_sub"`);

    // `employee_invitations` is not recreated: the table is gone along with the code that
    // read it, and an empty shell would be worse than its absence.
  }
}
