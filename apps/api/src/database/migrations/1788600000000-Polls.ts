import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Polls: a question put to the organisation, its answers, and who chose which.
 *
 * Three tables rather than a question with an array of answers, because votes have to point
 * at something stable. Stored as text on the poll, an answer would be a position in a list,
 * and correcting a typo or reordering the options would silently move everybody's vote to a
 * different answer.
 *
 * The two unique keys are the rules that matter, and they are here rather than in the
 * service. `uq_poll_votes_poll_user` is one vote per person per poll: without it, two clicks
 * on a slow connection are two votes and every percentage on the screen is wrong.
 * `uq_poll_options_poll_label` refuses two identically-worded answers in one poll, which
 * could not be told apart on screen and would split a result across them.
 *
 * `poll_id` on a vote is derivable from its option and stored anyway -- it is what makes the
 * first of those constraints expressible at all.
 *
 * No status column: a poll is closed once somebody closes it or once its deadline passes, and
 * both are read from `closed_at` and `closes_at` at query time. A stored status would be
 * wrong from the moment a deadline passed until a job got round to fixing it.
 */
export class Polls1788600000000 implements MigrationInterface {
  name = 'Polls1788600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "polls" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "question" character varying(300) NOT NULL,
        "description" text,
        "closes_at" TIMESTAMP WITH TIME ZONE,
        "closed_at" TIMESTAMP WITH TIME ZONE,
        "archived_at" TIMESTAMP WITH TIME ZONE,
        "created_by_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_b9bbb8fc7b142553c518ddffbb6" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(`CREATE INDEX "idx_poll_created_at" ON "polls" ("created_at")`);

    await queryRunner.query(
      `CREATE TABLE "poll_options" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "poll_id" uuid NOT NULL,
        "label" character varying(200) NOT NULL,
        "display_order" smallint NOT NULL DEFAULT '0',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_poll_options_poll_label" UNIQUE ("poll_id", "label"),
        CONSTRAINT "PK_f52aac4865d291e3658dedf9083" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(`CREATE INDEX "idx_poll_options_poll" ON "poll_options" ("poll_id")`);

    await queryRunner.query(
      `CREATE TABLE "poll_votes" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "poll_id" uuid NOT NULL,
        "poll_option_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "uq_poll_votes_poll_user" UNIQUE ("poll_id", "user_id"),
        CONSTRAINT "PK_b94b2749fdb5f5dd3836b8f907a" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_poll_votes_option" ON "poll_votes" ("poll_option_id")`,
    );

    await queryRunner.query(
      `ALTER TABLE "polls" ADD CONSTRAINT "FK_3c4bc0ee310e43db837c1db5a2b" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "poll_options" ADD CONSTRAINT "FK_c00cc693afceae746fa82c0a558" FOREIGN KEY ("poll_id") REFERENCES "polls"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "poll_votes" ADD CONSTRAINT "FK_ba03ab00c027c6499e7ddc73404" FOREIGN KEY ("poll_id") REFERENCES "polls"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "poll_votes" ADD CONSTRAINT "FK_ec8df168d73df9377a271f6af56" FOREIGN KEY ("poll_option_id") REFERENCES "poll_options"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "poll_votes" ADD CONSTRAINT "FK_ad381571393d520e921beaf1fee" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "poll_votes"`);
    await queryRunner.query(`DROP TABLE "poll_options"`);
    await queryRunner.query(`DROP TABLE "polls"`);
  }
}
