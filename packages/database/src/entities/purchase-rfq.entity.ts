import { Column, Entity, Index } from 'typeorm';
import type { PurchaseRfqStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'purchase_rfqs' })
@Index(['tenantId', 'number'], { unique: true })
export class PurchaseRfqEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: PurchaseRfqStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  @Column({ name: 'valid_until', type: dateTimeType(), nullable: true })
  validUntil!: Date | null;

  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36, nullable: true })
  purchaseOrderId!: string | null;

  @Column({ name: 'sent_at', type: dateTimeType(), nullable: true })
  sentAt!: Date | null;

  @Column({ name: 'accepted_at', type: dateTimeType(), nullable: true })
  acceptedAt!: Date | null;
}

@Entity({ name: 'purchase_rfq_lines' })
export class PurchaseRfqLineEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_rfq_id', type: 'varchar', length: 36 })
  purchaseRfqId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;
}
