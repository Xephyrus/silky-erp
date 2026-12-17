import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { StocktakeStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'stocktakes' })
@Index(['tenantId', 'number'], { unique: true })
export class StocktakeEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: StocktakeStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ name: 'posted_at', type: dateTimeType(), nullable: true })
  postedAt!: Date | null;
}

@Entity({ name: 'stocktake_lines' })
export class StocktakeLineEntity extends TenantBaseEntity {
  @Column({ name: 'stocktake_id', type: 'varchar', length: 36 })
  @ForeignKey(() => StocktakeEntity, {
    name: 'FK_stocktake_lines_stocktake',
    onDelete: 'CASCADE',
  })
  stocktakeId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'bin_id', type: 'varchar', length: 36 })
  binId!: string;

  @Column({ name: 'lot_code', type: 'varchar', length: 64, default: '' })
  lotCode!: string;

  /** On-hand snapshot when the line was added / refreshed. */
  @Column({ name: 'system_quantity', type: 'decimal', precision: 18, scale: 4 })
  systemQuantity!: string;

  /** Physical counted qty; null until entered. */
  @Column({ name: 'counted_quantity', type: 'decimal', precision: 18, scale: 4, nullable: true })
  countedQuantity!: string | null;

  /** JSON string[] of delta serial codes for |variance|; null when unused. */
  @Column({ name: 'serial_numbers_json', type: 'text', nullable: true })
  serialNumbersJson!: string | null;
}
