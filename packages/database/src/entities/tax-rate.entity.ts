import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'tax_rates' })
@Index(['tenantId', 'code'], { unique: true })
export class TaxRateEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** Decimal rate, e.g. 0.13 for 13%. */
  @Column({ type: 'decimal', precision: 10, scale: 6 })
  rate!: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault!: boolean;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}
