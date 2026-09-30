import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Administrators' overrides of individual score deductions.
 *
 * A new table and nothing else: no existing row is read, changed or backfilled, so every
 * score is exactly what it was until somebody adjusts one. The constraint names are the ones
 * TypeORM derives, so a later `migration:generate` does not try to rename them.
 */
export class ScoreAdjustments1790100000000 implements MigrationInterface {
  name = 'ScoreAdjustments1790100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."score_adjustments_score_type_enum" AS ENUM('ATTENDANCE', 'LEAVE')`,
    );
    await queryRunner.query(
      `CREATE TABLE "score_adjustments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "score_type" "public"."score_adjustments_score_type_enum" NOT NULL,
        "month" character varying(7) NOT NULL,
        "criterion" character varying(40) NOT NULL,
        "original_deduction" integer NOT NULL,
        "adjusted_deduction" integer NOT NULL,
        "reason" character varying(300) NOT NULL,
        "adjusted_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "chk_score_adjustment_deductions" CHECK ("original_deduction" >= 0 AND "adjusted_deduction" >= 0 AND "adjusted_deduction" <= 100),
        CONSTRAINT "chk_score_adjustment_criterion" CHECK (("score_type" = 'ATTENDANCE' AND "criterion" IN ('EXCESS_LATE', 'UNAUTHORIZED_ABSENCE')) OR ("score_type" = 'LEAVE' AND "criterion" IN ('OUT_OF_POLICY_REQUEST', 'MISSING_HANDOVER', 'UNAPPROVED_LEAVE'))),
        CONSTRAINT "chk_score_adjustment_month" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
        CONSTRAINT "PK_1eabb2e5f8ac1aa34a9a9b85c37" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_score_adjustment" ON "score_adjustments" ("user_id", "score_type", "month", "criterion")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_score_adjustment_month" ON "score_adjustments" ("score_type", "month")`,
    );
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" ADD CONSTRAINT "FK_45993b77f57b1d5a5cc20612bcf" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" ADD CONSTRAINT "FK_e8101a764beac7f5073e73d8d90" FOREIGN KEY ("adjusted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" DROP CONSTRAINT "FK_e8101a764beac7f5073e73d8d90"`,
    );
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" DROP CONSTRAINT "FK_45993b77f57b1d5a5cc20612bcf"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_score_adjustment_month"`);
    await queryRunner.query(`DROP INDEX "public"."uq_score_adjustment"`);
    await queryRunner.query(`DROP TABLE "score_adjustments"`);
    await queryRunner.query(`DROP TYPE "public"."score_adjustments_score_type_enum"`);
  }
}
