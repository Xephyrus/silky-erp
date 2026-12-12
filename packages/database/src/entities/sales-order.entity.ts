import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { SalesOrderStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'sales_orders' })
@Index(['tenantId', 'number'], { unique: true })
export class SalesOrderEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  /** Fulfillment warehouse locked at confirm (reservation target). */
  @Column({ name: 'warehouse_id', type: 'varchar', length: 36, nullable: true })
  warehouseId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: SalesOrderStatus;

  /** Monotonic seq for sales_order_ship / sales_order_unship sourceId. */
  @Column({ name: 'gl_event_seq', type: 'int', default: 0 })
  glEventSeq!: number;

  @Column({ name: 'ordered_at', type: dateTimeType(), nullable: true })
  orderedAt!: Date | null;
}

@Entity({ name: 'sales_order_lines' })
export class SalesOrderLineEntity extends TenantBaseEntity {
  @Column({ name: 'sales_order_id', type: 'varchar', length: 36 })
  @ForeignKey(() => SalesOrderEntity, {
    name: 'FK_sales_order_lines_order',
    onDelete: 'CASCADE',
  })
  salesOrderId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'shipped_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  shippedQuantity!: string;

  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;

  /** Cumulative COGS of still-shipped quantity, snapshotted at ship time. */
  @Column({
    name: 'cogs_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  cogsAmount!: string;
}
