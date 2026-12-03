import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { PermissionAction, PermissionResource } from '@silky/common';

@Entity({ name: 'permissions' })
export class PermissionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64 })
  resource!: PermissionResource;

  @Column({ type: 'varchar', length: 32 })
  action!: PermissionAction;
}
