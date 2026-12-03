import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Contract release (SPEC §1.20, §8.3 WP6). NOT registered: `data-source.ts` globs only
 * `migrations/*`. Run it in a later release, after sign-off, by moving this file into
 * `migrations/` (keep the name; its timestamp sorts after every V2 migration).
 *
 * up():
 * 1. Drops every foreign key between a dead table and a live table, in either direction (dead
 *    rows must not block or cascade from live rows; dead columns on live tables must not point
 *    into the archive). Each definition is saved first in `archive_v1.dropped_foreign_keys`,
 *    which `down()` replays, so names drifted in production are handled too.
 * 2. Moves the dead tables to schema `archive_v1` (`ALTER TABLE … SET SCHEMA`; indexes, owned
 *    sequences and the FKs among dead tables move with them). Nothing is dropped; V1 enum types
 *    stay in `public`.
 * 3. Copies the `organization_settings` telegram columns to `archive_v1.organization_settings_telegram`
 *    and nulls `telegram_bot_token`.
 *
 * Foreign keys dropped, as they exist after `migration:run` on an empty database:
 *
 *   -- live → dead (dead columns)
 *   users                      FK_9568a0fda18937f1082a82ecbaf FOREIGN KEY (designation_id) REFERENCES designations(id) ON DELETE SET NULL
 *   users                      FK_4f5196939816a44aaf4e093a887 FOREIGN KEY (attendance_policy_id) REFERENCES attendance_policies(id) ON DELETE SET NULL
 *   users                      FK_users_team                  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
 *   users                      FK_543fa39dd06a31f22deb5da9d45 FOREIGN KEY (employee_type_id) REFERENCES employee_types(id) ON DELETE SET NULL
 *   attendance_records         FK_f0ff1dc17a4410a080f670ab4a6 FOREIGN KEY (policy_version_id) REFERENCES attendance_policy_versions(id) ON DELETE SET NULL
 *   leave_requests             FK_46b90034ba525525ab0be5aa209 FOREIGN KEY (charged_leave_type_id) REFERENCES leave_types(id) ON DELETE RESTRICT
 *   leave_requests             FK_6ec01c645e88fba9d880b21f313 FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
 *   leave_requests             FK_fefbd8cb473b4efd3ea08ce72cd FOREIGN KEY (projected_charged_leave_type_id) REFERENCES leave_types(id) ON DELETE RESTRICT
 *   leave_requests             FK_54a57db316598806786c2b95323 FOREIGN KEY (leave_type_id) REFERENCES leave_types(id) ON DELETE RESTRICT
 *   -- dead → live
 *   attendance_sessions        FK_370d90560b45463224f0d52f584 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   attendance_sessions        FK_55583623e5e7c1d76d69a227896 FOREIGN KEY (attendance_record_id) REFERENCES attendance_records(id) ON DELETE CASCADE
 *   leave_balance_transactions FK_847821e8f47fa578e70209601e1 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   leave_balances             FK_89ffc3253557b60d4d979ffe50c FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   leave_request_days         FK_b0df7a21a1dce813054b354d86d FOREIGN KEY (leave_request_id) REFERENCES leave_requests(id) ON DELETE CASCADE
 *   announcements              FK_4a7663c7be336b96d81d876e16e FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE RESTRICT
 *   announcements              FK_7d16e55d9e082728d84ddf25b8a FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE RESTRICT
 *   notifications              FK_d581f790e30865c8e3a385a7c19 FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
 *   notification_recipients    FK_3c1147687827d3dd27ebfb4a4af FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   leave_accrual_progress     FK_bf385c8c2dca5d4e3211ac0e431 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   leave_entitlements         FK_eebf03134cf34998ea8070846fd FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   polls                      FK_3c4bc0ee310e43db837c1db5a2b FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE RESTRICT
 *   poll_votes                 FK_ad381571393d520e921beaf1fee FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   user_permission_overrides  FK_user_permission_overrides_changed_by FOREIGN KEY (changed_by_id) REFERENCES users(id) ON DELETE SET NULL
 *   user_permission_overrides  FK_user_permission_overrides_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   leave_announcements        FK_leave_announcements_request FOREIGN KEY (leave_request_id) REFERENCES leave_requests(id) ON DELETE CASCADE
 *   teams                      FK_teams_lead                  FOREIGN KEY (lead_user_id) REFERENCES users(id) ON DELETE SET NULL
 *   attendance_absences        FK_attendance_absence_marked_by FOREIGN KEY (marked_by_id) REFERENCES users(id) ON DELETE SET NULL
 *   attendance_absences        FK_attendance_absence_user     FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   score_adjustments          FK_e8101a764beac7f5073e73d8d90 FOREIGN KEY (adjusted_by_id) REFERENCES users(id) ON DELETE SET NULL
 *   score_adjustments          FK_45993b77f57b1d5a5cc20612bcf FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   onboardings                FK_8c859464080ef680cf15d31e4cc FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE SET NULL
 *   onboardings                FK_e7d7cf95bb620a30d79383490d2 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   onboardings                FK_19bb04428429aab29f9be159c8b FOREIGN KEY (gift_updated_by_id) REFERENCES users(id) ON DELETE SET NULL
 *   onboardings                FK_fe14f6e0ea6350c7845445c4ba6 FOREIGN KEY (completed_by_id) REFERENCES users(id) ON DELETE SET NULL
 *   onboarding_documents       FK_2b2195e37ef8a221b6bdbb7b863 FOREIGN KEY (submitted_by_id) REFERENCES users(id) ON DELETE SET NULL
 *   telegram_team_invites      FK_97782f2e5c71346ef280596088f FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
 *   telegram_team_invites      FK_98b27c53c3dd65f1367c2f6884c FOREIGN KEY (created_by_id) REFERENCES users(id) ON DELETE SET NULL
 *
 * down() moves the tables back, restores the token, re-adds the saved keys `NOT VALID` and drops
 * `archive_v1` only if nothing else (e.g. the cut-over's `users_employee_id`) lives there. Keys
 * come back NOT VALID because live rows deleted while archived may have left dangling references (run
 * `ALTER TABLE … VALIDATE CONSTRAINT …` after cleaning them if needed). Production rollback is
 * still the pre-migrate dump (SPEC §2.1).
 */
export const DEAD_TABLES = [
  'announcements',
  'polls',
  'poll_options',
  'poll_votes',
  'onboardings',
  'onboarding_documents',
  'telegram_link_tokens',
  'telegram_team_invites',
  'telegram_digest_deliveries',
  'reminder_deliveries',
  'score_adjustments',
  'quotes',
  'teams',
  'user_permission_overrides',
  'attendance_absences',
  'attendance_sessions',
  'attendance_policies',
  'attendance_policy_versions',
  'attendance_policy_breaks',
  'designations',
  'employee_types',
  'employee_type_leave_types',
  'leave_types',
  'leave_entitlements',
  'leave_balances',
  'leave_balance_transactions',
  'leave_accrual_progress',
  'leave_announcements',
  'leave_request_days',
  'notifications',
  'notification_recipients',
] as const;

const TELEGRAM_COLUMNS = [
  'telegram_bot_token',
  'telegram_group_chat_id',
  'telegram_group_title',
  'telegram_leave_group_chat_id',
  'telegram_leave_group_title',
  'telegram_announcement_group_chat_id',
  'telegram_announcement_group_title',
  'telegram_team_group_chat_id',
  'telegram_team_group_title',
  'telegram_team_group_welcome_template',
  'telegram_team_group_direct_welcome_template',
] as const;

const quote = (name: string): string => `"${name.replaceAll('"', '""')}"`;

export class ArchiveV1Tables1796199745831 implements MigrationInterface {
  name = 'ArchiveV1Tables1796199745831';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE SCHEMA IF NOT EXISTS archive_v1`);
    await queryRunner.query(`
      CREATE TABLE archive_v1.dropped_foreign_keys (
        table_name text NOT NULL,
        constraint_name text NOT NULL,
        definition text NOT NULL,
        dropped_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (table_name, constraint_name)
      )`);

    // Every FK in `public` with exactly one end on a dead table.
    await queryRunner.query(
      `
      INSERT INTO archive_v1.dropped_foreign_keys (table_name, constraint_name, definition)
      SELECT src.relname, c.conname, pg_get_constraintdef(c.oid)
        FROM pg_constraint c
        JOIN pg_class src ON src.oid = c.conrelid
        JOIN pg_class dst ON dst.oid = c.confrelid
        JOIN pg_namespace ns ON ns.oid = src.relnamespace
       WHERE c.contype = 'f' AND ns.nspname = 'public'
         AND (src.relname = ANY($1)) <> (dst.relname = ANY($1))`,
      [DEAD_TABLES],
    );
    const dropped = (await queryRunner.query(
      `SELECT table_name, constraint_name FROM archive_v1.dropped_foreign_keys`,
    )) as { table_name: string; constraint_name: string }[];
    for (const fk of dropped) {
      await queryRunner.query(
        `ALTER TABLE public.${quote(fk.table_name)} DROP CONSTRAINT ${quote(fk.constraint_name)}`,
      );
    }

    for (const table of DEAD_TABLES) {
      await queryRunner.query(`ALTER TABLE IF EXISTS public.${quote(table)} SET SCHEMA archive_v1`);
    }

    const columns = TELEGRAM_COLUMNS.join(', ');
    await queryRunner.query(`
      CREATE TABLE archive_v1.organization_settings_telegram AS
        SELECT id, ${columns}, now() AS archived_at FROM public.organization_settings`);
    await queryRunner.query(`UPDATE public.organization_settings SET telegram_bot_token = NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE public.organization_settings s SET telegram_bot_token = a.telegram_bot_token
        FROM archive_v1.organization_settings_telegram a WHERE a.id = s.id`);
    await queryRunner.query(`DROP TABLE archive_v1.organization_settings_telegram`);

    for (const table of DEAD_TABLES) {
      await queryRunner.query(`ALTER TABLE IF EXISTS archive_v1.${quote(table)} SET SCHEMA public`);
    }

    const saved = (await queryRunner.query(
      `SELECT table_name, constraint_name, definition FROM archive_v1.dropped_foreign_keys`,
    )) as { table_name: string; constraint_name: string; definition: string }[];
    for (const fk of saved) {
      await queryRunner.query(
        `ALTER TABLE public.${quote(fk.table_name)} ADD CONSTRAINT ${quote(fk.constraint_name)} ${fk.definition} NOT VALID`,
      );
    }
    await queryRunner.query(`DROP TABLE archive_v1.dropped_foreign_keys`);
    // Only what up() created: the cut-over keeps its own tables here (archive_v1.users_employee_id),
    // so the schema goes only when nothing else is left in it.
    await queryRunner.query(`
      DO $$ BEGIN
        DROP SCHEMA archive_v1; -- RESTRICT
      EXCEPTION WHEN dependent_objects_still_exist THEN
        RAISE NOTICE 'archive_v1 kept: it holds objects this migration did not create';
      END $$`);
  }
}
