import { describe, expect, it } from 'vitest';
import {
  dailyRate,
  grossPay,
  hourlyRate,
  overtimePay,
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
});
