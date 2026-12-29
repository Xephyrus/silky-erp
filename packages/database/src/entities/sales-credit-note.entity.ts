import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { SalesCreditNoteStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'sales_credit_notes' })
@Index(['tenantId', 'number'], { unique: true })
@Index(['tenantId', 'activeSourceKey'], { unique: true })
export class SalesCreditNoteEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  @Column({ name: 'sales_return_id', type: 'varchar', length: 36 })
  salesReturnId!: string;

  @Column({ name: 'sales_order_id', type: 'varchar', length: 36, nullable: true })
  salesOrderId!: string | null;

  /** Optional display link to an active SO invoice; not uniqueness key. */
  @Column({ name: 'sales_invoice_id', type: 'varchar', length: 36, nullable: true })
  salesInvoiceId!: string | null;

  /**
   * Equals salesReturnId while note is not CANCELLED; null when cancelled.
   * Enforces at most one active credit note per sales return.
   */
  @Column({ name: 'active_source_key', type: 'varchar', length: 36, nullable: true })
  activeSourceKey!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: SalesCreditNoteStatus;

  @Column({ name: 'total_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  totalAmount!: string;

  /** Refunded / credit applied amount. */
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

@Entity({ name: 'sales_credit_note_payments' })
export class SalesCreditNotePaymentEntity extends TenantBaseEntity {
  @Column({ name: 'sales_credit_note_id', type: 'varchar', length: 36 })
  salesCreditNoteId!: string;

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

  /** Optional bank account; null → GL posts credit 1001. */
  @Column({ name: 'bank_account_id', type: 'varchar', length: 36, nullable: true })
  bankAccountId!: string | null;
}

/** Partial apply of a credit note open amount onto a sales invoice (no GL). */
@Entity({ name: 'sales_credit_note_applications' })
export class SalesCreditNoteApplicationEntity extends TenantBaseEntity {
  @Column({ name: 'sales_credit_note_id', type: 'varchar', length: 36 })
  @ForeignKey(() => SalesCreditNoteEntity, {
    name: 'FK_sales_credit_note_applications_note',
    onDelete: 'CASCADE',
  })
  salesCreditNoteId!: string;

  @Column({ name: 'sales_invoice_id', type: 'varchar', length: 36 })
  salesInvoiceId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ name: 'applied_at', type: dateTimeType() })
  appliedAt!: Date;

  @Column({ name: 'reversed_at', type: dateTimeType(), nullable: true })
  reversedAt!: Date | null;
}
