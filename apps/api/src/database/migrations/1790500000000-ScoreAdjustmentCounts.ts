import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Score adjustments may correct the count as well as the points: "1 unauthorised absence"
 * becomes "0". Both columns are nullable, so every existing adjustment keeps meaning exactly
 * what it meant -- points changed, count as calculated.
 */
export class ScoreAdjustmentCounts1790500000000 implements MigrationInterface {
  name = 'ScoreAdjustmentCounts1790500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "score_adjustments" ADD "original_count" integer`);
    await queryRunner.query(`ALTER TABLE "score_adjustments" ADD "adjusted_count" integer`);
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" ADD CONSTRAINT "chk_score_adjustment_counts" CHECK (("original_count" IS NULL OR "original_count" >= 0) AND ("adjusted_count" IS NULL OR ("adjusted_count" >= 0 AND "adjusted_count" <= 100)))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" DROP CONSTRAINT "chk_score_adjustment_counts"`,
    );
    await queryRunner.query(`ALTER TABLE "score_adjustments" DROP COLUMN "adjusted_count"`);
    await queryRunner.query(`ALTER TABLE "score_adjustments" DROP COLUMN "original_count"`);
  }
}
