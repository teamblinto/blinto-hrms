import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Unauthorised absences become a manager's judgement rather than the clock's silence.
 *
 * A past working day with no clock-in used to cost twenty points on its own. It now costs
 * nothing until either a refused leave request covers it or the employee's manager marks it
 * here. The day still appears in the history as unconfirmed, so nothing is hidden; what
 * changes is that a forgotten badge is no longer scored as an absence.
 */
export class AttendanceAbsences1789700000000 implements MigrationInterface {
  name = 'AttendanceAbsences1789700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "attendance_absences" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "absence_date" date NOT NULL, "marked_by_id" uuid, "note" character varying(200), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_attendance_absences" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_attendance_absence_user_date" ON "attendance_absences" ("user_id", "absence_date")`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_absences" ADD CONSTRAINT "FK_attendance_absence_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "attendance_absences" ADD CONSTRAINT "FK_attendance_absence_marked_by" FOREIGN KEY ("marked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "attendance_absences"`);
  }
}
