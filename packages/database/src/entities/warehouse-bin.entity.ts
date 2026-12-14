import { Column, Entity, ForeignKey, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { WarehouseEntity } from './warehouse.entity.js';

@Entity({ name: 'warehouse_bins' })
@Index('UQ_warehouse_bins_tenant_wh_code_alive', ['tenantId', 'warehouseId', 'code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
export class WarehouseBinEntity extends TenantBaseEntity {
  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  @ForeignKey(() => WarehouseEntity, {
    name: 'FK_warehouse_bins_warehouse',
    onDelete: 'CASCADE',
  })
  warehouseId!: string;

  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault!: boolean;
}
