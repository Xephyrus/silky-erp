import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { SalesInvoiceStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'sales_invoices' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'activeSourceKey'], { unique: true })
export class SalesInvoiceEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  @Column({ name: 'sales_order_id', type: 'varchar', length: 36 })
  salesOrderId!: string;

  /**
   * Holds salesOrderId for the order's current draft while one exists; older
   * issued invoices release it (null) so the unique index permits at most one
   * DRAFT per sales order without preventing later invoices for new shipments.
   */
  @Column({ name: 'active_source_key', type: 'varchar', length: 36, nullable: true })
  activeSourceKey!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: SalesInvoiceStatus;

  @Column({ name: 'total_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  totalAmount!: string;

  @Column({ name: 'paid_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  paidAmount!: string;

  @Column({ name: 'tax_rate_id', type: 'varchar', length: 36, nullable: true })
  taxRateId!: string | null;

  /** Inclusive total split: tax portion (0 when no rate). */
  @Column({ name: 'tax_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  taxAmount!: string;

  /** Inclusive total split: net of tax. */
  @Column({ name: 'net_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  netAmount!: string;

  /** Document currency (ISO 4217); amounts above are in this currency. */
  @Column({ type: 'varchar', length: 3, default: 'CNY' })
  currency!: string;

  /** Doc → tenant baseCurrency rate used on GL post. */
  @Column({
    name: 'exchange_rate',
    type: 'decimal',
    precision: 18,
    scale: 8,
    default: 1,
  })
  exchangeRate!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  @Column({ name: 'issued_at', type: dateTimeType(), nullable: true })
  issuedAt!: Date | null;

  /** ISO date (YYYY-MM-DD); stamped on issue from partner terms unless overridden. */
  @Column({ name: 'due_date', type: 'varchar', length: 10, nullable: true })
  dueDate!: string | null;
}

@Entity({ name: 'sales_payments' })
export class SalesPaymentEntity extends TenantBaseEntity {
  @Column({ name: 'sales_invoice_id', type: 'varchar', length: 36 })
  @ForeignKey(() => SalesInvoiceEntity, {
    name: 'FK_sales_payments_invoice',
    onDelete: 'CASCADE',
  })
  salesInvoiceId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  /** Snapshot of invoice currency at payment time. */
  @Column({ type: 'varchar', length: 3, default: 'CNY' })
  currency!: string;

  /** Snapshot of invoice exchange rate at payment time. */
  @Column({
    name: 'exchange_rate',
    type: 'decimal',
    precision: 18,
    scale: 8,
    default: 1,
  })
  exchangeRate!: string;

  @Column({ name: 'paid_at', type: dateTimeType() })
  paidAt!: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  /** Optional bank account; null → GL posts debit 1001. */
  @Column({ name: 'bank_account_id', type: 'varchar', length: 36, nullable: true })
  bankAccountId!: string | null;

  /** Soft reverse; null means still applied to invoice paidAmount. */
  @Column({ name: 'reversed_at', type: dateTimeType(), nullable: true })
  reversedAt!: Date | null;
}
