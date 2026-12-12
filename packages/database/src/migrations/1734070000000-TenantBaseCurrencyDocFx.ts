import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tenant functional currency + document FX fields on AR/AP docs and payments.
 */
export class TenantBaseCurrencyDocFx1734070000000
  implements MigrationInterface
{
  name = 'TenantBaseCurrencyDocFx1734070000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "tenants"
      ADD COLUMN IF NOT EXISTS "base_currency" varchar(3) NOT NULL DEFAULT 'CNY'
    `);

    const docTables = [
      'sales_invoices',
      'purchase_invoices',
      'sales_credit_notes',
      'purchase_debit_notes',
      'sales_payments',
      'purchase_payments',
      'sales_credit_note_payments',
      'purchase_debit_note_payments',
    ];
    for (const table of docTables) {
      await queryRunner.query(`
        ALTER TABLE "${table}"
        ADD COLUMN IF NOT EXISTS "currency" varchar(3) NOT NULL DEFAULT 'CNY'
      `);
      await queryRunner.query(`
        ALTER TABLE "${table}"
        ADD COLUMN IF NOT EXISTS "exchange_rate" numeric(18,8) NOT NULL DEFAULT 1
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const docTables = [
      'sales_invoices',
      'purchase_invoices',
      'sales_credit_notes',
      'purchase_debit_notes',
      'sales_payments',
      'purchase_payments',
      'sales_credit_note_payments',
      'purchase_debit_note_payments',
    ];
    for (const table of docTables) {
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP COLUMN IF EXISTS "exchange_rate"`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP COLUMN IF EXISTS "currency"`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP COLUMN IF EXISTS "base_currency"`,
    );
  }
}
