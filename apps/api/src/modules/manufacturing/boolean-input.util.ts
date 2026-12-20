import { BadRequestException } from '@nestjs/common';

/**
 * Parse an optional boolean request flag without JavaScript truthiness.
 * Manufacturing controllers use TypeScript interfaces as @Body() types, so
 * ValidationPipe does not coerce/validate these flags for us.
 */
export function parseBooleanFlag(
  value: unknown,
  field: string,
  defaultValue = false,
): boolean {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  throw new BadRequestException({
    message: 'manufacturing.validation.boolean',
    args: { field },
  });
}
