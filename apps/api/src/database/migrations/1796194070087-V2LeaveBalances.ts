import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * SPEC §2.2 T10: opening and carry-forward balances, with a best-effort 2026 opening from V1
 * (`remaining = allocated + carried + adjustments − (approved + openingUsed)`). The cut-over
 * script replaces these with the figures V1's API reported at cut-over.
 */
export class V2LeaveBalances1796194070087 implements MigrationInterface {
  name = 'V2LeaveBalances1796194070087';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS leave_year_balances (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id uuid NOT NULL CONSTRAINT fk_lyb_user REFERENCES users(id),
        leave_year int NOT NULL,
        leave_type varchar(20) NOT NULL
          CONSTRAINT chk_lyb_leave_type CHECK (leave_type IN ('ANNUAL','CASUAL','SICK')),
        entitled_days numeric(6,2),
        opening_used_days numeric(6,2) NOT NULL DEFAULT 0,
        carried_days numeric(6,2) NOT NULL DEFAULT 0
          CONSTRAINT chk_lyb_carried CHECK (carried_days BETWEEN 0 AND 60),
        source varchar(12) NOT NULL CONSTRAINT chk_lyb_source CHECK (source IN ('V1_OPENING','ROLLOVER')),
        computed_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_leave_year_balances_user_year_type UNIQUE (user_id, leave_year, leave_type)
      )`);
    await queryRunner.query(`
      INSERT INTO leave_year_balances (user_id, leave_year, leave_type, entitled_days,
                                       opening_used_days, carried_days, source, computed_at)
      SELECT b.user_id, 2026, upper(t.code),
             COALESCE(b.manual_allocated_days, b.allocated_days) + b.carried_forward_days
               + COALESCE(adj.total, 0),
             b.opening_used_days, 0, 'V1_OPENING', now()
        FROM leave_balances b
        JOIN leave_types t ON t.id = b.leave_type_id
        LEFT JOIN LATERAL (SELECT sum(x.amount) AS total FROM leave_balance_transactions x
                            WHERE x.user_id = b.user_id AND x.leave_type_id = b.leave_type_id
                              AND x.leave_year = b.leave_year AND x.transaction_type = 'ADJUSTMENT') adj ON true
       WHERE b.leave_year = 2026 AND upper(t.code) IN ('ANNUAL','CASUAL','SICK')
      ON CONFLICT (user_id, leave_year, leave_type) DO NOTHING`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS leave_year_balances`);
  }
}
