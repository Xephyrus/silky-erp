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
  if (!Number.isFinite(value)) return value;
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

/** Accumulate money at 4dp (avoids IEEE drift across many adds). */
export function addMoney(sum: number, delta: number): number {
  return round4(Number(sum) + Number(delta));
}

/** qty×price / amount×rate style product at 4dp. */
export function moneyProduct(a: number, b: number): number {
  return round4(Number(a) * Number(b));
}

/** Open doc amount in reporting/base currency (4dp). */
export function openAmountInBase(
  totalAmount: number,
  paidAmount: number,
  exchangeRate = 1,
): number {
  const rate = Number(exchangeRate);
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
  return moneyProduct(round4(Number(totalAmount) - Number(paidAmount)), safeRate);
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
    throw new Error('finance.journal.memoMaxLength');
  }
  return trimmed;
}

export function normalizeJournalLines(lines: JournalLineDraft[]): NormalizedJournalLine[] {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('finance.journal.requiresAtLeastTwoLines');
  }
  return lines.map((line, index) => {
    const accountId = String(line.accountId || '').trim();
    if (!accountId) {
      throw new Error(
        JSON.stringify({
          message: 'finance.journal.lineAccountIdRequired',
          args: { line: index + 1 },
        }),
      );
    }
    const debit = round4(Number(line.debit) || 0);
    const credit = round4(Number(line.credit) || 0);
    if (debit < 0 || credit < 0) {
      throw new Error(
        JSON.stringify({
          message: 'finance.journal.lineAmountsNonNegative',
          args: { line: index + 1 },
        }),
      );
    }
    if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      throw new Error(
        JSON.stringify({
          message: 'finance.journal.lineExactlyOneAmount',
          args: { line: index + 1 },
        }),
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

export function assertJournalBalanced(lines: Array<{ debit: number; credit: number }>): void {
  const debit = round4(lines.reduce((sum, line) => round4(sum + line.debit), 0));
  const credit = round4(lines.reduce((sum, line) => round4(sum + line.credit), 0));
  if (Math.abs(debit - credit) > 1e-9) {
    throw new Error(
      JSON.stringify({
        message: 'finance.journal.linesMustBalance',
        args: { debit, credit },
      }),
    );
  }
}
