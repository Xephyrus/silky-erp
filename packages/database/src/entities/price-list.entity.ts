import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'price_lists' })
@Index('UQ_price_lists_tenant_code', ['tenantId', 'code'], { unique: true })
export class PriceListEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault!: boolean;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}

@Entity({ name: 'price_list_lines' })
@Index(['tenantId', 'priceListId', 'itemId'], { unique: true })
export class PriceListLineEntity extends TenantBaseEntity {
  @Column({ name: 'price_list_id', type: 'varchar', length: 36 })
  priceListId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'unit_price', type: 'decimal', precision: 18, scale: 4 })
  unitPrice!: string;
}
