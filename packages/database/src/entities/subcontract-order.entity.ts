import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { SubcontractOrderStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { PurchaseOrderEntity } from './purchase-order.entity.js';
import { VendorEntity } from './vendor.entity.js';

@Entity({ name: 'subcontract_orders' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'purchaseOrderId'])
export class SubcontractOrderEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  @ForeignKey(() => VendorEntity, {
    name: 'FK_subcontract_orders_vendor',
    onDelete: 'RESTRICT',
  })
  vendorId!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  /** Finished-good item received from the vendor. */
  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'bom_id', type: 'varchar', length: 36 })
  bomId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: SubcontractOrderStatus;

  @Column({ name: 'planned_quantity', type: 'decimal', precision: 18, scale: 4 })
  plannedQuantity!: string;

  @Column({
    name: 'completed_quantity',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  completedQuantity!: string;

  /** Processing fee per FG unit (doc currency / base). */
  @Column({
    name: 'processing_unit_price',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  processingUnitPrice!: string;

  /** Capitalized material + fee sitting in WIP (1403). */
  @Column({
    name: 'wip_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  wipAmount!: string;

  /**
   * Cumulative WIP released into FG on receive (kept for reporting).
   * Reversible cost lives in completedCostLayers, so a legitimate zero-cost
   * receipt is distinguishable from legacy rows without any snapshot.
   */
  @Column({
    name: 'completed_cost_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  completedCostAmount!: string;

  /**
   * Per-receive-event cost layers {quantity, costAmount}, LIFO-consumed by
   * unreceive. Null/[] means legacy (no post-migration receipt snapshot).
   */
  @Column({
    name: 'completed_cost_layers',
    type: 'simple-json',
    nullable: true,
  })
  completedCostLayers!: Array<{ quantity: number; costAmount: number }> | null;

  /** Monotonic seq for subcontract_* GL sourceId. */
  @Column({ name: 'gl_event_seq', type: 'int', default: 0 })
  glEventSeq!: number;

  /** Linked DRAFT/firm PO for processing fee AP (inventory owned by subcontract). */
  @Column({
    name: 'purchase_order_id',
    type: 'varchar',
    length: 36,
    nullable: true,
  })
  @ForeignKey(() => PurchaseOrderEntity, {
    name: 'FK_subcontract_orders_purchase_order',
    onDelete: 'SET NULL',
  })
  purchaseOrderId!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  notes!: string | null;

  /** Optional promised finish date (YYYY-MM-DD). */
  @Column({ name: 'due_date', type: 'varchar', length: 10, nullable: true })
  dueDate!: string | null;
}

@Entity({ name: 'subcontract_order_lines' })
export class SubcontractOrderLineEntity extends TenantBaseEntity {
  @Column({ name: 'subcontract_order_id', type: 'varchar', length: 36 })
  @ForeignKey(() => SubcontractOrderEntity, {
    name: 'FK_subcontract_order_lines_order',
    onDelete: 'CASCADE',
  })
  subcontractOrderId!: string;

  @Column({ name: 'component_item_id', type: 'varchar', length: 36 })
  componentItemId!: string;

  @Column({ name: 'required_quantity', type: 'decimal', precision: 18, scale: 4 })
  requiredQuantity!: string;

  @Column({
    name: 'issued_quantity',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  issuedQuantity!: string;

  /**
   * Snapshotted material WIP for this line's issued qty (firm PO price on issue).
   * Unissue/cancel reverse from this amount.
   */
  @Column({
    name: 'issued_wip_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  issuedWipAmount!: string;

  /**
   * LIFO material WIP cost batches (firm PO price on each issue).
   * Zero-amount layers are explicit zero-cost issues; null/[] on a row with
   * issued quantity is legacy data without a snapshot.
   */
  @Column({
    name: 'issued_wip_layers',
    type: 'simple-json',
    nullable: true,
  })
  issuedWipLayers!: Array<{ quantity: number; wipAmount: number }> | null;
}
