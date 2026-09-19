import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * API keys: a credential for another system, held apart from any person's sign-in.
 *
 * Until now the only way for a system to call the API was to sign in as an employee, with a
 * password somebody had to hand over and a fifteen-minute token to keep refreshing. A key
 * carries its own, read-only capabilities, is shown once, and is stored only as a hash.
 */
export class ApiKeys1789800000000 implements MigrationInterface {
  name = 'ApiKeys1789800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "api_keys" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying(100) NOT NULL, "key_prefix" character varying(16) NOT NULL, "key_hash" character varying(64) NOT NULL, "permissions" character varying(64) array NOT NULL DEFAULT '{}', "created_by_id" uuid, "last_used_at" TIMESTAMP WITH TIME ZONE, "expires_at" TIMESTAMP WITH TIME ZONE, "revoked_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_api_keys" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_api_keys_hash" ON "api_keys" ("key_hash")`);
    await queryRunner.query(`CREATE INDEX "idx_api_keys_created_at" ON "api_keys" ("created_at")`);
    await queryRunner.query(
      `ALTER TABLE "api_keys" ADD CONSTRAINT "FK_api_keys_created_by" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "api_keys"`);
  }
}
