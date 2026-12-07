import { Column, Entity } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'warehouses' })
export class WarehouseEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** System in-transit warehouse for formal stock transfers (one per tenant). */
  @Column({ name: 'is_transit', type: 'boolean', default: false })
  isTransit!: boolean;
}
