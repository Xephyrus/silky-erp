import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phase-lite routing: work centers + routings/operations + WO operation snapshots.
 */
export class RoutingWorkCenters1733940000000 implements MigrationInterface {
  name = 'RoutingWorkCenters1733940000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "work_centers" (
        "id" varchar(36) PRIMARY KEY,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP NULL,
        "code" varchar(64) NOT NULL,
        "name" varchar(200) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_work_centers_tenant_code"
      ON "work_centers" ("tenant_id", "code")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "routings" (
        "id" varchar(36) PRIMARY KEY,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP NULL,
        "code" varchar(64) NOT NULL,
        "name" varchar(200) NOT NULL,
        "item_id" varchar(36) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_routings_tenant_code"
      ON "routings" ("tenant_id", "code")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "routing_operations" (
        "id" varchar(36) PRIMARY KEY,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP NULL,
        "routing_id" varchar(36) NOT NULL,
        "sequence" integer NOT NULL,
        "work_center_id" varchar(36) NOT NULL,
        "name" varchar(200) NOT NULL,
        "setup_minutes" decimal(18,4) NOT NULL DEFAULT 0,
        "run_minutes_per_unit" decimal(18,4) NOT NULL DEFAULT 0
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_routing_ops_tenant_routing_seq"
      ON "routing_operations" ("tenant_id", "routing_id", "sequence")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "work_order_operations" (
        "id" varchar(36) PRIMARY KEY,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP NULL,
        "work_order_id" varchar(36) NOT NULL,
        "sequence" integer NOT NULL,
        "work_center_id" varchar(36) NOT NULL,
        "work_center_code" varchar(64) NOT NULL,
        "name" varchar(200) NOT NULL,
        "setup_minutes" decimal(18,4) NOT NULL DEFAULT 0,
        "run_minutes_per_unit" decimal(18,4) NOT NULL DEFAULT 0,
        "status" varchar(32) NOT NULL DEFAULT 'PENDING'
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_wo_ops_tenant_wo_seq"
      ON "work_order_operations" ("tenant_id", "work_order_id", "sequence")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "work_order_operations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "routing_operations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "routings"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "work_centers"`);
  }
}
