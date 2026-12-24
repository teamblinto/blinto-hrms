import type { MigrationInterface, QueryRunner } from 'typeorm';

const RULE = 'Sick leave: days in a row without approval';

/**
 * All sick leave needs approval, even one day. Publishes a new rules version with `sickFree` 0
 * and keeps HR's other rules and notes. Leave that was already approved keeps its status and
 * its rules snapshot.
 */
export class SickLeaveNeedsApproval1796194072087 implements MigrationInterface {
  name = 'SickLeaveNeedsApproval1796194072087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `WITH latest AS (
         SELECT version, rules, notes FROM leave_rule_versions ORDER BY version DESC LIMIT 1
       ), published AS (
         INSERT INTO leave_rule_versions (version, rules, notes)
         SELECT version + 1, jsonb_set(rules, '{sickFree}', '0'), notes FROM latest
          WHERE rules->>'sickFree' IS DISTINCT FROM '0'
         RETURNING id
       )
       INSERT INTO leave_rule_changes (version_id, rule, before_text, after_text, is_note)
       SELECT published.id, $1, COALESCE(latest.rules->>'sickFree', 'None'), '0', false
         FROM published, latest`,
      [RULE],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Only the version published above has this change with no author.
    const [published] = (await queryRunner.query(
      `SELECT v.id, v.version FROM leave_rule_versions v
         JOIN leave_rule_changes c ON c.version_id = v.id
        WHERE v.created_by_id IS NULL AND c.changed_by_id IS NULL AND c.rule = $1`,
      [RULE],
    )) as { id: string; version: number }[];
    if (!published) return;

    await queryRunner.query(
      `UPDATE leave_requests SET rules_version_id =
         (SELECT id FROM leave_rule_versions WHERE version < $2 ORDER BY version DESC LIMIT 1)
        WHERE rules_version_id = $1`,
      [published.id, published.version],
    );
    await queryRunner.query(`DELETE FROM leave_rule_changes WHERE version_id = $1`, [published.id]);
    await queryRunner.query(`DELETE FROM leave_rule_versions WHERE id = $1`, [published.id]);
  }
}
