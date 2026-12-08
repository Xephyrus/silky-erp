import { BadRequestException } from '@nestjs/common';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function requireIsoDate(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} must be YYYY-MM-DD`);
  }
  const trimmed = value.trim();
  if (!ISO_DATE_RE.test(trimmed)) {
    throw new BadRequestException(`${field} must be YYYY-MM-DD`);
  }
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== trimmed
  ) {
    throw new BadRequestException(`${field} must be a valid calendar date`);
  }
  return trimmed;
}

export function yearMonthOf(isoDate: string): { year: number; month: number } {
  return {
    year: Number(isoDate.slice(0, 4)),
    month: Number(isoDate.slice(5, 7)),
  };
}

export function assertSameCalendarMonth(
  startDate: string,
  endDate: string,
): void {
  const a = yearMonthOf(startDate);
  const b = yearMonthOf(endDate);
  if (a.year !== b.year || a.month !== b.month) {
    throw new BadRequestException(
      'Leave startDate and endDate must be in the same calendar month',
    );
  }
  if (endDate < startDate) {
    throw new BadRequestException('endDate must be on or after startDate');
  }
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Inclusive calendar day count between YYYY-MM-DD dates (UTC). */
export function inclusiveDayCount(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
}
