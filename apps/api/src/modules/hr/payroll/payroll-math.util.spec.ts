import { describe, expect, it } from 'vitest';
import {
  capEmployeeContributions,
  commissionPay,
  contributionAmount,
  dailyRate,
  grossPay,
  hourlyRate,
  inclusiveCalendarDays,
  isEmployedInMonth,
  isPayrollEligible,
  minuteRate,
  minutesToPayrollHours,
  netPay,
  overtimePay,
  piecePay,
  productionPay,
  prorateBaseSalaryForMonth,
  resolveContributionBase,
  shiftAnomalyDeduction,
  unpaidLeaveDeduction,
} from './payroll-math.util.js';

describe('payroll-math', () => {
  it('computes day/hour/minute rates from monthly base', () => {
    expect(dailyRate(2175)).toBe(100);
    expect(hourlyRate(2175)).toBe(12.5);
    // 12.5 / 60
    expect(minuteRate(2175)).toBe(0.2083);
  });

  it('deducts shift anomalies by minute rate', () => {
    expect(shiftAnomalyDeduction(2175, 0)).toBe(0);
    // 60 min × 0.2083 = 12.498 → round4
    expect(shiftAnomalyDeduction(2175, 60)).toBe(12.498);
    expect(shiftAnomalyDeduction(2175, 480)).toBe(99.984);
  });

  it('computes overtime at 1.5x', () => {
    expect(overtimePay(2175, 8)).toBe(150);
  });

  it('deducts unpaid leave by daily rate', () => {
    expect(unpaidLeaveDeduction(2175, 2)).toBe(200);
    // Payroll passes the actual calendar month length so the deduction uses
    // the same basis as the calendar-day prorated base salary.
    expect(unpaidLeaveDeduction(3100, 1, 31)).toBe(100);
    expect(unpaidLeaveDeduction(3000, 1, 30)).toBe(100);
  });

  it('floors gross at zero', () => {
    expect(grossPay(100, 0, 200)).toBe(0);
    expect(grossPay(2175, 150, 200)).toBe(2125);
    expect(grossPay(2175, 150, 200, 100)).toBe(2225);
    expect(grossPay(2175, 150, 200, 100, 50, 10)).toBe(2285);
    expect(grossPay(2175, 150, 200, 100, 50, 10, 50)).toBe(2235);
    expect(grossPay(100, 0, 0, 0, 0, 0, 200)).toBe(0);
  });

  it('productionPay is regular hourly rate', () => {
    // hourly = 2175/21.75/8 = 12.5 → 8h = 100
    expect(productionPay(2175, 8)).toBe(100);
  });

  it('piecePay multiplies rate by DONE op count', () => {
    expect(piecePay(12.5, 4)).toBe(50);
    expect(piecePay(0, 10)).toBe(0);
  });

  it('commissionPay is percent of productionPay', () => {
    expect(commissionPay(200, 10)).toBe(20);
    expect(commissionPay(100, 0)).toBe(0);
  });

  it('resolves contribution base and SI/HF amounts', () => {
    expect(resolveContributionBase(null, 2175)).toBe(2175);
    expect(resolveContributionBase(3000, 2175)).toBe(3000);
    expect(contributionAmount(2175, 8)).toBe(174);
    expect(contributionAmount(2175, 7)).toBe(152.25);
    expect(netPay(2148.75, 174, 152.25)).toBe(1822.5);
    expect(netPay(100, 60, 50)).toBe(0);
  });

  it('caps employee contributions at gross so payroll stays balanced', () => {
    expect(capEmployeeContributions(100, 60, 50)).toEqual({
      employeeSi: 54.5455,
      employeeHf: 45.4545,
    });
    expect(capEmployeeContributions(0, 60, 50)).toEqual({
      employeeSi: 0,
      employeeHf: 0,
    });
    expect(capEmployeeContributions(1000, 60, 50)).toEqual({
      employeeSi: 60,
      employeeHf: 50,
    });
    const capped = capEmployeeContributions(100, 60, 50);
    expect(capped.employeeSi + capped.employeeHf).toBeCloseTo(100, 4);
    expect(netPay(100, capped.employeeSi, capped.employeeHf)).toBe(0);
  });

  it('minutesToPayrollHours divides by 60', () => {
    expect(minutesToPayrollHours(90)).toBe(1.5);
    expect(minutesToPayrollHours(0)).toBe(0);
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
