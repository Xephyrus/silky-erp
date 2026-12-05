import { Column, Entity, Index } from 'typeorm';
import type { PurchaseOrderStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'purchase_orders' })
@Index(['tenantId', 'number'], { unique: true })
export class PurchaseOrderEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  /** Receiving warehouse locked on first receive. */
  @Column({ name: 'warehouse_id', type: 'varchar', length: 36, nullable: true })
  warehouseId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: PurchaseOrderStatus;

  @Column({ name: 'ordered_at', type: dateTimeType(), nullable: true })
  orderedAt!: Date | null;
}

@Entity({ name: 'purchase_order_lines' })
export class PurchaseOrderLineEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36 })
  purchaseOrderId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'received_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  receivedQuantity!: string;

  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;
}
