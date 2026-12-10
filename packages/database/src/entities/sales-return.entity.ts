import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { SalesReturnStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'sales_returns' })
@Index(['tenantId', 'number'], { unique: true })
export class SalesReturnEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  @Column({ name: 'sales_order_id', type: 'varchar', length: 36, nullable: true })
  salesOrderId!: string | null;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36, nullable: true })
  warehouseId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: SalesReturnStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ name: 'received_at', type: dateTimeType(), nullable: true })
  receivedAt!: Date | null;
}

@Entity({ name: 'sales_return_lines' })
export class SalesReturnLineEntity extends TenantBaseEntity {
  @Column({ name: 'sales_return_id', type: 'varchar', length: 36 })
  @ForeignKey(() => SalesReturnEntity, {
    name: 'FK_sales_return_lines_return',
    onDelete: 'CASCADE',
  })
  salesReturnId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'received_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  receivedQuantity!: string;

  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;

  @Column({ name: 'sales_order_line_id', type: 'varchar', length: 36, nullable: true })
  salesOrderLineId!: string | null;
}
