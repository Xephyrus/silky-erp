import { Column, Entity, Index, JoinTable, ManyToMany } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { PermissionEntity } from './permission.entity.js';

@Entity({ name: 'roles' })
@Index('UQ_roles_tenant_code', ['tenantId', 'code'], { unique: true })
export class RoleEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @ManyToMany(() => PermissionEntity)
  @JoinTable({
    name: 'role_permissions',
    joinColumn: { name: 'role_id' },
    inverseJoinColumn: { name: 'permission_id' },
  })
  permissions!: PermissionEntity[];
}
