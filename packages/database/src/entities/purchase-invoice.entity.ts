import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { PurchaseInvoiceStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'purchase_invoices' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'activeSourceKey'], { unique: true })
export class PurchaseInvoiceEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36 })
  purchaseOrderId!: string;

  /**
   * Holds purchaseOrderId for the order's current draft while one exists; older
   * issued invoices release it (null) so the unique index permits at most one
   * DRAFT per PO without preventing later invoices for new receipts.
   */
  @Column({ name: 'active_source_key', type: 'varchar', length: 36, nullable: true })
  activeSourceKey!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: PurchaseInvoiceStatus;

  @Column({ name: 'total_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  totalAmount!: string;

  @Column({ name: 'paid_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  paidAmount!: string;

  @Column({ name: 'tax_rate_id', type: 'varchar', length: 36, nullable: true })
  taxRateId!: string | null;

  @Column({ name: 'tax_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  taxAmount!: string;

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

@Entity({ name: 'purchase_invoice_lines' })
@Index(['tenantId', 'purchaseInvoiceId', 'purchaseOrderLineId'], { unique: true })
export class PurchaseInvoiceLineEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_invoice_id', type: 'varchar', length: 36 })
  @ForeignKey(() => PurchaseInvoiceEntity, {
    name: 'FK_purchase_invoice_lines_invoice',
    onDelete: 'CASCADE',
  })
  purchaseInvoiceId!: string;

  @Column({ name: 'purchase_order_line_id', type: 'varchar', length: 36 })
  purchaseOrderLineId!: string;

  /** Billed quantity (document units). */
  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  /** Billed unit price in invoice document currency. */
  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;

  /** quantity × unitPrice (document currency). */
  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;
}

@Entity({ name: 'purchase_payments' })
export class PurchasePaymentEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_invoice_id', type: 'varchar', length: 36 })
  @ForeignKey(() => PurchaseInvoiceEntity, {
    name: 'FK_purchase_payments_invoice',
    onDelete: 'CASCADE',
  })
  purchaseInvoiceId!: string;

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

  /** Optional bank account; null → GL posts credit 1001. */
  @Column({ name: 'bank_account_id', type: 'varchar', length: 36, nullable: true })
  bankAccountId!: string | null;

  /** Soft reverse; null means still applied to invoice paidAmount. */
  @Column({ name: 'reversed_at', type: dateTimeType(), nullable: true })
  reversedAt!: Date | null;
}
