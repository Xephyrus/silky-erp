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

  @Column({ type: 'varchar', length: 64, nullable: true })
  category!: string | null;

  @Column({ name: 'safety_stock', type: 'decimal', precision: 18, scale: 4, nullable: true })
  safetyStock!: string | null;

  @Column({ name: 'reorder_point', type: 'decimal', precision: 18, scale: 4, nullable: true })
  reorderPoint!: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}
