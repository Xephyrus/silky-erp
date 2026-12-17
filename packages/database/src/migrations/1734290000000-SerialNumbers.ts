import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase-lite serial numbers + item.serial_tracked flag.
 * PO receive / SO ship / stock adjust require matching SN count when tracked.
 */
export class SerialNumbers1734290000000 implements MigrationInterface {
  name = 'SerialNumbers1734290000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "items"
      ADD COLUMN IF NOT EXISTS "serial_tracked" boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "serial_numbers" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP,
        "code" varchar(128) NOT NULL,
        "item_id" varchar(36) NOT NULL,
        "warehouse_id" varchar(36) NOT NULL,
        "bin_id" varchar(36) NOT NULL,
        "lot_code" varchar(64) NOT NULL DEFAULT '',
        "status" varchar(32) NOT NULL,
        "inbound_source_type" varchar(32) NOT NULL,
        "inbound_source_id" varchar(36) NOT NULL,
        "inbound_source_line_id" varchar(36),
        "outbound_source_type" varchar(32),
        "outbound_source_id" varchar(36),
        "outbound_source_line_id" varchar(36),
        CONSTRAINT "PK_serial_numbers" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_serial_numbers_tenant_code"
      ON "serial_numbers" ("tenant_id", "code")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_serial_numbers_tenant_item_status"
      ON "serial_numbers" ("tenant_id", "item_id", "status")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_serial_numbers_tenant_warehouse"
      ON "serial_numbers" ("tenant_id", "warehouse_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "serial_numbers"`);
    await queryRunner.query(`
      ALTER TABLE "items"
      DROP COLUMN IF EXISTS "serial_tracked"
    `);
  }
}
