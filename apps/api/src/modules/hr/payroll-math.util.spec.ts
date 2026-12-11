import { describe, expect, it } from 'vitest';
import {
  dailyRate,
  grossPay,
  hourlyRate,
  inclusiveCalendarDays,
  isEmployedInMonth,
  isPayrollEligible,
  overtimePay,
  prorateBaseSalaryForMonth,
  unpaidLeaveDeduction,
} from './payroll-math.util.js';

describe('payroll-math', () => {
  it('computes day/hour rates from monthly base', () => {
    expect(dailyRate(2175)).toBe(100);
    expect(hourlyRate(2175)).toBe(12.5);
  });

  it('computes overtime at 1.5x', () => {
    expect(overtimePay(2175, 8)).toBe(150);
  });

  it('deducts unpaid leave by daily rate', () => {
    expect(unpaidLeaveDeduction(2175, 2)).toBe(200);
  });

  it('floors gross at zero', () => {
    expect(grossPay(100, 0, 200)).toBe(0);
    expect(grossPay(2175, 150, 200)).toBe(2125);
  });

  it('counts inclusive calendar days', () => {
    expect(inclusiveCalendarDays('2024-01-01', '2024-01-01')).toBe(1);
    expect(inclusiveCalendarDays('2024-01-01', '2024-01-31')).toBe(31);
    expect(inclusiveCalendarDays('2024-01-15', '2024-01-14')).toBe(0);
  });

  it('detects employment overlap with the payroll month', () => {
    expect(
      isEmployedInMonth({
        hireDate: '2024-01-15',
        terminationDate: null,
        monthStart: '2024-01-01',
        monthEnd: '2024-01-31',
      }),
    ).toBe(true);
    expect(
      isEmployedInMonth({
        hireDate: '2024-02-01',
        terminationDate: null,
        monthStart: '2024-01-01',
        monthEnd: '2024-01-31',
      }),
    ).toBe(false);
    expect(
      isEmployedInMonth({
        hireDate: '2023-01-01',
        terminationDate: '2023-12-31',
        monthStart: '2024-01-01',
        monthEnd: '2024-01-31',
      }),
    ).toBe(false);
    expect(
      isEmployedInMonth({
        hireDate: null,
        terminationDate: '2024-01-10',
        monthStart: '2024-01-01',
        monthEnd: '2024-01-31',
      }),
    ).toBe(true);
  });

  it('excludes INACTIVE employees without terminationDate from payroll', () => {
    expect(
      isPayrollEligible({
        status: 'INACTIVE',
        hireDate: '2023-01-01',
        terminationDate: null,
        monthStart: '2024-01-01',
        monthEnd: '2024-01-31',
      }),
    ).toBe(false);
    expect(
      isPayrollEligible({
        status: 'INACTIVE',
        hireDate: '2023-01-01',
        terminationDate: '2024-01-10',
        monthStart: '2024-01-01',
        monthEnd: '2024-01-31',
      }),
    ).toBe(true);
    expect(
      isPayrollEligible({
        status: 'ACTIVE',
        hireDate: '2023-01-01',
        terminationDate: null,
        monthStart: '2024-01-01',
        monthEnd: '2024-01-31',
      }),
    ).toBe(true);
  });

  it('prorates base salary for mid-month hire and termination', () => {
    expect(
      prorateBaseSalaryForMonth({
        baseSalary: 3100,
        hireDate: '2024-01-01',
        terminationDate: null,
        year: 2024,
        month: 1,
      }),
    ).toBe(3100);
    // Hired on the 16th of a 31-day month → 16 days (16..31)
    expect(
      prorateBaseSalaryForMonth({
        baseSalary: 3100,
        hireDate: '2024-01-16',
        terminationDate: null,
        year: 2024,
        month: 1,
      }),
    ).toBe(1600);
    // Terminated on the 10th → 10 days
    expect(
      prorateBaseSalaryForMonth({
        baseSalary: 3100,
        hireDate: null,
        terminationDate: '2024-01-10',
        year: 2024,
        month: 1,
      }),
    ).toBe(1000);
    expect(
      prorateBaseSalaryForMonth({
        baseSalary: 3100,
        hireDate: '2024-02-01',
        terminationDate: null,
        year: 2024,
        month: 1,
      }),
    ).toBe(0);
  });
});
