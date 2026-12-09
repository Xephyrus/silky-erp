import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * BOM explosionMode: LEAF (default flatten) | STOP_AT_MAKE (stocked intermediates).
 */
export class BomExplosionMode1733720000000 implements MigrationInterface {
  name = 'BomExplosionMode1733720000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "boms"
      ADD COLUMN IF NOT EXISTS "explosion_mode" varchar(32) NOT NULL DEFAULT 'LEAF'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "boms" DROP COLUMN IF EXISTS "explosion_mode"
    `);
  }
}
