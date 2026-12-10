import { BadRequestException } from '@nestjs/common';

/**
 * Runtime guards for numeric request values. TypeScript interfaces used as
 * @Body() types are erased, so ValidationPipe cannot protect these fields.
 * `Number.isFinite` is critical: `NaN <= 0` and `NaN > remaining` are both
 * false, which previously let NaN reach stock quantities.
 */
export function requireFiniteNumber(value: unknown, message: string): number {
  if (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    throw new BadRequestException(message);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new BadRequestException(message);
  }
  return parsed;
}

export function requirePositiveNumber(value: unknown, message: string): number {
  const parsed = requireFiniteNumber(value, message);
  if (parsed <= 0) {
    throw new BadRequestException(message);
  }
  return parsed;
}

export function requireNonNegativeNumber(
  value: unknown,
  message: string,
): number {
  const parsed = requireFiniteNumber(value, message);
  if (parsed < 0) {
    throw new BadRequestException(message);
  }
  return parsed;
}
