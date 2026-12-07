import { Column, Entity, Index } from 'typeorm';
import type { AttendanceStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'attendance_records' })
@Index(['tenantId', 'employeeId', 'workDate'], { unique: true })
export class AttendanceRecordEntity extends TenantBaseEntity {
  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  /** ISO date (YYYY-MM-DD). */
  @Column({ name: 'work_date', type: 'varchar', length: 10 })
  workDate!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: AttendanceStatus;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  hours!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes!: string | null;
}
