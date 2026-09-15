import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The dashboard's quotation becomes data.
 *
 * It was one string in the client, so the strip said the same thing every day to everybody
 * and changing it meant a deploy. This holds the list instead; the dashboard picks one by
 * the business date, so the whole organisation reads the same line on the same day and a
 * different one tomorrow.
 *
 * Rows are seeded by `seed.ts`, which is idempotent on the text -- so adding to the list
 * later is a matter of adding to that array, and re-running the seed will not duplicate the
 * twenty already there.
 */
export class Quotes1789100000000 implements MigrationInterface {
  name = 'Quotes1789100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "quotes" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "text" character varying(500) NOT NULL,
        "author" character varying(120) NOT NULL,
        "display_order" integer NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_quotes" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_quotes_rotation" ON "quotes" ("is_active", "display_order")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."idx_quotes_rotation"`);
    await queryRunner.query(`DROP TABLE "quotes"`);
  }
}
