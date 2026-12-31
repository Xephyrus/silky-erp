import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-decision layers for exact LIFO undo of QI pass/fail.
 * Legacy rows keep null layers and cannot undoPass/undoFail.
 */
export class QualityDecisionLayers1734530000000 implements MigrationInterface {
  name = 'QualityDecisionLayers1734530000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      ADD COLUMN IF NOT EXISTS "decision_layers_json" text
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "quality_inspections"
      DROP COLUMN IF EXISTS "decision_layers_json"
    `);
  }
}
