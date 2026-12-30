import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { PurchaseOrderStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'purchase_orders' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'salesOrderId'])
export class PurchaseOrderEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  /** Optional link when created from a DRAFT sales order shortage. */
  @Column({ name: 'sales_order_id', type: 'varchar', length: 36, nullable: true })
  salesOrderId!: string | null;

  /** Receiving warehouse locked on first receive. */
  @Column({ name: 'warehouse_id', type: 'varchar', length: 36, nullable: true })
  warehouseId!: string | null;

  /**
   * When set, this PO tracks subcontract processing fees for AP only —
   * stock moves belong to the subcontract order (normal receive is blocked).
   */
  @Column({
    name: 'subcontract_order_id',
    type: 'varchar',
    length: 36,
    nullable: true,
  })
  subcontractOrderId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: PurchaseOrderStatus;

  @Column({ name: 'ordered_at', type: dateTimeType(), nullable: true })
  orderedAt!: Date | null;
}

@Entity({ name: 'purchase_order_lines' })
export class PurchaseOrderLineEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36 })
  @ForeignKey(() => PurchaseOrderEntity, {
    name: 'FK_purchase_order_lines_order',
    onDelete: 'CASCADE',
  })
  purchaseOrderId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  /** Optional audit link to the source sales order line. */
  @Column({ name: 'sales_order_line_id', type: 'varchar', length: 36, nullable: true })
  salesOrderLineId!: string | null;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'received_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  receivedQuantity!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;

  /**
   * Per-receive cost batches blended into item.unitCost (qty × PO price + landed share).
   * LIFO-consumed on unreceive. null/[] with received qty = legacy (price-only fallback).
   */
  @Column({
    name: 'receive_cost_layers',
    type: 'simple-json',
    nullable: true,
  })
  receiveCostLayers!: Array<{ quantity: number; costAmount: number }> | null;
}
