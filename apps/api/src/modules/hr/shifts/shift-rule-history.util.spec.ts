import { describe, expect, it } from 'vitest';
import {
  INITIAL_SHIFT_RULE_EFFECTIVE_FROM,
  appendShiftRuleVersion,
  parseShiftRuleHistory,
  resolveShiftRuleForDate,
  shiftRuleFieldsEqual,
  shiftRuleHistoryFromRow,
} from './shift-rule-history.util.js';

const baseShift = {
  startTime: '09:00',
  endTime: '18:00',
  breakMinutes: 60,
  lateGraceMinutes: 0,
  earlyLeaveGraceMinutes: 0,
  workWeekdays: 1,
  payrollDeductAnomalies: true,
};

describe('shift-rule-history', () => {
  it('falls back to a 1970 version for legacy rows without history', () => {
    const history = shiftRuleHistoryFromRow({ ...baseShift, penaltyRuleHistoryJson: null });
    expect(history).toEqual([{ effectiveFrom: INITIAL_SHIFT_RULE_EFFECTIVE_FROM, ...baseShift }]);
    expect(resolveShiftRuleForDate(history, '2024-01-15')?.workWeekdays).toBe(1);
  });

  it('parses history sorted by effective date and resolves each date boundary', () => {
    const history = parseShiftRuleHistory(
      JSON.stringify([
        { effectiveFrom: '2024-02-01', ...baseShift, payrollDeductAnomalies: false },
        { effectiveFrom: '1970-01-01', ...baseShift },
      ]),
    );
    expect(history.map((row) => row.effectiveFrom)).toEqual(['1970-01-01', '2024-02-01']);
    expect(resolveShiftRuleForDate(history, '2024-01-31')?.payrollDeductAnomalies).toBe(true);
    expect(resolveShiftRuleForDate(history, '2024-02-01')?.payrollDeductAnomalies).toBe(false);
    expect(resolveShiftRuleForDate(history, '2024-03-01')?.payrollDeductAnomalies).toBe(false);
  });

  it('replaces the same effective date and appends a later version', () => {
    const initial = shiftRuleHistoryFromRow({ ...baseShift, penaltyRuleHistoryJson: null });
    const feb = appendShiftRuleVersion(initial, {
      effectiveFrom: '2024-02-01',
      ...baseShift,
      payrollDeductAnomalies: false,
    });
    expect(feb).toHaveLength(2);
    const febReplaced = appendShiftRuleVersion(feb, {
      effectiveFrom: '2024-02-01',
      ...baseShift,
      workWeekdays: 31,
      payrollDeductAnomalies: false,
    });
    expect(febReplaced).toHaveLength(2);
    expect(febReplaced[1]?.workWeekdays).toBe(31);
    const later = appendShiftRuleVersion(febReplaced, {
      effectiveFrom: '2024-03-01',
      ...baseShift,
      lateGraceMinutes: 5,
    });
    expect(later).toHaveLength(3);
  });

  it('compares only the rule fields, not the effective date', () => {
    expect(
      shiftRuleFieldsEqual(baseShift, {
        ...baseShift,
        lateGraceMinutes: 1,
      }),
    ).toBe(false);
    expect(
      shiftRuleFieldsEqual(baseShift, {
        ...baseShift,
      }),
    ).toBe(true);
  });

  it('ignores unparseable history and falls back to the row fields', () => {
    expect(parseShiftRuleHistory('{not-json')).toEqual([]);
    const history = shiftRuleHistoryFromRow({
      ...baseShift,
      payrollDeductAnomalies: undefined,
      penaltyRuleHistoryJson: '[{"effectiveFrom":"bad"}]',
    });
    expect(history).toHaveLength(1);
    expect(history[0]?.payrollDeductAnomalies).toBe(false);
  });
});
