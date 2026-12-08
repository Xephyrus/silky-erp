import { Column, Entity, Index } from 'typeorm';
import type { OvertimeRequestStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'overtime_requests' })
@Index(['tenantId', 'number'], { unique: true })
export class OvertimeRequestEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  /** YYYY-MM-DD */
  @Column({ name: 'work_date', type: 'varchar', length: 10 })
  workDate!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  hours!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  reason!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: OvertimeRequestStatus;
}
