import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { PurchaseDebitNoteStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'purchase_debit_notes' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'activeSourceKey'], { unique: true })
export class PurchaseDebitNoteEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'vendor_id', type: 'varchar', length: 36 })
  vendorId!: string;

  @Column({ name: 'purchase_return_id', type: 'varchar', length: 36 })
  purchaseReturnId!: string;

  @Column({ name: 'purchase_order_id', type: 'varchar', length: 36, nullable: true })
  purchaseOrderId!: string | null;

  /** Optional display link to an active PO invoice; not uniqueness key. */
  @Column({ name: 'purchase_invoice_id', type: 'varchar', length: 36, nullable: true })
  purchaseInvoiceId!: string | null;

  /**
   * Equals purchaseReturnId while note is not CANCELLED; null when cancelled.
   * Enforces at most one active debit note per purchase return.
   */
  @Column({ name: 'active_source_key', type: 'varchar', length: 36, nullable: true })
  activeSourceKey!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: PurchaseDebitNoteStatus;

  @Column({ name: 'total_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  totalAmount!: string;

  /** Vendor credit / refund applied amount. */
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
}

@Entity({ name: 'purchase_debit_note_payments' })
export class PurchaseDebitNotePaymentEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_debit_note_id', type: 'varchar', length: 36 })
  purchaseDebitNoteId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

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

  @Column({ name: 'paid_at', type: dateTimeType() })
  paidAt!: Date;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  /** Optional bank account; null → GL posts debit 1001. */
  @Column({ name: 'bank_account_id', type: 'varchar', length: 36, nullable: true })
  bankAccountId!: string | null;
}

/** Partial apply of a debit note open amount onto a purchase invoice (no GL). */
@Entity({ name: 'purchase_debit_note_applications' })
export class PurchaseDebitNoteApplicationEntity extends TenantBaseEntity {
  @Column({ name: 'purchase_debit_note_id', type: 'varchar', length: 36 })
  @ForeignKey(() => PurchaseDebitNoteEntity, {
    name: 'FK_purchase_debit_note_applications_note',
    onDelete: 'CASCADE',
  })
  purchaseDebitNoteId!: string;

  @Column({ name: 'purchase_invoice_id', type: 'varchar', length: 36 })
  purchaseInvoiceId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ name: 'applied_at', type: dateTimeType() })
  appliedAt!: Date;

  @Column({ name: 'reversed_at', type: dateTimeType(), nullable: true })
  reversedAt!: Date | null;
}
