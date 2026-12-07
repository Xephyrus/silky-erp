import { describe, expect, it } from 'vitest';
import { LotStatus } from '@silky/common';
import { excludeClosedLotSlices, isClosedLotStatus } from './lot-filter.util.js';

describe('lot-filter.util', () => {
  it('detects CLOSED status', () => {
    expect(isClosedLotStatus(LotStatus.CLOSED)).toBe(true);
    expect(isClosedLotStatus(LotStatus.ACTIVE)).toBe(false);
    expect(isClosedLotStatus(null)).toBe(false);
  });

  it('filters CLOSED lot slices for FIFO', () => {
    const rows = [
      { id: '1', lotCode: 'A' },
      { id: '2', lotCode: 'CLOSED-1' },
      { id: '3', lotCode: '' },
    ];
    const filtered = excludeClosedLotSlices(rows, new Set(['CLOSED-1']));
    expect(filtered.map((row) => row.id)).toEqual(['1', '3']);
  });
});
