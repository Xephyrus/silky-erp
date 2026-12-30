import { BadRequestException } from '@nestjs/common';
import { PayrollRunStatus } from '@silky/common';
import { describe, expect, it, vi } from 'vitest';
import {
  PAYROLL_ACTIVE_STATUSES,
  PAYROLL_FIRM_STATUSES,
  assertPayrollMonthNotActive,
  assertPayrollMonthNotFirm,
  assertPayrollRangeNotActive,
  findPayrollMonthLock,
} from './payroll-month-lock.util.js';

describe('payroll-month-lock.util', () => {
  it('exposes firm vs active status sets', () => {
    expect(PAYROLL_FIRM_STATUSES).toEqual([
      PayrollRunStatus.POSTED,
      PayrollRunStatus.PARTIALLY_PAID,
      PayrollRunStatus.PAID,
    ]);
    expect(PAYROLL_ACTIVE_STATUSES).toContain(PayrollRunStatus.DRAFT);
    expect(PAYROLL_ACTIVE_STATUSES).toEqual(
      expect.arrayContaining(PAYROLL_FIRM_STATUSES),
    );
  });

  it('findPayrollMonthLock returns year/month when a matching run exists', async () => {
    const findOne = vi.fn().mockResolvedValue({ id: 'run-1' });
    const lock = await findPayrollMonthLock(
      't1',
      '2026-12-15',
      { findOne } as never,
      PAYROLL_ACTIVE_STATUSES,
    );
    expect(lock).toEqual({ year: 2026, month: 12 });
    expect(findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 't1',
          year: 2026,
          month: 12,
        }),
      }),
    );
  });

  it('assertPayrollMonthNotFirm no-ops when unlocked', async () => {
    const findOne = vi.fn().mockResolvedValue(null);
    await expect(
      assertPayrollMonthNotFirm('t1', '2026-11-01', { findOne } as never, 'hr.leave.postedMonthLock'),
    ).resolves.toBeUndefined();
  });

  it('assertPayrollMonthNotActive throws with padded month', async () => {
    const findOne = vi.fn().mockResolvedValue({ id: 'run-1' });
    await expect(
      assertPayrollMonthNotActive(
        't1',
        '2026-03-09',
        { findOne } as never,
        'hr.attendance.payrollMonthLock',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    try {
      await assertPayrollMonthNotActive(
        't1',
        '2026-03-09',
        { findOne } as never,
        'hr.attendance.payrollMonthLock',
      );
    } catch (err) {
      expect((err as BadRequestException).getResponse()).toEqual({
        message: 'hr.attendance.payrollMonthLock',
        args: { year: 2026, month: '03' },
      });
    }
  });

  it('assertPayrollRangeNotActive checks each month in range', async () => {
    const findOne = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'run-1' });
    await expect(
      assertPayrollRangeNotActive(
        't1',
        '2026-11-28',
        '2026-12-02',
        { findOne } as never,
        'hr.roster.payrollMonthLock',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(findOne).toHaveBeenCalledTimes(2);
  });
});
