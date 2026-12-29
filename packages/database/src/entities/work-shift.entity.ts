import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/**
 * Tenant work-shift template (Phase-1 lite: default assignment on employee).
 */
@Entity({ name: 'work_shifts' })
@Index(['tenantId', 'code'], { unique: true })
export class WorkShiftEntity extends TenantBaseEntity {
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Column({ type: 'varchar', length: 200 })
  name!: string;

  /** Local start time HH:mm. */
  @Column({ name: 'start_time', type: 'varchar', length: 5 })
  startTime!: string;

  /** Local end time HH:mm (may be earlier than start for overnight). */
  @Column({ name: 'end_time', type: 'varchar', length: 5 })
  endTime!: string;

  @Column({ name: 'break_minutes', type: 'int', default: 0 })
  breakMinutes!: number;

  @Column({ name: 'late_grace_minutes', type: 'int', default: 0 })
  lateGraceMinutes!: number;

  @Column({ name: 'early_leave_grace_minutes', type: 'int', default: 0 })
  earlyLeaveGraceMinutes!: number;

  /**
   * Weekday bitmask: bit0=Mon … bit6=Sun. Default Mon–Fri = 31.
   */
  @Column({ name: 'work_weekdays', type: 'int', default: 31 })
  workWeekdays!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  /**
   * When true, late/early/missing minutes from shift-compare deduct from payroll gross.
   */
  @Column({ name: 'payroll_deduct_anomalies', type: 'boolean', default: false })
  payrollDeductAnomalies!: boolean;

  /**
   * JSON array of effective-dated penalty rules (oldest first). Null on legacy
   * rows; the service treats current fields as the 1970-01-01 baseline.
   */
  @Column({ name: 'penalty_rule_history_json', type: 'text', nullable: true })
  penaltyRuleHistoryJson!: string | null;
}
