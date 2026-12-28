import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  BankAccountEntity,
  TenantEntity,
} from '@silky/database';
import { resolveDocFx } from '../gl/fx.util.js';
import { round4 } from '../gl/gl-math.util.js';

/** Resolve optional bank for AR/AP receipts/payments. Omit/blank → null (GL defaults to 1001). */
export async function resolvePaymentBankAccount(
  manager: EntityManager,
  tenantId: string,
  bankAccountId: string | undefined | null,
  baseCurrencyMismatchKey: string,
): Promise<BankAccountEntity | null> {
  const id =
    bankAccountId != null && String(bankAccountId).trim()
      ? String(bankAccountId).trim()
      : '';
  if (!id) return null;

  const bank = await manager.getRepository(BankAccountEntity).findOne({
    where: { id, tenantId },
  });
  if (!bank) {
    throw new NotFoundException('finance.bank.accountNotFound');
  }
  if (!bank.isActive) {
    throw new BadRequestException('finance.bank.accountInactive');
  }
  const tenant = await manager.getRepository(TenantEntity).findOne({
    where: { id: tenantId },
  });
  const baseCurrency = tenant?.baseCurrency || 'CNY';
  if (bank.currency && bank.currency !== baseCurrency) {
    throw new BadRequestException(baseCurrencyMismatchKey);
  }
  return bank;
}

export async function resolveDocFxForTenant(
  manager: EntityManager,
  tenantId: string,
  currency?: string | null,
  exchangeRate?: number | string | null,
): Promise<{ currency: string; exchangeRate: number; baseCurrency: string }> {
  const tenant = await manager.getRepository(TenantEntity).findOne({
    where: { id: tenantId },
  });
  if (!tenant) {
    throw new NotFoundException('org.tenantNotFound');
  }
  const baseCurrency = tenant.baseCurrency || 'CNY';
  try {
    return {
      ...resolveDocFx({
        baseCurrency,
        currency,
        exchangeRate,
      }),
      baseCurrency,
    };
  } catch (err) {
    if (err instanceof Error) {
      throw new BadRequestException(err.message);
    }
    throw err;
  }
}

export function normalizeDueDate(
  value: string | null | undefined,
  invalidKey: string,
): string | null {
  if (value == null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new BadRequestException({
      message: invalidKey,
      args: { field: 'dueDate' },
    });
  }
  const [y, m, d] = trimmed.split('-').map((part) => Number(part));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new BadRequestException({
      message: invalidKey,
      args: { field: 'dueDate' },
    });
  }
  return trimmed;
}

export function resolveDueDateFromTerms(
  issuedIsoDate: string,
  paymentTermsDays: number | null | undefined,
): string {
  const days = Math.max(0, Math.trunc(Number(paymentTermsDays) || 0));
  const [y, m, d] = issuedIsoDate.split('-').map((part) => Number(part));
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Map ISSUED / PARTIALLY_PAID / PAID from total vs paid (4dp). */
export function applyIssuedDocPaidStatus(
  row: {
    totalAmount: string | number;
    paidAmount: string | number;
    status: string;
  },
  statuses: { paid: string; partiallyPaid: string; issued: string },
): void {
  const total = round4(Number(row.totalAmount));
  const paid = round4(Number(row.paidAmount));
  if (paid + 1e-9 >= total) {
    row.status = statuses.paid;
  } else if (paid > 0) {
    row.status = statuses.partiallyPaid;
  } else {
    row.status = statuses.issued;
  }
}
