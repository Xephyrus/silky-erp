import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Quality concessions / partial release: cumulative accepted, rejected and
 * concession quantities plus per-serial incremental decisions. Existing
 * PASSED/FAILED rows are backfilled so no historical row looks unresolved.
 */
export class QualityPartialRelease1734410000000 implements MigrationInterface {
  name = 'QualityPartialRelease1734410000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      ADD COLUMN IF NOT EXISTS "accepted_quantity" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      ADD COLUMN IF NOT EXISTS "rejected_quantity" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      ADD COLUMN IF NOT EXISTS "concession_quantity" decimal(18,4) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      ADD COLUMN IF NOT EXISTS "serial_decisions_json" text
    `);
    await queryRunner.query(`
      UPDATE "quality_inspections"
      SET "accepted_quantity" = "quantity"
      WHERE "status" = 'PASSED'
    `);
    await queryRunner.query(`
      UPDATE "quality_inspections"
      SET "rejected_quantity" = "quantity"
      WHERE "status" = 'FAILED'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      DROP COLUMN IF EXISTS "serial_decisions_json"
    `);
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      DROP COLUMN IF EXISTS "concession_quantity"
    `);
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      DROP COLUMN IF EXISTS "rejected_quantity"
    `);
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      DROP COLUMN IF EXISTS "accepted_quantity"
    `);
  }
}
