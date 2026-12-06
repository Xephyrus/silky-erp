import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'stock_levels' })
@Index(['tenantId', 'itemId', 'warehouseId', 'binId', 'lotCode'], { unique: true })
export class StockLevelEntity extends TenantBaseEntity {
  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  @Column({ name: 'bin_id', type: 'varchar', length: 36 })
  binId!: string;

  /** Empty string = unlotted pool (avoid NULL unique-index quirks). */
  @Column({ name: 'lot_code', type: 'varchar', length: 64, default: '' })
  lotCode!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4, default: 0 })
  quantity!: string;

  @Column({ name: 'reserved_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  reservedQuantity!: string;
}
