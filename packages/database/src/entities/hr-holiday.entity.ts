import { Column, Entity, Index } from 'typeorm';
import { TenantBaseEntity } from '../base/tenant-base.entity.js';

/**
 * Tenant-wide public holiday. Holidays are excluded from shift anomaly
 * comparison (never counted as missing punches for payroll).
 */
@Entity({ name: 'hr_holidays' })
@Index('IDX_hr_holidays_tenant_date', ['tenantId', 'holidayDate'], { unique: true })
export class HrHolidayEntity extends TenantBaseEntity {
  /** Inclusive ISO date (YYYY-MM-DD). */
  @Column({ name: 'holiday_date', type: 'varchar', length: 10 })
  holidayDate!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;
}
