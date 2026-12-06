import { Column, Entity } from 'typeorm';
import type { StockMovementType } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'stock_movements' })
export class StockMovementEntity extends TenantBaseEntity {
  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  @Column({ name: 'bin_id', type: 'varchar', length: 36 })
  binId!: string;

  @Column({ name: 'lot_code', type: 'varchar', length: 64, default: '' })
  lotCode!: string;

  @Column({ type: 'varchar', length: 32 })
  type!: StockMovementType;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'reference_type', type: 'varchar', length: 64, nullable: true })
  referenceType!: string | null;

  @Column({ name: 'reference_id', type: 'varchar', length: 36, nullable: true })
  referenceId!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ name: 'occurred_at', type: dateTimeType() })
  occurredAt!: Date;
}
