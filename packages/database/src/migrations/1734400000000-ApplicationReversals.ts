import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Audit-preserving reversal of advance/CN/DN applications. A non-null
 * reversed_at removes the application from current open allocations while
 * keeping the original row and its GL journal history intact.
 */
export class ApplicationReversals1734400000000 implements MigrationInterface {
  name = 'ApplicationReversals1734400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "customer_advance_applications"
      ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMP
    `);
    await queryRunner.query(`
      ALTER TABLE "vendor_advance_applications"
      ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMP
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_credit_note_applications"
      ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMP
    `);
    await queryRunner.query(`
      ALTER TABLE "purchase_debit_note_applications"
      ADD COLUMN IF NOT EXISTS "reversed_at" TIMESTAMP
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_debit_note_applications"
      DROP COLUMN IF EXISTS "reversed_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_credit_note_applications"
      DROP COLUMN IF EXISTS "reversed_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "vendor_advance_applications"
      DROP COLUMN IF EXISTS "reversed_at"
    `);
    await queryRunner.query(`
      ALTER TABLE "customer_advance_applications"
      DROP COLUMN IF EXISTS "reversed_at"
    `);
  }
}
