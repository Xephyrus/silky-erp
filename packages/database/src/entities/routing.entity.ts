import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'routings' })
@Index(['tenantId', 'code'], { unique: true })
export class RoutingEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** Finished-good item this routing produces. */
  @Column({ name: 'item_id', type: 'varchar', length: 36 })
  itemId!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;
}

@Entity({ name: 'routing_operations' })
@Index(['tenantId', 'routingId', 'sequence'], { unique: true })
export class RoutingOperationEntity extends TenantBaseEntity {
  @Column({ name: 'routing_id', type: 'varchar', length: 36 })
  routingId!: string;

  @Column({ type: 'int' })
  sequence!: number;

  @Column({ name: 'work_center_id', type: 'varchar', length: 36 })
  workCenterId!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** Fixed setup minutes per WO (not scaled by planned qty). */
  @Column({
    name: 'setup_minutes',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  setupMinutes!: string;

  /** Run minutes per finished-good unit. */
  @Column({
    name: 'run_minutes_per_unit',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  runMinutesPerUnit!: string;
}
