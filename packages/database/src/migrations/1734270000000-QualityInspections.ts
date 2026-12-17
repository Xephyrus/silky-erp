import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase-lite quality inspections + item.inspection_required flag.
 * Inbound for inspection-required items holds ATP until pass/fail.
 */
export class QualityInspections1734270000000 implements MigrationInterface {
  name = 'QualityInspections1734270000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "items"
      ADD COLUMN IF NOT EXISTS "inspection_required" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "quality_inspections" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "number" varchar(64) NOT NULL,
        "warehouse_id" varchar(36) NOT NULL,
        "item_id" varchar(36) NOT NULL,
        "quantity" decimal(18,4) NOT NULL,
        "bin_id" varchar(36) NOT NULL,
        "lot_code" varchar(64) NOT NULL DEFAULT '',
        "source_type" varchar(32) NOT NULL,
        "source_id" varchar(36) NOT NULL,
        "source_line_id" varchar(36),
        "status" varchar(32) NOT NULL,
        "notes" varchar(200),
        "serial_numbers_json" text,
        CONSTRAINT "PK_quality_inspections" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_quality_inspections_tenant_number"
      ON "quality_inspections" ("tenant_id", "number")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_quality_inspections_tenant_status"
      ON "quality_inspections" ("tenant_id", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_quality_inspections_tenant_source"
      ON "quality_inspections" ("tenant_id", "source_type", "source_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "quality_inspections"`);
    await queryRunner.query(`
      ALTER TABLE "items"
      DROP COLUMN IF EXISTS "inspection_required"
    `);
  }
}
