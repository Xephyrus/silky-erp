import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { WorkOrderStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { SalesOrderEntity, SalesOrderLineEntity } from './sales-order.entity.js';

@Entity({ name: 'work_orders' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'salesOrderLineId'])
export class WorkOrderEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  /** Finished-good item. */
  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'bom_id', type: 'varchar', length: 36 })
  bomId!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  /** Optional peg to a firm sales order (same warehouse). */
  @Column({ name: 'sales_order_id', type: 'varchar', length: 36, nullable: true })
  @ForeignKey(() => SalesOrderEntity, {
    name: 'FK_work_orders_sales_order',
    onDelete: 'SET NULL',
  })
  salesOrderId!: string | null;

  /** Optional peg to a specific SO line (FG must match). */
  @Column({
    name: 'sales_order_line_id',
    type: 'varchar',
    length: 36,
    nullable: true,
  })
  @ForeignKey(() => SalesOrderLineEntity, {
    name: 'FK_work_orders_sales_order_line',
    onDelete: 'SET NULL',
  })
  salesOrderLineId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: WorkOrderStatus;

  @Column({ name: 'planned_quantity', type: 'decimal', precision: 18, scale: 4 })
  plannedQuantity!: string;

  @Column({ name: 'completed_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  completedQuantity!: string;

  /** Scraped FG qty (WIP written off; no FG inbound). */
  @Column({ name: 'scraped_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  scrapedQuantity!: string;

  /** Capitalized material cost sitting in WIP (1403). */
  @Column({
    name: 'wip_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  wipAmount!: string;

  /**
   * Cumulative WIP released into FG on complete (kept for reporting).
   * Reversible cost lives in completedCostLayers, so a legitimate zero-cost
   * completion is distinguishable from legacy rows without any snapshot.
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
   * Cumulative WIP written off on scrap (kept for reporting).
   * Reversible cost lives in scrapedCostLayers.
   */
  @Column({
    name: 'scraped_cost_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  scrapedCostAmount!: string;

  /**
   * Per-complete-event cost layers {quantity, costAmount}, LIFO-consumed by
   * uncomplete. Null/[] means legacy (no post-migration completion snapshot).
   */
  @Column({
    name: 'completed_cost_layers',
    type: 'simple-json',
    nullable: true,
  })
  completedCostLayers!: Array<{ quantity: number; costAmount: number }> | null;

  /**
   * Per-scrap-event cost layers {quantity, costAmount}, LIFO-consumed by
   * unscrap. Null/[] means legacy (no post-migration scrap snapshot).
   */
  @Column({
    name: 'scraped_cost_layers',
    type: 'simple-json',
    nullable: true,
  })
  scrapedCostLayers!: Array<{ quantity: number; costAmount: number }> | null;

  /** Monotonic seq for work_order_issue / work_order_complete sourceId. */
  @Column({ name: 'gl_event_seq', type: 'int', default: 0 })
  glEventSeq!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  notes!: string | null;

  /** Optional promised finish date (YYYY-MM-DD); BACKWARD APS anchor. */
  @Column({ name: 'due_date', type: 'varchar', length: 10, nullable: true })
  dueDate!: string | null;

  /**
   * Soft kit-lock intent. Survives issue (when line reserved drops to 0) so
   * unissue can re-reserve returned components. Cleared on unlock/cancel/complete.
   */
  @Column({ name: 'kit_locked', type: 'boolean', default: false })
  kitLocked!: boolean;
}

@Entity({ name: 'work_order_lines' })
export class WorkOrderLineEntity extends TenantBaseEntity {
  @Column({ name: 'work_order_id', type: 'varchar', length: 36 })
  workOrderId!: string;

  @Column({ name: 'component_item_id', type: 'varchar', length: 36 })
  componentItemId!: string;

  @Column({ name: 'required_quantity', type: 'decimal', precision: 18, scale: 4 })
  requiredQuantity!: string;

  @Column({ name: 'issued_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  issuedQuantity!: string;

  /**
   * Snapshotted material WIP capitalized for this line's issued qty
   * (at last firm PO price on each issue). Unissue/cancel reverse from this.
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

  /**
   * Soft-reserved ATP for kit lock (warehouse FIFO on stock_levels.reserved).
   * Decremented on issue; cleared on unlock/cancel.
   */
  @Column({
    name: 'reserved_quantity',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  reservedQuantity!: string;
}
