import { describe, expect, it } from 'vitest';
import {
  requireFiniteNumber,
  requireNonNegativeNumber,
  requirePositiveNumber,
} from './number-guard.js';

describe('number-guard', () => {
  it('rejects NaN, Infinity and non-numeric strings', () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, 'abc', null, undefined]) {
      expect(() => requireFiniteNumber(value, 'bad')).toThrow('bad');
    }
  });

  it('requires positive quantities', () => {
    expect(requirePositiveNumber('2.5', 'bad')).toBe(2.5);
    expect(() => requirePositiveNumber(0, 'bad')).toThrow('bad');
    expect(() => requirePositiveNumber(-1, 'bad')).toThrow('bad');
  });

  it('allows zero for non-negative amounts', () => {
    expect(requireNonNegativeNumber(0, 'bad')).toBe(0);
    expect(() => requireNonNegativeNumber(-0.01, 'bad')).toThrow('bad');
  });
});
