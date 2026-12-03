import { Column, Entity } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'warehouses' })
export class WarehouseEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;
}
