import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partial payout introduced payroll_runs.paid_amount with a 0 default. Runs
 * that were already PAID before the migration have no paid amount, which makes
 * the UI/reporting show "paid 0 / open full amount". Backfill from line net pay.
 */
export class PayrollPaidAmountBackfill1734140000000
  implements MigrationInterface
{
  name = 'PayrollPaidAmountBackfill1734140000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "payroll_runs" r
      SET "paid_amount" = COALESCE((
        SELECT SUM(l."net_pay")
        FROM "payroll_lines" l
        WHERE l."payroll_run_id" = r."id"
          AND l."tenant_id" = r."tenant_id"
      ), 0)
      WHERE r."status" = 'PAID'
        AND (r."paid_amount" IS NULL OR r."paid_amount" = 0)
    `);
  }

  public async down(): Promise<void> {
    // Historical paid amounts must not be reset.
  }
}
