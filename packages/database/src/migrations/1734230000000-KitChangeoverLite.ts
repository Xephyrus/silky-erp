import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Work-center changeover minutes between consecutive different WOs (APS lite).
 */
export class KitChangeoverLite1734230000000 implements MigrationInterface {
  name = 'KitChangeoverLite1734230000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_centers"
      ADD COLUMN IF NOT EXISTS "changeover_minutes" decimal(18,4) NOT NULL DEFAULT 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "work_centers"
      DROP COLUMN IF EXISTS "changeover_minutes"
    `);
  }
}
