import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { CustomerAdvanceStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'customer_advances' })
@Index(['tenantId', 'number'], { unique: true })
export class CustomerAdvanceEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  /** Optional peg to a sales order. */
  @Column({ name: 'sales_order_id', type: 'varchar', length: 36, nullable: true })
  salesOrderId!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: CustomerAdvanceStatus;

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

@Entity({ name: 'customer_advance_applications' })
export class CustomerAdvanceApplicationEntity extends TenantBaseEntity {
  @Column({ name: 'advance_id', type: 'varchar', length: 36 })
  @ForeignKey(() => CustomerAdvanceEntity, {
    name: 'FK_customer_advance_applications_advance',
    onDelete: 'CASCADE',
  })
  advanceId!: string;

  @Column({ name: 'sales_invoice_id', type: 'varchar', length: 36 })
  salesInvoiceId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  amount!: string;

  @Column({ name: 'applied_at', type: dateTimeType() })
  appliedAt!: Date;

  @Column({ name: 'reversed_at', type: dateTimeType(), nullable: true })
  reversedAt!: Date | null;
}
