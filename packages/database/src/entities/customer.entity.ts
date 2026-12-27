import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'customers' })
@Index('UQ_customers_tenant_code', ['tenantId', 'code'], { unique: true })
export class CustomerEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'contact_name', type: 'varchar', length: 120, nullable: true })
  contactName!: string | null;

  @Column({ name: 'contact_phone', type: 'varchar', length: 64, nullable: true })
  contactPhone!: string | null;

  @Column({ name: 'contact_email', type: 'varchar', length: 320, nullable: true })
  contactEmail!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  address!: string | null;

  /** Optional bound price list for agreement pricing. */
  @Column({ name: 'price_list_id', type: 'varchar', length: 36, nullable: true })
  priceListId!: string | null;

  /** Null = unlimited. Checked on sales-order confirm against open AR + order total. */
  @Column({ name: 'credit_limit', type: 'decimal', precision: 18, scale: 4, nullable: true })
  creditLimit!: string | null;

  /** Net N days; null/0 = due on invoice issue date. */
  @Column({ name: 'payment_terms_days', type: 'int', nullable: true })
  paymentTermsDays!: number | null;
}
