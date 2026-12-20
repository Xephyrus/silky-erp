import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { parseBooleanFlag } from './boolean-input.util.js';

describe('parseBooleanFlag', () => {
  it('uses the default only for absent values', () => {
    expect(parseBooleanFlag(undefined, 'backflush')).toBe(false);
    expect(parseBooleanFlag(null, 'backflush', true)).toBe(true);
  });

  it('returns actual booleans unchanged', () => {
    expect(parseBooleanFlag(false, 'backflush')).toBe(false);
    expect(parseBooleanFlag(true, 'backflush')).toBe(true);
  });

  it('parses literal true/false strings instead of using truthiness', () => {
    expect(parseBooleanFlag('false', 'backflush')).toBe(false);
    expect(parseBooleanFlag(' FALSE ', 'backflush')).toBe(false);
    expect(parseBooleanFlag('true', 'backflush')).toBe(true);
  });

  it('rejects other values so accidental truthy input cannot enable a flag', () => {
    for (const invalid of ['', '0', 'no', 0, 1, {}, []]) {
      expect(() => parseBooleanFlag(invalid, 'backflush')).toThrow(
        BadRequestException,
      );
    }
  });
});
