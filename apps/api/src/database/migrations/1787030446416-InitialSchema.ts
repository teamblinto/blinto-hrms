import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1787030446416 implements MigrationInterface {
  name = 'InitialSchema1787030446416';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Every primary key defaults to `uuid_generate_v4()`, so the extension has to
    // exist before the first table. Stated here rather than assumed of the database:
    // a clean PostgreSQL install does not have it, and without this the very first
    // CREATE TABLE fails.
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    // Employee numbering. A sequence rather than a counter column so two
    // administrators creating an employee at the same moment cannot be handed the
    // same number; a rolled-back creation burns a number instead of reusing it.
    await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS "employee_code_seq" START 1`);
    await queryRunner.query(
      `CREATE TABLE "attendance_policies" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(100) NOT NULL, "description" text, "is_default" boolean NOT NULL DEFAULT false, "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_a44045f4242e6743e411d6f826b" UNIQUE ("name"), CONSTRAINT "PK_c155505be852f824e85a2b2404f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "attendance_policy_versions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "policy_id" uuid NOT NULL, "version" integer NOT NULL, "effective_from" date NOT NULL, "effective_to" date, "work_start_time" TIME NOT NULL, "work_end_time" TIME NOT NULL, "on_time_until" TIME NOT NULL, "buffer_until" TIME NOT NULL, "working_days" smallint array NOT NULL DEFAULT '{1,2,3,4,5}', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_161ebc87615732e6fd4e78d488d" UNIQUE ("policy_id", "version"), CONSTRAINT "chk_policy_version_range" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from"), CONSTRAINT "PK_7882792f1d8cef9f36c34b0a6c5" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_470c2f6c83696d6f0389657a14" ON "attendance_policy_versions" ("policy_id", "effective_from") `,
    );
    await queryRunner.query(
      `CREATE TABLE "departments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(100) NOT NULL, "description" text, "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_8681da666ad9699d568b3e91064" UNIQUE ("name"), CONSTRAINT "PK_839517a681a86bb84cbcc6a1e9d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "designations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(100) NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "display_order" integer NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_d1a41bf55e5cc36fb0040d4560a" UNIQUE ("name"), CONSTRAINT "PK_a0f024b99b1491a03fc421858ea" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "family_id" uuid NOT NULL, "refresh_token_hash" character varying(64) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "revoked_at" TIMESTAMP WITH TIME ZONE, "replaced_by_id" uuid, "user_agent" character varying(512), "ip_address" character varying(64), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_3238ef96f18b355b671619111bc" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9cfe37d28c3b229a350e086d94" ON "sessions" ("expires_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f61929073858aa9cb9cb893b66" ON "sessions" ("family_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_085d540d9f418cfbdc7bd55bb1" ON "sessions" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_role_enum" AS ENUM('ADMIN', 'HR', 'EMPLOYEE')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_status_enum" AS ENUM('ACTIVE', 'SUSPENDED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "employee_code" character varying(30) NOT NULL, "email" character varying(255) NOT NULL, "password_hash" character varying(255) NOT NULL, "first_name" character varying(100) NOT NULL, "last_name" character varying(100) NOT NULL, "phone" character varying(30), "avatar_url" character varying(500), "joined_on" date, "role" "public"."users_role_enum" NOT NULL DEFAULT 'EMPLOYEE', "status" "public"."users_status_enum" NOT NULL DEFAULT 'ACTIVE', "department_id" uuid, "designation_id" uuid, "attendance_policy_id" uuid, "must_change_password" boolean NOT NULL DEFAULT true, "failed_login_attempts" integer NOT NULL DEFAULT '0', "locked_until" TIMESTAMP WITH TIME ZONE, "last_login_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_8ae048b57cb451eb306035b1e69" UNIQUE ("employee_code"), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0921d1972cf861d568f5271cd8" ON "users" ("department_id") `,
    );
    await queryRunner.query(`CREATE INDEX "IDX_ace513fa30d485cfd25c11a9e4" ON "users" ("role") `);
    await queryRunner.query(
      `CREATE TYPE "public"."attendance_source_enum" AS ENUM('WEB', 'ADMIN', 'SYSTEM')`,
    );
    await queryRunner.query(
      `CREATE TABLE "attendance_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "attendance_record_id" uuid NOT NULL, "user_id" uuid NOT NULL, "started_at" TIMESTAMP WITH TIME ZONE NOT NULL, "ended_at" TIMESTAMP WITH TIME ZONE, "started_source" "public"."attendance_source_enum" NOT NULL DEFAULT 'WEB', "ended_source" "public"."attendance_source_enum", "started_by_id" uuid, "ended_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_attendance_session_order" CHECK ("ended_at" IS NULL OR "ended_at" >= "started_at"), CONSTRAINT "PK_84d565d9e484e2bcdaf4a9e1890" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_attendance_session_open_per_user" ON "attendance_sessions" ("user_id") WHERE "ended_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8ec2d5bac8bf1244d37e749798" ON "attendance_sessions" ("user_id", "started_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_55583623e5e7c1d76d69a22789" ON "attendance_sessions" ("attendance_record_id") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."attendance_status_enum" AS ENUM('ON_TIME', 'BUFFER', 'LATE', 'ABSENT', 'ON_LEAVE', 'HOLIDAY')`,
    );
    await queryRunner.query(
      `CREATE TABLE "attendance_records" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "attendance_date" date NOT NULL, "first_clock_in_at" TIMESTAMP WITH TIME ZONE, "last_clock_out_at" TIMESTAMP WITH TIME ZONE, "attendance_status" "public"."attendance_status_enum", "total_work_seconds" integer NOT NULL DEFAULT '0', "policy_version_id" uuid, "requires_review" boolean NOT NULL DEFAULT false, "note" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_ea65ccd7b401c87400170af2d81" UNIQUE ("user_id", "attendance_date"), CONSTRAINT "chk_attendance_work_seconds" CHECK ("total_work_seconds" >= 0), CONSTRAINT "PK_946920332f5bc9efad3f3023b96" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_176a7ec1b2f0fb5e1dfa7db559" ON "attendance_records" ("attendance_date") `,
    );
    await queryRunner.query(
      `CREATE TABLE "audit_logs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "actor_user_id" uuid, "action" character varying(60) NOT NULL, "entity_type" character varying(60) NOT NULL, "entity_id" uuid, "old_values" jsonb, "new_values" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1bb179d048bbc581caa3b013439" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b39ee1a0a5c0693ec9d179f05a" ON "audit_logs" ("actor_user_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_7421efc125d95e413657efa3c6" ON "audit_logs" ("entity_type", "entity_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "holidays" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(150) NOT NULL, "holiday_date" date NOT NULL, "description" text, "holiday_calendar_id" uuid, "is_active" boolean NOT NULL DEFAULT true, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_3646bdd4c3817d954d830881dfe" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f274f2003325dd6a0bc9d660a0" ON "holidays" ("holiday_date") `,
    );
    await queryRunner.query(
      `CREATE TABLE "leave_types" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying(40) NOT NULL, "name" character varying(100) NOT NULL, "description" text, "is_paid" boolean NOT NULL DEFAULT true, "default_days" numeric(5,2) NOT NULL DEFAULT '0', "requires_attachment" boolean NOT NULL DEFAULT false, "color" character varying(7) NOT NULL DEFAULT '#0048b5', "display_order" integer NOT NULL DEFAULT '0', "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_600530eb1d9f853dd746e5819c4" UNIQUE ("code"), CONSTRAINT "PK_359223e0755d19711813cd07394" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."leave_transaction_type_enum" AS ENUM('ALLOCATION', 'ADJUSTMENT', 'RESERVED', 'USED', 'REVERSAL')`,
    );
    await queryRunner.query(
      `CREATE TABLE "leave_balance_transactions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "leave_type_id" uuid NOT NULL, "leave_year" integer NOT NULL, "leave_request_id" uuid, "transaction_type" "public"."leave_transaction_type_enum" NOT NULL, "amount" numeric(6,2) NOT NULL, "description" text, "created_by_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_77a3c80c57f0e54b766aa37dde3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bd774cdf9cd59cc93b934aa9da" ON "leave_balance_transactions" ("leave_request_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ee96c133338b809631bc0174d1" ON "leave_balance_transactions" ("user_id", "leave_type_id", "leave_year") `,
    );
    await queryRunner.query(
      `CREATE TABLE "leave_balances" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "leave_type_id" uuid NOT NULL, "leave_year" integer NOT NULL, "allocated_days" numeric(5,2) NOT NULL DEFAULT '0', "carried_forward_days" numeric(5,2) NOT NULL DEFAULT '0', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_501c85249be4f852b678e8430bd" UNIQUE ("user_id", "leave_type_id", "leave_year"), CONSTRAINT "chk_leave_balance_allocated" CHECK ("allocated_days" >= 0 AND "carried_forward_days" >= 0), CONSTRAINT "PK_a1d90dff48fb2bfd23a7163d077" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_414a0475d8e1b9216e7be6b639" ON "leave_balances" ("user_id", "leave_year") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."leave_urgency_enum" AS ENUM('REGULAR', 'EMERGENCY')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."leave_request_status_enum" AS ENUM('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TABLE "leave_requests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "leave_type_id" uuid NOT NULL, "leave_year" integer NOT NULL, "start_date" date NOT NULL, "end_date" date NOT NULL, "requested_days" numeric(5,2) NOT NULL, "urgency" "public"."leave_urgency_enum" NOT NULL DEFAULT 'REGULAR', "reason" text NOT NULL, "status" "public"."leave_request_status_enum" NOT NULL DEFAULT 'DRAFT', "applied_at" TIMESTAMP WITH TIME ZONE, "reviewed_by_id" uuid, "reviewed_at" TIMESTAMP WITH TIME ZONE, "review_comment" character varying(200), "cancelled_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_leave_request_days" CHECK ("requested_days" >= 0), CONSTRAINT "chk_leave_request_range" CHECK ("end_date" >= "start_date"), CONSTRAINT "PK_d3abcf9a16cef1450129e06fa9f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_7bb74ba6d5e1d1e8b6e7e20e7c" ON "leave_requests" ("start_date", "end_date") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a9cc5df6df50aed58f4d84aa4f" ON "leave_requests" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_94fe9336bb71f89a1fa8020aa2" ON "leave_requests" ("user_id", "status") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."non_working_reason_enum" AS ENUM('WEEKEND', 'HOLIDAY')`,
    );
    await queryRunner.query(
      `CREATE TABLE "leave_request_days" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "leave_request_id" uuid NOT NULL, "leave_date" date NOT NULL, "day_fraction" numeric(3,2) NOT NULL DEFAULT '1', "non_working_reason" "public"."non_working_reason_enum", CONSTRAINT "UQ_78ada77c2f17ff133a4861ef3cf" UNIQUE ("leave_request_id", "leave_date"), CONSTRAINT "chk_leave_day_fraction" CHECK ("day_fraction" >= 0 AND "day_fraction" <= 1), CONSTRAINT "PK_0d29b66c00f709d61c70266b55c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4e5302cb7aa4ce57975d1248a7" ON "leave_request_days" ("leave_date") `,
    );
    await queryRunner.query(
      `CREATE TABLE "organization_settings" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "organization_name" character varying(200) NOT NULL, "timezone" character varying(64) NOT NULL DEFAULT 'Asia/Dhaka', "employee_code_prefix" character varying(10) NOT NULL DEFAULT 'BLT', "leave_year_start_month" smallint NOT NULL DEFAULT '1', "currency_code" character varying(3) NOT NULL DEFAULT 'BDT', "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_leave_year_start_month" CHECK ("leave_year_start_month" BETWEEN 1 AND 12), CONSTRAINT "PK_67a83a1c6256f927137c33ddd7e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_policy_versions" ADD CONSTRAINT "FK_30adf06146a5e367a5aa1d3bc9e" FOREIGN KEY ("policy_id") REFERENCES "attendance_policies"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "sessions" ADD CONSTRAINT "FK_085d540d9f418cfbdc7bd55bb19" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_0921d1972cf861d568f5271cd85" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_9568a0fda18937f1082a82ecbaf" FOREIGN KEY ("designation_id") REFERENCES "designations"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_4f5196939816a44aaf4e093a887" FOREIGN KEY ("attendance_policy_id") REFERENCES "attendance_policies"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_sessions" ADD CONSTRAINT "FK_55583623e5e7c1d76d69a227896" FOREIGN KEY ("attendance_record_id") REFERENCES "attendance_records"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_sessions" ADD CONSTRAINT "FK_370d90560b45463224f0d52f584" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_records" ADD CONSTRAINT "FK_10e9fc7100cb48ace47a91ee1ce" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_records" ADD CONSTRAINT "FK_f0ff1dc17a4410a080f670ab4a6" FOREIGN KEY ("policy_version_id") REFERENCES "attendance_policy_versions"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "FK_847821e8f47fa578e70209601e1" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balance_transactions" ADD CONSTRAINT "FK_324a9621ef36724926700ff1c8d" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balances" ADD CONSTRAINT "FK_89ffc3253557b60d4d979ffe50c" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balances" ADD CONSTRAINT "FK_d64da0a991d2f4d23d86031530c" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_6d320737541c7c4d2a6f0f9d911" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_54a57db316598806786c2b95323" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" ADD CONSTRAINT "FK_218036645b39530e50b45ff3118" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_request_days" ADD CONSTRAINT "FK_b0df7a21a1dce813054b354d86d" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP SEQUENCE IF EXISTS "employee_code_seq"`);
    await queryRunner.query(
      `ALTER TABLE "leave_request_days" DROP CONSTRAINT "FK_b0df7a21a1dce813054b354d86d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_218036645b39530e50b45ff3118"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_54a57db316598806786c2b95323"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_requests" DROP CONSTRAINT "FK_6d320737541c7c4d2a6f0f9d911"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balances" DROP CONSTRAINT "FK_d64da0a991d2f4d23d86031530c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balances" DROP CONSTRAINT "FK_89ffc3253557b60d4d979ffe50c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balance_transactions" DROP CONSTRAINT "FK_324a9621ef36724926700ff1c8d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leave_balance_transactions" DROP CONSTRAINT "FK_847821e8f47fa578e70209601e1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_records" DROP CONSTRAINT "FK_f0ff1dc17a4410a080f670ab4a6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_records" DROP CONSTRAINT "FK_10e9fc7100cb48ace47a91ee1ce"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_sessions" DROP CONSTRAINT "FK_370d90560b45463224f0d52f584"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_sessions" DROP CONSTRAINT "FK_55583623e5e7c1d76d69a227896"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_4f5196939816a44aaf4e093a887"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_9568a0fda18937f1082a82ecbaf"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_0921d1972cf861d568f5271cd85"`);
    await queryRunner.query(
      `ALTER TABLE "sessions" DROP CONSTRAINT "FK_085d540d9f418cfbdc7bd55bb19"`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_policy_versions" DROP CONSTRAINT "FK_30adf06146a5e367a5aa1d3bc9e"`,
    );
    await queryRunner.query(`DROP TABLE "organization_settings"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_4e5302cb7aa4ce57975d1248a7"`);
    await queryRunner.query(`DROP TABLE "leave_request_days"`);
    await queryRunner.query(`DROP TYPE "public"."non_working_reason_enum"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_94fe9336bb71f89a1fa8020aa2"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_a9cc5df6df50aed58f4d84aa4f"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_7bb74ba6d5e1d1e8b6e7e20e7c"`);
    await queryRunner.query(`DROP TABLE "leave_requests"`);
    await queryRunner.query(`DROP TYPE "public"."leave_request_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."leave_urgency_enum"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_414a0475d8e1b9216e7be6b639"`);
    await queryRunner.query(`DROP TABLE "leave_balances"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ee96c133338b809631bc0174d1"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_bd774cdf9cd59cc93b934aa9da"`);
    await queryRunner.query(`DROP TABLE "leave_balance_transactions"`);
    await queryRunner.query(`DROP TYPE "public"."leave_transaction_type_enum"`);
    await queryRunner.query(`DROP TABLE "leave_types"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_f274f2003325dd6a0bc9d660a0"`);
    await queryRunner.query(`DROP TABLE "holidays"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_7421efc125d95e413657efa3c6"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_b39ee1a0a5c0693ec9d179f05a"`);
    await queryRunner.query(`DROP TABLE "audit_logs"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_176a7ec1b2f0fb5e1dfa7db559"`);
    await queryRunner.query(`DROP TABLE "attendance_records"`);
    await queryRunner.query(`DROP TYPE "public"."attendance_status_enum"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_55583623e5e7c1d76d69a22789"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_8ec2d5bac8bf1244d37e749798"`);
    await queryRunner.query(`DROP INDEX "public"."uq_attendance_session_open_per_user"`);
    await queryRunner.query(`DROP TABLE "attendance_sessions"`);
    await queryRunner.query(`DROP TYPE "public"."attendance_source_enum"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_ace513fa30d485cfd25c11a9e4"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_0921d1972cf861d568f5271cd8"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "public"."users_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."users_role_enum"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_085d540d9f418cfbdc7bd55bb1"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_f61929073858aa9cb9cb893b66"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_9cfe37d28c3b229a350e086d94"`);
    await queryRunner.query(`DROP TABLE "sessions"`);
    await queryRunner.query(`DROP TABLE "designations"`);
    await queryRunner.query(`DROP TABLE "departments"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_470c2f6c83696d6f0389657a14"`);
    await queryRunner.query(`DROP TABLE "attendance_policy_versions"`);
    await queryRunner.query(`DROP TABLE "attendance_policies"`);
  }
}
