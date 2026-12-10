import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'warehouses' })
@Index('UQ_warehouses_tenant_code', ['tenantId', 'code'], { unique: true })
export class WarehouseEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** System in-transit warehouse for formal stock transfers (one per tenant). */
  @Column({ name: 'is_transit', type: 'boolean', default: false })
  isTransit!: boolean;
}
