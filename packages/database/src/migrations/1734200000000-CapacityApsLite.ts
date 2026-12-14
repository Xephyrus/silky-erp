import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Work-order dueDate + operation scheduled_segments for APS lite
 * (finite backward + cross-day split).
 */
export class CapacityApsLite1734200000000 implements MigrationInterface {
  name = 'CapacityApsLite1734200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      ADD COLUMN IF NOT EXISTS "due_date" varchar(10)
    `);
    await queryRunner.query(`
      ALTER TABLE "work_order_operations"
      ADD COLUMN IF NOT EXISTS "scheduled_segments" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_order_operations"
      DROP COLUMN IF EXISTS "scheduled_segments"
    `);
    await queryRunner.query(`
      ALTER TABLE "work_orders"
      DROP COLUMN IF EXISTS "due_date"
    `);
  }
}
