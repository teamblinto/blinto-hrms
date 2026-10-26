import type { MigrationInterface, QueryRunner } from 'typeorm';

/** The bands casual leave was seeded with: one day at 3 days' notice, two or three at 10. */
const PREVIOUS = '[{"upToDays":1,"noticeDays":3},{"upToDays":3,"noticeDays":10}]';

/** One day at 3 days' notice, two days at 10. */
const CURRENT = '[{"upToDays":1,"noticeDays":3},{"upToDays":2,"noticeDays":10}]';

/**
 * Casual leave's notice bands, brought in line with its monthly allowance.
 *
 * Casual leave is capped at two days a calendar month, so a "two to three days" band
 * described a request nobody could make. The bands become one day at three days' notice and
 * two days at ten.
 *
 * Only a casual leave type still on the seeded bands is changed. An organisation that edited
 * them in Settings keeps its own, and the rollback likewise restores only the value this
 * migration wrote.
 */
export class CasualLeaveTwoDayNotice1790700000000 implements MigrationInterface {
  name = 'CasualLeaveTwoDayNotice1790700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "leave_types" SET "policy_tiers" = $1::jsonb WHERE "code" = 'CASUAL' AND "policy_tiers" = $2::jsonb`,
      [CURRENT, PREVIOUS],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "leave_types" SET "policy_tiers" = $1::jsonb WHERE "code" = 'CASUAL' AND "policy_tiers" = $2::jsonb`,
      [PREVIOUS, CURRENT],
    );
  }
}
