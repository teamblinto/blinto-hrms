import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Renames the `approved_by_id` foreign key to the name TypeORM derives for it.
 *
 * `GoogleSignupApproval` created the constraint by hand and named it readably --
 * `FK_users_approved_by`. TypeORM names foreign keys from a hash of the table and column
 * instead, so it looked for `FK_4e589ae9e8fde5a605d1064dfe9`, did not find it, and reported
 * the constraint as missing. Every `migration:generate` therefore emitted a drop-and-recreate
 * of a constraint that was already correct.
 *
 * That matters less for the redundant DDL than for what it hides: once a generated migration
 * always contains noise, nobody reads it, and the day it contains a real dropped column that
 * goes unnoticed too. Renaming is the cheap fix -- `RENAME CONSTRAINT` rewrites a catalogue
 * entry and touches no rows.
 */
export class AlignForeignKeyName1787199000000 implements MigrationInterface {
  name = 'AlignForeignKeyName1787199000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" RENAME CONSTRAINT "FK_users_approved_by" TO "FK_4e589ae9e8fde5a605d1064dfe9"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" RENAME CONSTRAINT "FK_4e589ae9e8fde5a605d1064dfe9" TO "FK_users_approved_by"`,
    );
  }
}
