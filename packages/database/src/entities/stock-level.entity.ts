import { Column, Entity, ForeignKey, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { ItemEntity } from './item.entity.js';
import { WarehouseBinEntity } from './warehouse-bin.entity.js';
import { WarehouseEntity } from './warehouse.entity.js';

@Entity({ name: 'stock_levels' })
@Index(['tenantId', 'itemId', 'warehouseId', 'binId', 'lotCode'], { unique: true })
export class StockLevelEntity extends TenantBaseEntity {
  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  @ForeignKey(() => ItemEntity, {
    name: 'FK_stock_levels_item',
    onDelete: 'CASCADE',
  })
  itemId!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  @ForeignKey(() => WarehouseEntity, {
    name: 'FK_stock_levels_warehouse',
    onDelete: 'CASCADE',
  })
  warehouseId!: string;

  @Column({ name: 'bin_id', type: 'varchar', length: 36 })
  @ForeignKey(() => WarehouseBinEntity, {
    name: 'FK_stock_levels_bin',
    onDelete: 'CASCADE',
  })
  binId!: string;

  /** Empty string = unlotted pool (avoid NULL unique-index quirks). */
  @Column({ name: 'lot_code', type: 'varchar', length: 64, default: '' })
  lotCode!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4, default: 0 })
  quantity!: string;

  @Column({ name: 'reserved_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  reservedQuantity!: string;
}
