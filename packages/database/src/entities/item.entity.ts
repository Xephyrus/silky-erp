import { Column, Entity } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'items' })
export class ItemEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  sku!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'varchar', length: 32 })
  unit!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}
