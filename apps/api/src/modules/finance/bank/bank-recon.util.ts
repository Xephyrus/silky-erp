import { BadRequestException } from '@nestjs/common';
import { round4 } from '../gl/gl-math.util.js';

export function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({ message: 'common.fieldRequired', args: { field: field } });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({ message: 'common.fieldRequired', args: { field: field } });
  }
  return trimmed;
}

export function requireFiniteNumber(value: unknown, field: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    throw new BadRequestException({ message: 'common.fieldMustBeFinite', args: { field: field } });
  }
  return round4(n);
}
