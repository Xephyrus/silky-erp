import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { PurchaseReturnStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'purchase_returns' })
@Index(['tenantId', 'number'], { unique: true })
export class PurchaseReturnEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36, nullable: true })
  purchaseOrderId!: string | null;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36, nullable: true })
  warehouseId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: PurchaseReturnStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ name: 'returned_at', type: dateTimeType(), nullable: true })
  returnedAt!: Date | null;
}

@Entity({ name: 'purchase_return_lines' })
export class PurchaseReturnLineEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_return_id', type: 'varchar', length: 36 })
  @ForeignKey(() => PurchaseReturnEntity, {
    name: 'FK_purchase_return_lines_return',
    onDelete: 'CASCADE',
  })
  purchaseReturnId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'returned_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  returnedQuantity!: string;

  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;

  @Column({ name: 'purchase_order_line_id', type: 'varchar', length: 36, nullable: true })
  purchaseOrderLineId!: string | null;
}
