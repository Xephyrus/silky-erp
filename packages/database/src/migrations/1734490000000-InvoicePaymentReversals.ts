import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Soft-reverse for SI/PI cash payments. A non-null reversed_at removes the
 * payment from open allocations while keeping the row and GL history.
 */
export class InvoicePaymentReversals1734490000000 implements MigrationInterface {
  name = 'InvoicePaymentReversals1734490000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sales_payments"
      ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMPTZ
    `);
    await queryRunner.query(`
      ALTER TABLE "purchase_payments"
      ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMPTZ
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_payments"
      DROP COLUMN IF EXISTS "reversed_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_payments"
      DROP COLUMN IF EXISTS "reversed_at"
    `);
  }
}
