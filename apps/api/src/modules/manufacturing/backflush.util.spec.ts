import { describe, expect, it } from 'vitest';
import { backflushIssueQuantity } from './backflush.util.js';

describe('backflushIssueQuantity', () => {
  it('issues full proportional requirement when nothing issued yet', () => {
    expect(
      backflushIssueQuantity({
        requiredQuantity: 10,
        issuedQuantity: 0,
        plannedQuantity: 5,
        completedAfter: 5,
      }),
    ).toBe(10);
  });

  it('issues only the shortfall on partial complete', () => {
    expect(
      backflushIssueQuantity({
        requiredQuantity: 10,
        issuedQuantity: 0,
        plannedQuantity: 10,
        completedAfter: 4,
      }),
    ).toBe(4);
  });

  it('returns zero when already covered', () => {
    expect(
      backflushIssueQuantity({
        requiredQuantity: 10,
        issuedQuantity: 6,
        plannedQuantity: 10,
        completedAfter: 5,
      }),
    ).toBe(0);
  });
});
