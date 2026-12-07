/** Shared GL math (pure) — unit-tested without TypeORM. */

export type JournalLineDraft = {
  accountId: string;
  debit?: number;
  credit?: number;
  memo?: string | null;
};

export type NormalizedJournalLine = {
  accountId: string;
  debit: number;
  credit: number;
  memo: string | null;
};

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

/** Inclusive totalAmount → tax + net (4dp). No/invalid rate → tax 0. */
export function splitInclusiveTax(
  totalAmount: number,
  rate: number | null | undefined,
): { taxAmount: number; netAmount: number } {
  const total = round4(totalAmount);
  if (!rate || rate <= 0 || total <= 0) {
    return { taxAmount: 0, netAmount: total };
  }
  const taxAmount = round4((total * rate) / (1 + rate));
  const netAmount = round4(total - taxAmount);
  return { taxAmount, netAmount };
}

export function normalizeMemo(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (trimmed.length > 500) {
    throw new Error('Memo must be at most 500 characters');
  }
  return trimmed;
}

export function normalizeJournalLines(
  lines: JournalLineDraft[],
): NormalizedJournalLine[] {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('Journal requires at least two lines');
  }
  return lines.map((line, index) => {
    const accountId = String(line.accountId || '').trim();
    if (!accountId) {
      throw new Error(`Line ${index + 1}: accountId is required`);
    }
    const debit = round4(Number(line.debit) || 0);
    const credit = round4(Number(line.credit) || 0);
    if (debit < 0 || credit < 0) {
      throw new Error(`Line ${index + 1}: amounts must be >= 0`);
    }
    if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      throw new Error(
        `Line ${index + 1}: exactly one of debit/credit must be non-zero`,
      );
    }
    return {
      accountId,
      debit,
      credit,
      memo: normalizeMemo(line.memo ?? null),
    };
  });
}

export function assertJournalBalanced(
  lines: Array<{ debit: number; credit: number }>,
): void {
  const debit = round4(lines.reduce((sum, line) => sum + line.debit, 0));
  const credit = round4(lines.reduce((sum, line) => sum + line.credit, 0));
  if (Math.abs(debit - credit) > 1e-9) {
    throw new Error(
      `Journal lines must balance (debit ${debit} != credit ${credit})`,
    );
  }
}
