import { Column, Entity, ForeignKey, Index } from 'typeorm';
import type { StockTransferStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';
import { dateTimeType } from '../column-types.js';

@Entity({ name: 'stock_transfers' })
@Index(['tenantId', 'number'], { unique: true })
export class StockTransferEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'from_warehouse_id', type: 'varchar', length: 36 })
  fromWarehouseId!: string;

  @Column({ name: 'to_warehouse_id', type: 'varchar', length: 36 })
  toWarehouseId!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: StockTransferStatus;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({ name: 'issued_at', type: dateTimeType(), nullable: true })
  issuedAt!: Date | null;

  @Column({ name: 'received_at', type: dateTimeType(), nullable: true })
  receivedAt!: Date | null;
}

@Entity({ name: 'stock_transfer_lines' })
export class StockTransferLineEntity extends TenantBaseEntity {
  @Column({ name: 'stock_transfer_id', type: 'varchar', length: 36 })
  @ForeignKey(() => StockTransferEntity, {
    name: 'FK_stock_transfer_lines_transfer',
    onDelete: 'CASCADE',
  })
  stockTransferId!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  quantity!: string;

  @Column({ name: 'shipped_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  shippedQuantity!: string;

  @Column({ name: 'received_quantity', type: 'decimal', precision: 18, scale: 4, default: 0 })
  receivedQuantity!: string;

  /** JSON string[] of serial codes when item is serialTracked; null otherwise. */
  @Column({ name: 'serial_numbers_json', type: 'text', nullable: true })
  serialNumbersJson!: string | null;
}
