import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Foreign cash: GL account currency, journal-line foreign amounts, bank currency.
 */
export class ForeignCashLineBalances1734110000000
  implements MigrationInterface
{
  name = 'ForeignCashLineBalances1734110000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "gl_accounts"
      ADD COLUMN IF NOT EXISTS "currency" varchar(3)
    `);
    await queryRunner.query(`
      ALTER TABLE "gl_journal_lines"
      ADD COLUMN IF NOT EXISTS "foreign_debit" decimal(18,4)
    `);
    await queryRunner.query(`
      ALTER TABLE "gl_journal_lines"
      ADD COLUMN IF NOT EXISTS "foreign_credit" decimal(18,4)
    `);
    await queryRunner.query(`
      ALTER TABLE "gl_journal_lines"
      ADD COLUMN IF NOT EXISTS "exchange_rate" decimal(18,8)
    `);
    await queryRunner.query(`
      ALTER TABLE "bank_accounts"
      ADD COLUMN IF NOT EXISTS "currency" varchar(3) NOT NULL DEFAULT 'CNY'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "bank_accounts" DROP COLUMN IF EXISTS "currency"
    `);
    await queryRunner.query(`
      ALTER TABLE "gl_journal_lines" DROP COLUMN IF EXISTS "exchange_rate"
    `);
    await queryRunner.query(`
      ALTER TABLE "gl_journal_lines" DROP COLUMN IF EXISTS "foreign_credit"
    `);
    await queryRunner.query(`
      ALTER TABLE "gl_journal_lines" DROP COLUMN IF EXISTS "foreign_debit"
    `);
    await queryRunner.query(`
      ALTER TABLE "gl_accounts" DROP COLUMN IF EXISTS "currency"
    `);
  }
}
