import { Column, Entity, Index } from 'typeorm';
import type { LeaveDaySession, LeaveRequestStatus, LeaveType } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

@Entity({ name: 'leave_requests' })
@Index(['tenantId', 'number'], { unique: true })
export class LeaveRequestEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  number!: string;

  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  @Column({ name: 'leave_type', type: 'varchar', length: 32 })
  leaveType!: LeaveType;

  /** YYYY-MM-DD; must be same calendar month as endDate. */
  @Column({ name: 'start_date', type: 'varchar', length: 10 })
  startDate!: string;

  @Column({ name: 'end_date', type: 'varchar', length: 10 })
  endDate!: string;

  @Column({ type: 'decimal', precision: 18, scale: 4 })
  days!: string;

  /** FULL | AM | PM — AM/PM only valid for same-day half leave. */
  @Column({ name: 'day_session', type: 'varchar', length: 8, default: 'FULL' })
  daySession!: LeaveDaySession;

  @Column({ type: 'varchar', length: 500, nullable: true })
  reason!: string | null;

  @Column({ type: 'varchar', length: 32 })
  status!: LeaveRequestStatus;
}
