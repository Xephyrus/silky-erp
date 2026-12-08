import { Column, Entity, Index } from 'typeorm';
import type { WorkOrderStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'work_orders' })
@Index(['tenantId', 'number'], { unique: true })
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

  @Column({ type: 'varchar', length: 32 })
  status!: WorkOrderStatus;

  @Column({ name: 'planned_quantity', type: 'decimal', precision: 18, scale: 4 })
  plannedQuantity!: string;

  @Column({ name: 'completed_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  completedQuantity!: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  notes!: string | null;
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
}
