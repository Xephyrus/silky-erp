import { describe, expect, it } from 'vitest';
import { evaluateKitStatus } from './kit-status.util.js';

describe('evaluateKitStatus', () => {
  it('marks ready when free ATP covers remaining', () => {
    const result = evaluateKitStatus([
      {
        workOrderLineId: 'l1',
        componentItemId: 'c1',
        requiredQuantity: 10,
        issuedQuantity: 4,
        freeAvailableQuantity: 6,
      },
    ]);
    expect(result.ready).toBe(true);
    expect(result.lines[0]!.shortfallQuantity).toBe(0);
    expect(result.lines[0]!.remainingQuantity).toBe(6);
    expect(result.lines[0]!.availableQuantity).toBe(6);
  });

  it('reports shortfall when free ATP is insufficient', () => {
    const result = evaluateKitStatus([
      {
        workOrderLineId: 'l1',
        componentItemId: 'c1',
        requiredQuantity: 10,
        issuedQuantity: 0,
        freeAvailableQuantity: 3,
      },
      {
        workOrderLineId: 'l2',
        componentItemId: 'c2',
        requiredQuantity: 5,
        issuedQuantity: 5,
        freeAvailableQuantity: 0,
      },
    ]);
    expect(result.ready).toBe(false);
    expect(result.lines[0]!.shortfallQuantity).toBe(7);
    expect(result.lines[0]!.ready).toBe(false);
    expect(result.lines[1]!.ready).toBe(true);
  });

  it('shares free ATP across same-component lines (no double-count)', () => {
    const result = evaluateKitStatus([
      {
        workOrderLineId: 'l1',
        componentItemId: 'c1',
        requiredQuantity: 5,
        issuedQuantity: 0,
        freeAvailableQuantity: 5,
      },
      {
        workOrderLineId: 'l2',
        componentItemId: 'c1',
        requiredQuantity: 5,
        issuedQuantity: 0,
        freeAvailableQuantity: 5,
      },
    ]);
    expect(result.ready).toBe(false);
    expect(result.lines[0]!.ready).toBe(true);
    expect(result.lines[0]!.availableQuantity).toBe(5);
    expect(result.lines[1]!.ready).toBe(false);
    expect(result.lines[1]!.availableQuantity).toBe(0);
    expect(result.lines[1]!.shortfallQuantity).toBe(5);
  });

  it('uses line reserved before consuming shared free', () => {
    const result = evaluateKitStatus([
      {
        workOrderLineId: 'l1',
        componentItemId: 'c1',
        requiredQuantity: 5,
        issuedQuantity: 0,
        freeAvailableQuantity: 0,
        reservedQuantity: 5,
      },
      {
        workOrderLineId: 'l2',
        componentItemId: 'c1',
        requiredQuantity: 5,
        issuedQuantity: 0,
        freeAvailableQuantity: 0,
        reservedQuantity: 3,
      },
    ]);
    expect(result.lines[0]!.ready).toBe(true);
    expect(result.lines[1]!.ready).toBe(false);
    expect(result.lines[1]!.shortfallQuantity).toBe(2);
    expect(result.ready).toBe(false);
  });
});
