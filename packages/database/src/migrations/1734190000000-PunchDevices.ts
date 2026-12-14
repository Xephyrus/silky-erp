import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Punch device registry + widen punch_events.source for DEVICE:<code>.
 */
export class PunchDevices1734190000000 implements MigrationInterface {
  name = 'PunchDevices1734190000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "punch_devices" (
        "id" varchar(36) NOT NULL,
        "tenant_id" varchar(36) NOT NULL,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMPTZ,
        "code" varchar(64) NOT NULL,
        "name" varchar(200) NOT NULL,
        "vendor_format" varchar(32) NOT NULL DEFAULT 'GENERIC',
        "token_hash" varchar(64) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_punch_devices" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_punch_devices_tenant_code"
      ON "punch_devices" ("tenant_id", "code")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_punch_devices_token_hash"
      ON "punch_devices" ("token_hash")
    `);
    await queryRunner.query(`
      ALTER TABLE "punch_events"
      ALTER COLUMN "source" TYPE varchar(96)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "punch_events"
      ALTER COLUMN "source" TYPE varchar(32)
    `);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_punch_devices_token_hash"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_punch_devices_tenant_code"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "punch_devices"`);
  }
}
