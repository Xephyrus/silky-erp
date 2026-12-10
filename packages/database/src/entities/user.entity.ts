import { Column, Entity, Index, JoinTable, ManyToMany } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { RoleEntity } from './role.entity.js';

@Entity({ name: 'users' })
@Index('UQ_users_tenant_email', ['tenantId', 'email'], { unique: true })
export class UserEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 320 })
  email!: string;

  @Column({ name: 'display_name', type: 'varchar', length: 200 })
  displayName!: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'organization_id', type: 'varchar', length: 36, nullable: true })
  organizationId!: string | null;

  @ManyToMany(() => RoleEntity)
  @JoinTable({
    name: 'user_roles',
    joinColumn: { name: 'user_id' },
    inverseJoinColumn: { name: 'role_id' },
  })
  roles!: RoleEntity[];
}
