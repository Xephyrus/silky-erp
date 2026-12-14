import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Inventory master uniqueness only among live rows (deleted_at IS NULL),
 * so soft-deleted sku/code can be recreated.
 */
export class SoftDeletePartialUniques1734210000000
  implements MigrationInterface
{
  name = 'SoftDeletePartialUniques1734210000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.dropIndexIfExists(queryRunner, 'UQ_items_tenant_sku');
    await this.dropIndexIfExists(queryRunner, 'UQ_items_tenant_sku_alive');
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_items_tenant_sku_alive"
      ON "items" ("tenant_id", "sku")
      WHERE "deleted_at" IS NULL
    `);

    await this.dropIndexIfExists(queryRunner, 'UQ_warehouses_tenant_code');
    await this.dropIndexIfExists(queryRunner, 'UQ_warehouses_tenant_code_alive');
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_warehouses_tenant_code_alive"
      ON "warehouses" ("tenant_id", "code")
      WHERE "deleted_at" IS NULL
    `);

    await this.dropMatchingUniqueIndexes(
      queryRunner,
      'warehouse_bins',
      ['tenant_id', 'warehouse_id', 'code'],
    );
    await this.dropIndexIfExists(
      queryRunner,
      'UQ_warehouse_bins_tenant_wh_code_alive',
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_warehouse_bins_tenant_wh_code_alive"
      ON "warehouse_bins" ("tenant_id", "warehouse_id", "code")
      WHERE "deleted_at" IS NULL
    `);

    await this.dropMatchingUniqueIndexes(queryRunner, 'lots', [
      'tenant_id',
      'item_id',
      'code',
    ]);
    await this.dropIndexIfExists(queryRunner, 'UQ_lots_tenant_item_code_alive');
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_lots_tenant_item_code_alive"
      ON "lots" ("tenant_id", "item_id", "code")
      WHERE "deleted_at" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.dropIndexIfExists(queryRunner, 'UQ_lots_tenant_item_code_alive');
    await this.dropIndexIfExists(
      queryRunner,
      'UQ_warehouse_bins_tenant_wh_code_alive',
    );
    await this.dropIndexIfExists(
      queryRunner,
      'UQ_warehouses_tenant_code_alive',
    );
    await this.dropIndexIfExists(queryRunner, 'UQ_items_tenant_sku_alive');

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_items_tenant_sku"
      ON "items" ("tenant_id", "sku")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_warehouses_tenant_code"
      ON "warehouses" ("tenant_id", "code")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_warehouse_bins_tenant_wh_code"
      ON "warehouse_bins" ("tenant_id", "warehouse_id", "code")
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_lots_tenant_item_code"
      ON "lots" ("tenant_id", "item_id", "code")
    `);
  }

  private async dropIndexIfExists(
    queryRunner: QueryRunner,
    name: string,
  ): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`);
  }

  /**
   * Drop unique indexes whose column list matches (handles TypeORM auto names).
   */
  private async dropMatchingUniqueIndexes(
    queryRunner: QueryRunner,
    table: string,
    columns: string[],
  ): Promise<void> {
    const rows: Array<{ indexname: string; indexdef: string }> =
      await queryRunner.query(
        `
        SELECT i.relname AS indexname, pg_get_indexdef(i.oid) AS indexdef
        FROM pg_class t
        JOIN pg_index x ON x.indrelid = t.oid
        JOIN pg_class i ON i.oid = x.indexrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE t.relkind = 'r'
          AND n.nspname = current_schema()
          AND t.relname = $1
          AND x.indisunique = true
        `,
        [table],
      );
    const needle = columns.map((c) => `"${c}"`).join(', ');
    for (const row of rows) {
      if (!row.indexdef?.includes(needle)) continue;
      // Keep PK
      if (/PRIMARY KEY/i.test(row.indexdef)) continue;
      await this.dropIndexIfExists(queryRunner, row.indexname);
    }
  }
}
