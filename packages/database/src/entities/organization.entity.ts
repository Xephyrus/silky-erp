import { Column, Entity } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'organizations' })
export class OrganizationEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ type: 'varchar', length: 64 })
  code!: string;

  /** ORGANIZATION | DEPARTMENT — departments must have a parent. */
  @Column({ type: 'varchar', length: 32, default: 'ORGANIZATION' })
  type!: string;

  @Column({ name: 'parent_id', type: 'varchar', length: 36, nullable: true })
  parentId!: string | null;
}
