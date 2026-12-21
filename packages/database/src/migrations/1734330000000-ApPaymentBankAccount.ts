import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional bank account on AP invoice / debit-note payments.
 * Null continues to post against default cash GL 1001.
 */
export class ApPaymentBankAccount1734330000000 implements MigrationInterface {
  name = 'ApPaymentBankAccount1734330000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_payments"
      ADD COLUMN IF NOT EXISTS "bank_account_id" varchar(36)
    `);
    await queryRunner.query(`
      ALTER TABLE "purchase_debit_note_payments"
      ADD COLUMN IF NOT EXISTS "bank_account_id" varchar(36)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "purchase_debit_note_payments"
      DROP COLUMN IF EXISTS "bank_account_id"
    `);
    await queryRunner.query(`
      ALTER TABLE "purchase_payments"
      DROP COLUMN IF EXISTS "bank_account_id"
    `);
  }
}
