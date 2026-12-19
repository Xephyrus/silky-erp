import { describe, expect, it } from 'vitest';
import { LotStatus } from '@silky/common';
import {
  compareFefoThenFifo,
  excludeBlockedLotSlices,
  isBlockedLotStatus,
  isClosedLotStatus,
  isExpiredLotDate,
  sortSlicesFefoThenFifo,
} from './lot-filter.util.js';

describe('lot-filter.util', () => {
  it('detects blocked lot statuses', () => {
    expect(isBlockedLotStatus(LotStatus.CLOSED)).toBe(true);
    expect(isBlockedLotStatus(LotStatus.EXPIRED)).toBe(true);
    expect(isBlockedLotStatus(LotStatus.QUARANTINE)).toBe(true);
    expect(isBlockedLotStatus(LotStatus.ACTIVE)).toBe(false);
    expect(isBlockedLotStatus(null)).toBe(false);
    expect(isClosedLotStatus(LotStatus.EXPIRED)).toBe(true);
  });

  it('filters blocked lot slices for pick', () => {
    const rows = [
      { id: '1', lotCode: 'A' },
      { id: '2', lotCode: 'BLOCKED-1' },
      { id: '3', lotCode: '' },
    ];
    const filtered = excludeBlockedLotSlices(rows, new Set(['BLOCKED-1']));
    expect(filtered.map((row) => row.id)).toEqual(['1', '3']);
  });

  it('treats lots as expired only after their expiry date', () => {
    expect(isExpiredLotDate('2026-01-14', '2026-01-15')).toBe(true);
    expect(isExpiredLotDate('2026-01-15', '2026-01-15')).toBe(false);
    expect(isExpiredLotDate('2026-01-16', '2026-01-15')).toBe(false);
    expect(isExpiredLotDate(null, '2026-01-15')).toBe(false);
    expect(isExpiredLotDate('', '2026-01-15')).toBe(false);
  });

  it('orders FEFO before undated FIFO', () => {
    expect(
      compareFefoThenFifo(
        { expiryDate: '2026-01-01', createdAt: '2026-06-01' },
        { expiryDate: '2026-02-01', createdAt: '2026-01-01' },
      ),
    ).toBeLessThan(0);
    expect(
      compareFefoThenFifo(
        { expiryDate: null, createdAt: '2026-01-01' },
        { expiryDate: '2026-12-01', createdAt: '2026-06-01' },
      ),
    ).toBeGreaterThan(0);
    expect(
      compareFefoThenFifo(
        { expiryDate: null, createdAt: '2026-01-01' },
        { expiryDate: null, createdAt: '2026-02-01' },
      ),
    ).toBeLessThan(0);
  });

  it('sorts slices by FEFO then FIFO', () => {
    const expiry = new Map<string, string | null>([
      ['LATE', '2026-06-01'],
      ['EARLY', '2026-01-01'],
      ['NONE', null],
    ]);
    const sorted = sortSlicesFefoThenFifo(
      [
        { id: 'none', lotCode: 'NONE', createdAt: '2026-01-01' },
        { id: 'late', lotCode: 'LATE', createdAt: '2026-01-01' },
        { id: 'early', lotCode: 'EARLY', createdAt: '2026-03-01' },
        { id: 'blank', lotCode: '', createdAt: '2025-01-01' },
      ],
      expiry,
    );
    expect(sorted.map((row) => row.id)).toEqual([
      'early',
      'late',
      'blank',
      'none',
    ]);
  });
});
