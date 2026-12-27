/** Collapse IEEE float display noise at 4dp. */
export function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

export const PO_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PARTIALLY_RECEIVED',
  'RECEIVED',
  'CANCELLED',
] as const;

export type DraftLine = {
  key: string;
  itemId: string;
  quantity: string;
  unitPrice: string;
};

export function newDraftLine(itemId: string): DraftLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    itemId,
    quantity: '10',
    unitPrice: '12.5',
  };
}
