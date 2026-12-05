import { Column, Entity, Index } from 'typeorm';
import type { SalesQuoteStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'sales_quotes' })
@Index(['tenantId', 'number'], { unique: true })
export class SalesQuoteEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 36 })
  customerId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: SalesQuoteStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;

  @Column({ name: 'valid_until', type: dateTimeType(), nullable: true })
  validUntil!: Date | null;

  @Column({ name: 'sales_order_id', type: 'varchar', length: 36, nullable: true })
  salesOrderId!: string | null;

  @Column({ name: 'sent_at', type: dateTimeType(), nullable: true })
  sentAt!: Date | null;

  @Column({ name: 'accepted_at', type: dateTimeType(), nullable: true })
  acceptedAt!: Date | null;
}

@Entity({ name: 'sales_quote_lines' })
export class SalesQuoteLineEntity extends TenantBaseEntity {
  @Column({ name: 'sales_quote_id', type: 'varchar', length: 36 })
  salesQuoteId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;
}
