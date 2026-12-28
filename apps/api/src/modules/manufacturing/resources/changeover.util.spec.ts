import { describe, expect, it } from 'vitest';
import {
  CHANGEOVER_ITEM_ANY,
  changeoverMinutesBetween,
  normalizeChangeoverItemKey,
  resolveChangeoverMinutes,
} from './changeover.util.js';

describe('normalizeChangeoverItemKey', () => {
  it('maps empty/null to wildcard', () => {
    expect(normalizeChangeoverItemKey(null)).toBe(CHANGEOVER_ITEM_ANY);
    expect(normalizeChangeoverItemKey(undefined)).toBe(CHANGEOVER_ITEM_ANY);
    expect(normalizeChangeoverItemKey('')).toBe(CHANGEOVER_ITEM_ANY);
    expect(normalizeChangeoverItemKey('  ')).toBe(CHANGEOVER_ITEM_ANY);
    expect(normalizeChangeoverItemKey(' item-1 ')).toBe('item-1');
  });
});

describe('resolveChangeoverMinutes', () => {
  const rules = [
    { fromItemId: 'A', toItemId: 'B', minutes: 40 },
    { fromItemId: 'A', toItemId: '*', minutes: 25 },
    { fromItemId: '*', toItemId: 'B', minutes: 20 },
    { fromItemId: '*', toItemId: '*', minutes: 15 },
  ];

  it('returns 0 for same WO or missing previous', () => {
    expect(
      resolveChangeoverMinutes({
        previousWorkOrderId: 'wo1',
        nextWorkOrderId: 'wo1',
        previousItemId: 'A',
        nextItemId: 'B',
        defaultMinutes: 99,
        rules,
      }),
    ).toBe(0);
    expect(
      resolveChangeoverMinutes({
        previousWorkOrderId: null,
        nextWorkOrderId: 'wo2',
        previousItemId: 'A',
        nextItemId: 'B',
        defaultMinutes: 99,
        rules,
      }),
    ).toBe(0);
  });

  it('prefers exact then from-any then to-any then any-any then default', () => {
    expect(
      resolveChangeoverMinutes({
        previousWorkOrderId: 'wo1',
        nextWorkOrderId: 'wo2',
        previousItemId: 'A',
        nextItemId: 'B',
        defaultMinutes: 99,
        rules,
      }),
    ).toBe(40);
    expect(
      resolveChangeoverMinutes({
        previousWorkOrderId: 'wo1',
        nextWorkOrderId: 'wo2',
        previousItemId: 'A',
        nextItemId: 'C',
        defaultMinutes: 99,
        rules,
      }),
    ).toBe(25);
    expect(
      resolveChangeoverMinutes({
        previousWorkOrderId: 'wo1',
        nextWorkOrderId: 'wo2',
        previousItemId: 'Z',
        nextItemId: 'B',
        defaultMinutes: 99,
        rules,
      }),
    ).toBe(20);
    expect(
      resolveChangeoverMinutes({
        previousWorkOrderId: 'wo1',
        nextWorkOrderId: 'wo2',
        previousItemId: 'Z',
        nextItemId: 'Y',
        defaultMinutes: 99,
        rules,
      }),
    ).toBe(15);
    expect(
      resolveChangeoverMinutes({
        previousWorkOrderId: 'wo1',
        nextWorkOrderId: 'wo2',
        previousItemId: 'Z',
        nextItemId: 'Y',
        defaultMinutes: 99,
        rules: [],
      }),
    ).toBe(99);
  });
});

describe('changeoverMinutesBetween', () => {
  it('keeps flat WC default semantics', () => {
    expect(changeoverMinutesBetween('wo1', 'wo2', 30)).toBe(30);
    expect(changeoverMinutesBetween('wo1', 'wo1', 30)).toBe(0);
    expect(changeoverMinutesBetween(null, 'wo2', 30)).toBe(0);
    expect(changeoverMinutesBetween('wo1', 'wo2', 0)).toBe(0);
  });
});
