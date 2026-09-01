import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Employee types, and annual leave as a per-year entitlement rather than a running accrual.
 *
 * Two changes that belong together, because the second needs the first. Entitlement is now
 * the working days somebody is *eligible* for in a calendar year divided by a configurable
 * cycle, and what makes them eligible -- and from when -- is the kind of employment they are
 * on. A probationer earns nothing until probation ends; an intern may earn nothing at all.
 *
 * `employee_types` is a table for the reason every other piece of master data here is: an
 * organisation will invent types this codebase has never heard of, and nothing branches on
 * the name. `employee_type_leave_types` narrows which leave a type may apply for, with no
 * rows meaning no restriction -- so a probationer can be given Sick Leave alone without a
 * flag that would need replacing the first time somebody also wanted unpaid leave.
 *
 * `leave_entitlements` records how each year's figure was reached, including the cycle and
 * the rounding in force at the time. The entitlement itself continues to live on
 * `leave_balances`; this is the working, so that a prorated number can be explained to the
 * person holding it rather than merely asserted.
 *
 * `leave_accrual_progress` is deliberately left in place. It belongs to the model this
 * replaces and nothing reads it any more, but dropping it in the same migration that
 * introduces the replacement would destroy the only record of how the old figures were
 * arrived at, at exactly the moment somebody might ask.
 */
export class EmployeeTypesAndEntitlements1788000000000 implements MigrationInterface {
  name = 'EmployeeTypesAndEntitlements1788000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "employee_types" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(60) NOT NULL, "description" text, "annual_leave_eligible" boolean NOT NULL DEFAULT true, "eligible_after_period" boolean NOT NULL DEFAULT false, "requires_duration" boolean NOT NULL DEFAULT false, "display_order" integer NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_3280220b5d07a6a6972c49382f5" UNIQUE ("name"), CONSTRAINT "PK_bfdd4577957b57ec973469ede78" PRIMARY KEY ("id"))`,
    );

    await queryRunner.query(
      `CREATE TABLE "employee_type_leave_types" ("employee_type_id" uuid NOT NULL, "leave_type_id" uuid NOT NULL, CONSTRAINT "PK_705af031a4ce2495b9c5cda0d78" PRIMARY KEY ("employee_type_id", "leave_type_id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_dfa499f1f4dabf8a854d339892" ON "employee_type_leave_types" ("employee_type_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2cd8145515055168b0aee3c33b" ON "employee_type_leave_types" ("leave_type_id") `,
    );

    await queryRunner.query(
      `CREATE TYPE "public"."leave_rounding_policy_enum" AS ENUM('FLOOR', 'CEIL', 'NEAREST', 'HALF_DAY')`,
    );
    await queryRunner.query(
      `CREATE TABLE "leave_entitlements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "leave_type_id" uuid NOT NULL, "leave_year" integer NOT NULL, "eligibility_start_date" date, "eligible_working_days" integer NOT NULL DEFAULT '0', "cycle_working_days" integer NOT NULL, "rounding_policy" "public"."leave_rounding_policy_enum" NOT NULL, "entitled_days" numeric(5,2) NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_leave_entitlement" UNIQUE ("user_id", "leave_type_id", "leave_year"), CONSTRAINT "PK_43639e56c8f943516e333ee6355" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_34e292d192ed8b2b94d648225d" ON "leave_entitlements" ("user_id", "leave_year") `,
    );

    // Organisation-wide, because two leave types rounding differently is a difference nobody
    // could explain to an employee holding both.
    await queryRunner.query(
      `ALTER TABLE "organization_settings" ADD "leave_rounding_policy" "public"."leave_rounding_policy_enum" NOT NULL DEFAULT 'FLOOR'`,
    );

    await queryRunner.query(`ALTER TABLE "users" ADD "employee_type_id" uuid`);
    await queryRunner.query(`ALTER TABLE "users" ADD "employment_duration_months" integer`);
    await queryRunner.query(`ALTER TABLE "users" ADD "employment_period_start_date" date`);
    await queryRunner.query(`ALTER TABLE "users" ADD "employment_period_end_date" date`);

    await queryRunner.query(
      `ALTER TABLE "employee_type_leave_types" ADD CONSTRAINT "FK_dfa499f1f4dabf8a854d3398925" FOREIGN KEY ("employee_type_id") REFERENCES "employee_types"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "employee_type_leave_types" ADD CONSTRAINT "FK_2cd8145515055168b0aee3c33b4" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_entitlements" ADD CONSTRAINT "FK_eebf03134cf34998ea8070846fd" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_entitlements" ADD CONSTRAINT "FK_7995f1e071a57e7388917d7a080" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_543fa39dd06a31f22deb5da9d45" FOREIGN KEY ("employee_type_id") REFERENCES "employee_types"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_543fa39dd06a31f22deb5da9d45"`);
    await queryRunner.query(
      `ALTER TABLE "leave_entitlements" DROP CONSTRAINT "FK_7995f1e071a57e7388917d7a080"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_entitlements" DROP CONSTRAINT "FK_eebf03134cf34998ea8070846fd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "employee_type_leave_types" DROP CONSTRAINT "FK_2cd8145515055168b0aee3c33b4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "employee_type_leave_types" DROP CONSTRAINT "FK_dfa499f1f4dabf8a854d3398925"`,
    );

    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "employment_period_end_date"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "employment_period_start_date"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "employment_duration_months"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "employee_type_id"`);
    await queryRunner.query(
      `ALTER TABLE "organization_settings" DROP COLUMN "leave_rounding_policy"`,
    );

    await queryRunner.query(`DROP INDEX "public"."IDX_34e292d192ed8b2b94d648225d"`);
    await queryRunner.query(`DROP TABLE "leave_entitlements"`);
    await queryRunner.query(`DROP TYPE "public"."leave_rounding_policy_enum"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_2cd8145515055168b0aee3c33b"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_dfa499f1f4dabf8a854d339892"`);
    await queryRunner.query(`DROP TABLE "employee_type_leave_types"`);
    await queryRunner.query(`DROP TABLE "employee_types"`);
  }
}
