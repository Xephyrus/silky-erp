import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'work_centers' })
@Index(['tenantId', 'code'], { unique: true })
export class WorkCenterEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  /** Standard labor rate used when WO operations are reported (currency / hour). */
  @Column({
    name: 'labor_rate_per_hour',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  laborRatePerHour!: string;

  /** Available capacity minutes per calendar day (default 8h). */
  @Column({
    name: 'capacity_minutes_per_day',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 480,
  })
  capacityMinutesPerDay!: string;

  /**
   * Extra minutes consumed when packing consecutive ops for different WOs
   * on this work center (changeover lite; default 0).
   */
  @Column({
    name: 'changeover_minutes',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  changeoverMinutes!: string;
}
