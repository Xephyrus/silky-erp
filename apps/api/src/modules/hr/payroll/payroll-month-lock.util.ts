import { BadRequestException } from '@nestjs/common';
import { In, type EntityManager, type Repository } from 'typeorm';
import { PayrollRunStatus } from '@silky/common';
import { PayrollRunEntity } from '@silky/database';
import { yearMonthOf } from '../hr-date.util.js';

/** Posted family — leave/OT cancel and firm payroll freeze. */
export const PAYROLL_FIRM_STATUSES: PayrollRunStatus[] = [
  PayrollRunStatus.POSTED,
  PayrollRunStatus.PARTIALLY_PAID,
  PayrollRunStatus.PAID,
];

/** Any non-cancelled run — freezes attendance/punch/roster so DRAFT recalculate stays stable. */
export const PAYROLL_ACTIVE_STATUSES: PayrollRunStatus[] = [
  PayrollRunStatus.DRAFT,
  ...PAYROLL_FIRM_STATUSES,
];

type PayrollRunLookup =
  | Repository<PayrollRunEntity>
  | Pick<EntityManager, 'getRepository'>;

function payrollRuns(source: PayrollRunLookup): Repository<PayrollRunEntity> {
  return 'getRepository' in source
    ? source.getRepository(PayrollRunEntity)
    : source;
}

export async function findPayrollMonthLock(
  tenantId: string,
  isoDate: string,
  source: PayrollRunLookup,
  statuses: PayrollRunStatus[],
): Promise<{ year: number; month: number } | null> {
  const { year, month } = yearMonthOf(isoDate);
  const posted = await payrollRuns(source).findOne({
    where: {
      tenantId,
      year,
      month,
      status: In(statuses),
    },
    select: ['id'],
  });
  if (!posted) return null;
  return { year, month };
}

export async function assertPayrollMonthNotFirm(
  tenantId: string,
  isoDate: string,
  source: PayrollRunLookup,
  message: string,
): Promise<void> {
  const lock = await findPayrollMonthLock(tenantId, isoDate, source, PAYROLL_FIRM_STATUSES);
  if (!lock) return;
  throw new BadRequestException({
    message,
    args: { year: lock.year, month: String(lock.month).padStart(2, '0') },
  });
}

export async function assertPayrollMonthNotActive(
  tenantId: string,
  isoDate: string,
  source: PayrollRunLookup,
  message: string,
): Promise<void> {
  const lock = await findPayrollMonthLock(tenantId, isoDate, source, PAYROLL_ACTIVE_STATUSES);
  if (!lock) return;
  throw new BadRequestException({
    message,
    args: { year: lock.year, month: String(lock.month).padStart(2, '0') },
  });
}

/** True when any date in [from, to] (inclusive ISO) falls in an active payroll month. */
export async function assertPayrollRangeNotActive(
  tenantId: string,
  fromIso: string,
  toIso: string,
  source: PayrollRunLookup,
  message: string,
): Promise<void> {
  const start = yearMonthOf(fromIso);
  const end = yearMonthOf(toIso);
  let year = start.year;
  let month = start.month;
  for (;;) {
    const iso = `${year}-${String(month).padStart(2, '0')}-01`;
    await assertPayrollMonthNotActive(tenantId, iso, source, message);
    if (year === end.year && month === end.month) break;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
}
