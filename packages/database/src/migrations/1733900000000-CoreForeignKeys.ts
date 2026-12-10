import type { MigrationInterface, QueryRunner } from 'typeorm';

type ForeignKeySpec = {
  name: string;
  table: string;
  column: string;
  parent: string;
  onDelete?: 'CASCADE' | 'SET NULL' | 'RESTRICT' | 'NO ACTION';
  nullable?: boolean;
};

const FOREIGN_KEYS: ForeignKeySpec[] = [
  {
    name: 'FK_users_organization',
    table: 'users',
    column: 'organization_id',
    parent: 'organizations',
    onDelete: 'SET NULL',
    nullable: true,
  },
  {
    name: 'FK_employees_organization',
    table: 'employees',
    column: 'organization_id',
    parent: 'organizations',
  },
  {
    name: 'FK_employees_user',
    table: 'employees',
    column: 'user_id',
    parent: 'users',
    onDelete: 'SET NULL',
    nullable: true,
  },
  {
    name: 'FK_warehouse_bins_warehouse',
    table: 'warehouse_bins',
    column: 'warehouse_id',
    parent: 'warehouses',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_stock_levels_item',
    table: 'stock_levels',
    column: 'item_id',
    parent: 'items',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_stock_levels_warehouse',
    table: 'stock_levels',
    column: 'warehouse_id',
    parent: 'warehouses',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_stock_levels_bin',
    table: 'stock_levels',
    column: 'bin_id',
    parent: 'warehouse_bins',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_sales_order_lines_order',
    table: 'sales_order_lines',
    column: 'sales_order_id',
    parent: 'sales_orders',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_purchase_order_lines_order',
    table: 'purchase_order_lines',
    column: 'purchase_order_id',
    parent: 'purchase_orders',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_gl_journal_lines_journal',
    table: 'gl_journal_lines',
    column: 'journal_id',
    parent: 'gl_journals',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_sales_payments_invoice',
    table: 'sales_payments',
    column: 'sales_invoice_id',
    parent: 'sales_invoices',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_purchase_payments_invoice',
    table: 'purchase_payments',
    column: 'purchase_invoice_id',
    parent: 'purchase_invoices',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_payroll_lines_run',
    table: 'payroll_lines',
    column: 'payroll_run_id',
    parent: 'payroll_runs',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_sales_return_lines_return',
    table: 'sales_return_lines',
    column: 'sales_return_id',
    parent: 'sales_returns',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_purchase_return_lines_return',
    table: 'purchase_return_lines',
    column: 'purchase_return_id',
    parent: 'purchase_returns',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_stock_transfer_lines_transfer',
    table: 'stock_transfer_lines',
    column: 'stock_transfer_id',
    parent: 'stock_transfers',
    onDelete: 'CASCADE',
  },
  {
    name: 'FK_stocktake_lines_stocktake',
    table: 'stocktake_lines',
    column: 'stocktake_id',
    parent: 'stocktakes',
    onDelete: 'CASCADE',
  },
];

export class CoreForeignKeys1733900000000 implements MigrationInterface {
  name = 'CoreForeignKeys1733900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const spec of FOREIGN_KEYS) {
      await this.assertNoOrphans(queryRunner, spec);
      const existing: unknown[] = await queryRunner.query(
        `SELECT 1 FROM pg_constraint WHERE conname = $1`,
        [spec.name],
      );
      if (existing.length > 0) continue;
      const onDelete = spec.onDelete ? ` ON DELETE ${spec.onDelete}` : '';
      await queryRunner.query(
        `ALTER TABLE "${spec.table}" ADD CONSTRAINT "${spec.name}" FOREIGN KEY ("${spec.column}") REFERENCES "${spec.parent}" ("id")${onDelete}`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const spec of FOREIGN_KEYS) {
      await queryRunner.query(
        `ALTER TABLE "${spec.table}" DROP CONSTRAINT IF EXISTS "${spec.name}"`,
      );
    }
  }

  private async assertNoOrphans(
    queryRunner: QueryRunner,
    spec: ForeignKeySpec,
  ): Promise<void> {
    const nullFilter = spec.nullable
      ? `AND child."${spec.column}" IS NOT NULL`
      : '';
    const rows: unknown[] = await queryRunner.query(
      `SELECT 1 FROM "${spec.table}" child LEFT JOIN "${spec.parent}" parent ON parent."id" = child."${spec.column}" WHERE parent."id" IS NULL ${nullFilter} LIMIT 1`,
    );
    if (rows.length > 0) {
      throw new Error(
        `Cannot add ${spec.name}: orphan rows exist in ${spec.table}.${spec.column}; clean them first`,
      );
    }
  }
}
