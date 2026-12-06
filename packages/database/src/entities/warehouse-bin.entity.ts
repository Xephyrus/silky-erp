import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'warehouse_bins' })
@Index(['tenantId', 'warehouseId', 'code'], { unique: true })
export class WarehouseBinEntity extends TenantBaseEntity {
  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault!: boolean;
}
