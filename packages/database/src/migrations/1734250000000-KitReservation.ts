import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Soft kit reservation qty on work-order lines (WO kit lock lite).
 */
export class KitReservation1734250000000 implements MigrationInterface {
  name = 'KitReservation1734250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_lines"
      ADD COLUMN IF NOT EXISTS "reserved_quantity" decimal(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_lines"
      DROP COLUMN IF EXISTS "reserved_quantity"
    `);
  }
}
