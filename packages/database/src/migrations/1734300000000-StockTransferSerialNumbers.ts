import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Persist serial codes on stock transfer lines for issue→transit→receive relocate.
 */
export class StockTransferSerialNumbers1734300000000
  implements MigrationInterface
{
  name = 'StockTransferSerialNumbers1734300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "stock_transfer_lines"
      ADD COLUMN IF NOT EXISTS "serial_numbers_json" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "stock_transfer_lines"
      DROP COLUMN IF EXISTS "serial_numbers_json"
    `);
  }
}
