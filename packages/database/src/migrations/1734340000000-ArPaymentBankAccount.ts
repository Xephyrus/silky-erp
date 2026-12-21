import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional bank account on AR invoice / credit-note payments.
 * Null continues to post against default cash GL 1001.
 */
export class ArPaymentBankAccount1734340000000 implements MigrationInterface {
  name = 'ArPaymentBankAccount1734340000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sales_payments"
      ADD COLUMN IF NOT EXISTS "bank_account_id" varchar(36)
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_credit_note_payments"
      ADD COLUMN IF NOT EXISTS "bank_account_id" varchar(36)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "sales_credit_note_payments"
      DROP COLUMN IF EXISTS "bank_account_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "sales_payments"
      DROP COLUMN IF EXISTS "bank_account_id"
    `);
  }
}
