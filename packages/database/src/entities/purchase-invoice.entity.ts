import { Column, Entity } from 'typeorm';
import type { PurchaseInvoiceStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'purchase_invoices' })
export class PurchaseInvoiceEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36 })
  purchaseOrderId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: PurchaseInvoiceStatus;

  @Column({ name: 'total_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  totalAmount!: string;

  @Column({ name: 'paid_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  paidAmount!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  @Column({ name: 'issued_at', type: dateTimeType(), nullable: true })
  issuedAt!: Date | null;
}

@Entity({ name: 'purchase_payments' })
export class PurchasePaymentEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_invoice_id', type: 'varchar', length: 36 })
  purchaseInvoiceId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ name: 'paid_at', type: dateTimeType() })
  paidAt!: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;
}
