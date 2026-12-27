/** Collapse IEEE float display noise at 4dp. */
export function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

export const SO_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'CANCELLED',
] as const;

export type DraftLine = {
  key: string;
  itemId: string;
  quantity: string;
  unitPrice: string;
};

export function newDraftLine(itemId: string, unitPrice = ''): DraftLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    itemId,
    quantity: '4',
    unitPrice,
  };
}

export function parseOptionalCreditLimit(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function parseOptionalTermsDays(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Math.trunc(Number(trimmed));
  return Number.isFinite(value) && value >= 0 ? value : null;
}
