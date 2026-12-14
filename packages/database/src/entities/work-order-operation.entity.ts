import { Column, Entity, Index } from 'typeorm';
import type { WorkOrderOperationStatus } from '@silky/common';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/** Snapshot of a routing step on a work order. */
@Entity({ name: 'work_order_operations' })
@Index(['tenantId', 'workOrderId', 'sequence'], { unique: true })
export class WorkOrderOperationEntity extends TenantBaseEntity {
  @Column({ name: 'work_order_id', type: 'varchar', length: 36 })
  workOrderId!: string;

  @Column({ type: 'int' })
  sequence!: number;

  @Column({ name: 'work_center_id', type: 'varchar', length: 36 })
  workCenterId!: string;

  /** Denormalized for history if work center is later renamed. */
  @Column({ name: 'work_center_code', type: 'varchar', length: 64 })
  workCenterCode!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  @Column({
    name: 'setup_minutes',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  setupMinutes!: string;

  @Column({
    name: 'run_minutes_per_unit',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  runMinutesPerUnit!: string;

  /** Snapshot of work-center labor rate at WO create/update. */
  @Column({
    name: 'labor_rate_per_hour',
    type: 'decimal',
    precision: 18,
    scale: 4,
    default: 0,
  })
  laborRatePerHour!: string;

  @Column({ type: 'varchar', length: 32, default: 'PENDING' })
  status!: WorkOrderOperationStatus;

  /** Reported actual minutes on complete; null while PENDING. */
  @Column({
    name: 'actual_minutes',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  actualMinutes!: string | null;

  /** Optional employee who performed the step (feeds payroll production hours). */
  @Column({ name: 'employee_id', type: 'varchar', length: 36, nullable: true })
  employeeId!: string | null;

  /** Business ISO date (YYYY-MM-DD) when reported DONE. */
  @Column({ name: 'completed_at', type: 'varchar', length: 10, nullable: true })
  completedAt!: string | null;

  /** Planned calendar date from capacity schedule; null if unscheduled. */
  @Column({ name: 'scheduled_date', type: 'varchar', length: 10, nullable: true })
  scheduledDate!: string | null;

  /**
   * JSON array of `{ date, minutes }` when an op spans multiple days.
   * Stored as text for sqlite/postgres portability; null when unscheduled
   * or single-day (optional single-element array also allowed).
   */
  @Column({ name: 'scheduled_segments', type: 'text', nullable: true })
  scheduledSegments!: string | null;
}
