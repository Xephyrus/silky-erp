import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { VendorAdvanceStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'vendor_advances' })
@Index(['tenantId', 'number'], { unique: true })
export class VendorAdvanceEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  /** Optional peg to a purchase order. */
  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36, nullable: true })
  purchaseOrderId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: VendorAdvanceStatus;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ name: 'applied_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  appliedAmount!: string;

  @Column({ type: 'varchar', length: 3, default: 'CNY' })
  currency!: string;

  @Column({
    name: 'exchange_rate',
    type: 'decimal',
    precision: 18,
    scale: 8,
    default: 1,
  })
  exchangeRate!: string;

  @Column({ name: 'bank_account_id', type: 'varchar', length: 36, nullable: true })
  bankAccountId!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  @Column({ name: 'posted_at', type: dateTimeType() })
  postedAt!: Date;
}

@Entity({ name: 'vendor_advance_applications' })
export class VendorAdvanceApplicationEntity extends TenantBaseEntity {
  @Column({ name: 'advance_id', type: 'varchar', length: 36 })
  @ForeignKey(() => VendorAdvanceEntity, {
    name: 'FK_vendor_advance_applications_advance',
    onDelete: 'CASCADE',
  })
  advanceId!: string;

  @Column({ name: 'purchase_invoice_id', type: 'varchar', length: 36 })
  purchaseInvoiceId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ name: 'applied_at', type: dateTimeType() })
  appliedAt!: Date;

  @Column({ name: 'reversed_at', type: dateTimeType(), nullable: true })
  reversedAt!: Date | null;
}
