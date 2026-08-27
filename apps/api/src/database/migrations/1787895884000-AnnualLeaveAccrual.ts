import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Earned ("accruing") leave.
 *
 * Until now every leave type granted the same number of days to everybody the moment a
 * balance was read: `leave_balances` was never written by anything, so `balancesFor` fell
 * back to `leave_types.default_days` for all staff alike. Somebody who joined on 20
 * December therefore had the same fifteen days as a colleague of eleven months.
 *
 * `accrual_working_days` turns that off for one type at a time. Null keeps the old flat
 * behaviour, which is what every existing row gets, so this migration changes nothing on
 * its own -- HR opts Annual Leave in by setting a number.
 *
 * `leave_accrual_progress` is the counter the job advances. The reasoning for storing a
 * count rather than deriving it is on the entity; in short, accrual pauses during
 * suspension and nothing else in the schema records which dates an account was suspended
 * on.
 *
 * The constraint names are the ones TypeORM derives for itself rather than readable ones.
 * That is not a preference -- `AlignForeignKeyName` exists in this directory precisely
 * because a hand-written name did not match what the schema comparison expected, and the
 * next `migration:generate` wanted to rename it. These were computed with the naming
 * strategy, so there is nothing left to align.
 */
export class AnnualLeaveAccrual1787895884000 implements MigrationInterface {
  name = 'AnnualLeaveAccrual1787895884000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "leave_types" ADD "accrual_working_days" integer`);

    await queryRunner.query(
      `CREATE TABLE "leave_accrual_progress" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "leave_type_id" uuid NOT NULL, "leave_year" integer NOT NULL, "counting_from" date NOT NULL, "last_counted_date" date, "counted_working_days" integer NOT NULL DEFAULT '0', "credited_days" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_leave_accrual_progress" UNIQUE ("user_id", "leave_type_id", "leave_year"), CONSTRAINT "chk_leave_accrual_counts" CHECK ("counted_working_days" >= 0 AND "credited_days" >= 0), CONSTRAINT "PK_604ff169f9b2ef6046ad3866117" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3a22b44b45a3e35064f15f30f8" ON "leave_accrual_progress" ("user_id", "leave_year") `,
    );

    await queryRunner.query(
      `ALTER TABLE "leave_accrual_progress" ADD CONSTRAINT "FK_bf385c8c2dca5d4e3211ac0e431" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_accrual_progress" ADD CONSTRAINT "FK_86befa49ed70c2fbef8b6f085ac" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leave_accrual_progress" DROP CONSTRAINT "FK_86befa49ed70c2fbef8b6f085ac"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_accrual_progress" DROP CONSTRAINT "FK_bf385c8c2dca5d4e3211ac0e431"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_3a22b44b45a3e35064f15f30f8"`);
    await queryRunner.query(`DROP TABLE "leave_accrual_progress"`);
    await queryRunner.query(`ALTER TABLE "leave_types" DROP COLUMN "accrual_working_days"`);
  }
}
