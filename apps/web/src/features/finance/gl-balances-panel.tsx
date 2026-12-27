'use client';

import { useMemo } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import { GlAccountType } from '@silky/common';
import type {
  GlAccountBalanceDto,
  GlAccountDto,
  PageMeta,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { useT } from '../i18n/locale-provider';

/** Finance money at 4dp — collapse IEEE float display noise. */
function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

const ACCOUNT_TYPE_KEYS: Record<
  GlAccountType,
  | 'finance.coa.type.asset'
  | 'finance.coa.type.liability'
  | 'finance.coa.type.equity'
  | 'finance.coa.type.revenue'
  | 'finance.coa.type.expense'
> = {
  [GlAccountType.ASSET]: 'finance.coa.type.asset',
  [GlAccountType.LIABILITY]: 'finance.coa.type.liability',
  [GlAccountType.EQUITY]: 'finance.coa.type.equity',
  [GlAccountType.REVENUE]: 'finance.coa.type.revenue',
  [GlAccountType.EXPENSE]: 'finance.coa.type.expense',
};

type GlBalancesPanelProps = {
  liveAccounts: GlAccountDto[];
  balances: GlAccountBalanceDto[];
  balancePage: number;
  balanceMeta: PageMeta | null;
  pageBusy: boolean;
  onLoadBalancesPage: (page: number) => void;
};

export function GlBalancesPanel({
  liveAccounts,
  balances,
  balancePage,
  balanceMeta,
  pageBusy,
  onLoadBalancesPage,
}: GlBalancesPanelProps) {
  const t = useT();
  const accountMap = useMemo(
    () => new Map(liveAccounts.map((row) => [row.id, row])),
    [liveAccounts],
  );

  return (
    <div className="panel">
      <h2>{t('finance.balances.title')}</h2>
      <p className="status-msg mt-0">{t('finance.balances.lede')}</p>
      {balances.length === 0 ? (
        <p className="status-msg">{t('finance.balances.empty')}</p>
      ) : (
        <Table className="table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.encoding')}</TableHead>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('common.type')}</TableHead>
              <TableHead>{t('finance.coa.currency')}</TableHead>
              <TableHead className="num">
                {t('finance.balances.colDebitTotal')}
              </TableHead>
              <TableHead className="num">
                {t('finance.balances.colCreditTotal')}
              </TableHead>
              <TableHead className="num">
                {t('finance.balances.colBalance')}
              </TableHead>
              <TableHead className="num">
                {t('finance.balances.colForeign')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {balances.map((row) => (
              <TableRow key={row.accountId}>
                <TableCell className="mono">{row.code}</TableCell>
                <TableCell>
                  {accountMap.get(row.accountId)?.name ?? row.name}
                </TableCell>
                <TableCell>
                  {t(ACCOUNT_TYPE_KEYS[row.type]) ?? row.type}
                </TableCell>
                <TableCell>{row.currency ?? '—'}</TableCell>
                <TableCell className="num">
                  {formatMoney(row.debitTotal)}
                </TableCell>
                <TableCell className="num">
                  {formatMoney(row.creditTotal)}
                </TableCell>
                <TableCell className="num">
                  {formatMoney(row.balance)}
                </TableCell>
                <TableCell className="num">
                  {row.foreignBalance == null
                    ? '—'
                    : formatMoney(row.foreignBalance)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pager
        page={balancePage}
        totalPages={balanceMeta?.totalPages ?? 1}
        total={balanceMeta?.total ?? balances.length}
        busy={pageBusy}
        onChange={onLoadBalancesPage}
      />
    </div>
  );
}
