import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase-lite WO scrap: track scraped FG qty against planned (with completed).
 */
export class WorkOrderScrapedQuantity1734280000000
  implements MigrationInterface
{
  name = 'WorkOrderScrapedQuantity1734280000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "scraped_quantity" decimal(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      DROP COLUMN IF EXISTS "scraped_quantity"
    `);
  }
}
