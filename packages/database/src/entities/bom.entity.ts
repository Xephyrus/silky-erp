import { Column, Entity, Index } from 'typeorm';
import type { BomExplosionMode } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'boms' })
@Index(['tenantId', 'code'], { unique: true })
export class BomEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** Finished-good item produced by this BOM. */
  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  /** Output qty represented by the component line quantities. */
  @Column({ name: 'output_quantity', type: 'decimal', precision: 18, scale: 4, default: 1 })
  outputQuantity!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  /** LEAF (default) or STOP_AT_MAKE — see BomExplosionMode. */
  @Column({
    name: 'explosion_mode',
    type: 'varchar',
    length: 32,
    default: 'LEAF',
  })
  explosionMode!: BomExplosionMode;
}

@Entity({ name: 'bom_lines' })
export class BomLineEntity extends TenantBaseEntity {
  @Column({ name: 'bom_id', type: 'varchar', length: 36 })
  bomId!: string;

  @Column({ name: 'component_item_id', type: 'varchar', length: 36 })
  componentItemId!: string;

  /** Component qty consumed per `BomEntity.outputQuantity` of finished goods. */
  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;
}
