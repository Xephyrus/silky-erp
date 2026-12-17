import { Column, Entity, Index } from 'typeorm';
import {
  SerialNumberSourceType,
  SerialNumberStatus,
} from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'serial_numbers' })
@Index('UQ_serial_numbers_tenant_code', ['tenantId', 'code'], { unique: true })
@Index('IDX_serial_numbers_tenant_item_status', [
  'tenantId',
  'itemId',
  'status',
])
@Index('IDX_serial_numbers_tenant_warehouse', ['tenantId', 'warehouseId'])
export class SerialNumberEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 128 })
  code!: string;

  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'warehouse_id', type: 'varchar', length: 36 })
  warehouseId!: string;

  @Column({ name: 'bin_id', type: 'varchar', length: 36 })
  binId!: string;

  /** Empty string = unlotted pool. */
  @Column({ name: 'lot_code', type: 'varchar', length: 64, default: '' })
  lotCode!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: SerialNumberStatus;

  @Column({ name: 'inbound_source_type', type: 'varchar', length: 32 })
  inboundSourceType!: SerialNumberSourceType;

  @Column({ name: 'inbound_source_id', type: 'varchar', length: 36 })
  inboundSourceId!: string;

  @Column({
    name: 'inbound_source_line_id',
    type: 'varchar',
    length: 36,
    nullable: true,
  })
  inboundSourceLineId!: string | null;

  @Column({
    name: 'outbound_source_type',
    type: 'varchar',
    length: 32,
    nullable: true,
  })
  outboundSourceType!: SerialNumberSourceType | null;

  @Column({
    name: 'outbound_source_id',
    type: 'varchar',
    length: 36,
    nullable: true,
  })
  outboundSourceId!: string | null;

  @Column({
    name: 'outbound_source_line_id',
    type: 'varchar',
    length: 36,
    nullable: true,
  })
  outboundSourceLineId!: string | null;
}
