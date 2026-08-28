import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The company's own employee identifier, entered by HR.
 *
 * `employee_code` is generated from a sequence (`BLT-0007`) and stays exactly as it is: it is
 * referenced by audit entries and offboarding records, and it is the one identifier the
 * application can guarantee is present and unique for every account. It simply stops being
 * the number people see.
 *
 * `employee_id` is what the company actually calls somebody, and the application never
 * invents it -- HR types it in when onboarding, through either route in. Nullable, because
 * every row that already exists predates the field and there is no correct value to guess;
 * those employees show a dash until HR fills theirs in.
 *
 * A unique *index* rather than a unique constraint, and the distinction matters here:
 * PostgreSQL allows any number of NULLs in a unique index, so the accounts still waiting for
 * an identifier do not collide with one another while the ones that have one stay unique.
 */
export class EmployeeIdentifier1787950000000 implements MigrationInterface {
  name = 'EmployeeIdentifier1787950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "employee_id" character varying(30)`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_users_employee_id" ON "users" ("employee_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_users_employee_id"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "employee_id"`);
  }
}
