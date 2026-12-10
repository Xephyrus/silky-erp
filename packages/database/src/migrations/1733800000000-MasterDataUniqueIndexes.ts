import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Database-level uniqueness for master data. Application services already
 * check before insert, but concurrent requests could otherwise create
 * duplicate tenant codes/emails/SKUs.
 *
 * The migration refuses to run while duplicates exist so operators can clean
 * them deliberately instead of losing rows during index creation.
 */
export class MasterDataUniqueIndexes1733800000000 implements MigrationInterface {
  name = 'MasterDataUniqueIndexes1733800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.assertNoDuplicates(queryRunner, 'users', [
      'tenant_id',
      'email',
    ]);
    await this.assertNoDuplicates(queryRunner, 'items', ['tenant_id', 'sku']);
    await this.assertNoDuplicates(queryRunner, 'customers', [
      'tenant_id',
      'code',
    ]);
    await this.assertNoDuplicates(queryRunner, 'vendors', [
      'tenant_id',
      'code',
    ]);
    await this.assertNoDuplicates(queryRunner, 'warehouses', [
      'tenant_id',
      'code',
    ]);
    await this.assertNoDuplicates(queryRunner, 'organizations', [
      'tenant_id',
      'code',
    ]);
    await this.assertNoDuplicates(queryRunner, 'price_lists', [
      'tenant_id',
      'code',
    ]);
    await this.assertNoDuplicates(queryRunner, 'roles', ['tenant_id', 'code']);
    await this.assertNoDuplicates(queryRunner, 'permissions', [
      'resource',
      'action',
    ]);

    await this.createUniqueIndex(
      queryRunner,
      'UQ_users_tenant_email',
      'users',
      ['tenant_id', 'email'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_items_tenant_sku',
      'items',
      ['tenant_id', 'sku'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_customers_tenant_code',
      'customers',
      ['tenant_id', 'code'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_vendors_tenant_code',
      'vendors',
      ['tenant_id', 'code'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_warehouses_tenant_code',
      'warehouses',
      ['tenant_id', 'code'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_organizations_tenant_code',
      'organizations',
      ['tenant_id', 'code'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_price_lists_tenant_code',
      'price_lists',
      ['tenant_id', 'code'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_roles_tenant_code',
      'roles',
      ['tenant_id', 'code'],
    );
    await this.createUniqueIndex(
      queryRunner,
      'UQ_permissions_resource_action',
      'permissions',
      ['resource', 'action'],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const name of [
      'UQ_users_tenant_email',
      'UQ_items_tenant_sku',
      'UQ_customers_tenant_code',
      'UQ_vendors_tenant_code',
      'UQ_warehouses_tenant_code',
      'UQ_organizations_tenant_code',
      'UQ_price_lists_tenant_code',
      'UQ_roles_tenant_code',
      'UQ_permissions_resource_action',
    ]) {
      await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`);
    }
  }

  private async assertNoDuplicates(
    queryRunner: QueryRunner,
    table: string,
    columns: string[],
  ): Promise<void> {
    const columnList = columns.map((column) => `"${column}"`).join(', ');
    const rows: unknown[] = await queryRunner.query(
      `SELECT ${columnList} FROM "${table}" GROUP BY ${columnList} HAVING COUNT(*) > 1 LIMIT 1`,
    );
    if (rows.length > 0) {
      throw new Error(
        `Cannot add unique index on ${table} (${columns.join(', ')}): duplicate rows exist; clean them first`,
      );
    }
  }

  private async createUniqueIndex(
    queryRunner: QueryRunner,
    name: string,
    table: string,
    columns: string[],
  ): Promise<void> {
    const columnList = columns.map((column) => `"${column}"`).join(', ');
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "${name}" ON "${table}" (${columnList})`,
    );
  }
}
