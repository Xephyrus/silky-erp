import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Partner payment terms (net N days) + invoice due_date for due-based aging.
 */
export class PaymentTermsDueDate1734350000000 implements MigrationInterface {
  name = 'PaymentTermsDueDate1734350000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "customers"
      ADD COLUMN IF NOT EXISTS "payment_terms_days" integer
    `);
    await queryRunner.query(`
      ALTER TABLE "vendors"
      ADD COLUMN IF NOT EXISTS "payment_terms_days" integer
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_invoices"
      ADD COLUMN IF NOT EXISTS "due_date" varchar(10)
    `);
    await queryRunner.query(`
      ALTER TABLE "purchase_invoices"
      ADD COLUMN IF NOT EXISTS "due_date" varchar(10)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_invoices"
      DROP COLUMN IF EXISTS "due_date"
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_invoices"
      DROP COLUMN IF EXISTS "due_date"
    `);
    await queryRunner.query(`
      ALTER TABLE "vendors"
      DROP COLUMN IF EXISTS "payment_terms_days"
    `);
    await queryRunner.query(`
      ALTER TABLE "customers"
      DROP COLUMN IF EXISTS "payment_terms_days"
    `);
  }
}
