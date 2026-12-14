import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/**
 * Per-employee per-day shift override (roster lite).
 * shiftId null = explicit rest day (OFF), ignoring default weekday mask.
 */
@Entity({ name: 'shift_roster_entries' })
@Index(['tenantId', 'employeeId', 'workDate'], { unique: true })
@Index(['tenantId', 'workDate'])
export class ShiftRosterEntryEntity extends TenantBaseEntity {
  @Column({ name: 'employee_id', type: 'varchar', length: 36 })
  employeeId!: string;

  /** Calendar work date YYYY-MM-DD. */
  @Column({ name: 'work_date', type: 'varchar', length: 10 })
  workDate!: string;

  /** Null = explicit OFF/rest; otherwise work_shifts.id. */
  @Column({ name: 'shift_id', type: 'varchar', length: 36, nullable: true })
  shiftId!: string | null;
}
