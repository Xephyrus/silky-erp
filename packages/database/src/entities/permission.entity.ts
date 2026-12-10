import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { PermissionAction, PermissionResource } from '@silky/common';

@Entity({ name: 'permissions' })
@Index('UQ_permissions_resource_action', ['resource', 'action'], {
  unique: true,
})
export class PermissionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  resource!: PermissionResource;

  @Column({ type: 'varchar', length: 32 })
  action!: PermissionAction;
}
