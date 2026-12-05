import { Column, Entity } from 'typeorm';
import type { SalesInvoiceStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'sales_invoices' })
export class SalesInvoiceEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  @Column({ name: 'sales_order_id', type: 'varchar', length: 36 })
  salesOrderId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: SalesInvoiceStatus;

  @Column({ name: 'total_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  totalAmount!: string;

  @Column({ name: 'paid_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  paidAmount!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  @Column({ name: 'issued_at', type: dateTimeType(), nullable: true })
  issuedAt!: Date | null;
}

@Entity({ name: 'sales_payments' })
export class SalesPaymentEntity extends TenantBaseEntity {
  @Column({ name: 'sales_invoice_id', type: 'varchar', length: 36 })
  salesInvoiceId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ name: 'paid_at', type: dateTimeType() })
  paidAt!: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;
}
