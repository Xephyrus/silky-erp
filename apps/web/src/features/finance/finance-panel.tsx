'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@silky/ui';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  CustomerDto,
  FinanceAgingBucket,
  FinanceAgingLineDto,
  FinanceAgingSummaryDto,
  VendorDto,
} from '@silky/contracts';
import {
  ApiError,
  financeAgingApi,
  purchaseApi,
  purchaseDebitNoteApi,
  purchaseInvoiceApi,
  salesApi,
  salesCreditNoteApi,
  salesInvoiceApi,
} from '../../lib/api';

const BUCKET_LABELS: Record<FinanceAgingBucket, string> = {
  '0_30': '0–30 天',
  '31_60': '31–60 天',
  '61_90': '61–90 天',
  '90_plus': '90+ 天',
};

const DOC_TYPE_LABELS: Record<FinanceAgingLineDto['docType'], string> = {
  sales_invoice: '应收发票',
  sales_credit_note: '贷项通知',
  purchase_invoice: '应付账单',
  purchase_debit_note: '借项通知',
};

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要更高角色）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

function lineKey(line: FinanceAgingLineDto): string {
  return `${line.docType}:${line.id}`;
}

export function FinancePanel() {
  const [ar, setAr] = useState<FinanceAgingSummaryDto | null>(null);
  const [ap, setAp] = useState<FinanceAgingSummaryDto | null>(null);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});

  const customerMap = useMemo(
    () => new Map(customers.map((row) => [row.id, row])),
    [customers],
  );
  const vendorMap = useMemo(() => new Map(vendors.map((row) => [row.id, row])), [vendors]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextAr, nextAp, nextCustomers, nextVendors] = await Promise.all([
        financeAgingApi.ar(),
        financeAgingApi.ap(),
        salesApi.listCustomers(),
        purchaseApi.listVendors(),
      ]);
      setAr(nextAr);
      setAp(nextAp);
      setCustomers(nextCustomers);
      setVendors(nextVendors);
      setPayAmounts((prev) => {
        const next: Record<string, string> = {};
        for (const line of [...nextAr.lines, ...nextAp.lines]) {
          const key = lineKey(line);
          // Notes use signed-negative openAmount in aging; payment APIs expect positive.
          next[key] = prev[key] ?? String(Math.abs(line.openAmount));
        }
        return next;
      });
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onPay(line: FinanceAgingLineDto) {
    const key = lineKey(line);
    const amount = Number(payAmounts[key] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('请输入正数金额');
      return;
    }
    setBusyId(key);
    setError(null);
    setMessage(null);
    try {
      if (line.docType === 'sales_invoice') {
        const updated = await salesInvoiceApi.recordPayment(line.id, { amount });
        setMessage(`${updated.number} 已收款 ${amount}`);
      } else if (line.docType === 'sales_credit_note') {
        const updated = await salesCreditNoteApi.recordPayment(line.id, { amount });
        setMessage(`${updated.number} 已退款 ${amount}`);
      } else if (line.docType === 'purchase_invoice') {
        const updated = await purchaseInvoiceApi.recordPayment(line.id, { amount });
        setMessage(`${updated.number} 已付款 ${amount}`);
      } else {
        const updated = await purchaseDebitNoteApi.recordPayment(line.id, { amount });
        setMessage(`${updated.number} 已冲账 ${amount}`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function renderBuckets(summary: FinanceAgingSummaryDto | null, title: string) {
    return (
      <div className="panel mb-4">
        <h2 className="mb-3 text-base">{title}</h2>
        {loading || !summary ? (
          <p className="status-msg">加载中…</p>
        ) : (
          <>
            <p className="status-msg mt-0">
              净未结 <strong>{summary.totalOpenAmount}</strong>
              {' · '}发票 {summary.invoiceOpenAmount}
              {' · '}贷/借项 {summary.noteOpenAmount}
              {' · '}asOf{' '}
              <span className="mono">{new Date(summary.asOf).toLocaleString()}</span>
            </p>
            <div className="form-grid mb-3">
              {summary.buckets.map((row) => (
                <div key={row.bucket} className="rounded-md border px-3 py-2">
                  <div className="text-muted-foreground text-xs">
                    {BUCKET_LABELS[row.bucket]}
                  </div>
                  <div className="num text-lg font-semibold">{row.openAmount}</div>
                  <div className="status-msg">{row.count} 笔</div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  function renderLines(
    summary: FinanceAgingSummaryDto | null,
    side: 'ar' | 'ap',
  ) {
    const partnerLabel = side === 'ar' ? '客户' : '供应商';
    const payLabel =
      side === 'ar'
        ? (docType: FinanceAgingLineDto['docType']) =>
            docType === 'sales_credit_note' ? '退款' : '收款'
        : (docType: FinanceAgingLineDto['docType']) =>
            docType === 'purchase_debit_note' ? '冲账' : '付款';

    return (
      <div className="panel mb-4">
        <h2 className="mb-3 text-base">{side === 'ar' ? '应收开放单据' : '应付开放单据'}</h2>
        {loading || !summary ? (
          <p className="status-msg">加载中…</p>
        ) : summary.lines.length === 0 ? (
          <p className="status-msg">暂无未结单据</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>类型</th>
                <th>单号</th>
                <th>{partnerLabel}</th>
                <th>状态</th>
                <th className="num">未结</th>
                <th className="num">账龄天</th>
                <th>分桶</th>
                <th>收付</th>
              </tr>
            </thead>
            <tbody>
              {summary.lines.map((line) => {
                const key = lineKey(line);
                const partner =
                  side === 'ar'
                    ? customerMap.get(line.partnerId)
                    : vendorMap.get(line.partnerId);
                return (
                  <tr key={key}>
                    <td>{DOC_TYPE_LABELS[line.docType]}</td>
                    <td className="mono">{line.number}</td>
                    <td>
                      {partner
                        ? `${partner.code} · ${partner.name}`
                        : line.partnerId.slice(0, 8)}
                    </td>
                    <td>
                      <StatusBadge status={line.status} />
                    </td>
                    <td className="num">{line.openAmount}</td>
                    <td className="num">{line.daysOutstanding}</td>
                    <td>{BUCKET_LABELS[line.bucket]}</td>
                    <td>
                      <div className="form-actions">
                        <input
                          className="field num"
                          value={payAmounts[key] ?? ''}
                          onChange={(e) =>
                            setPayAmounts((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }))
                          }
                        />
                        <Button
                          type="button"
                          disabled={busyId === key}
                          onClick={() => void onPay(line)}
                        >
                          {busyId === key ? '…' : payLabel(line.docType)}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">财务</h1>
          <p className="status-msg mt-1">
            应收/应付账龄（按签发日）与开放单据收付款；新建发票仍在销售/采购面板。
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          刷新
        </Button>
      </div>

      <StatusBanner message={message} error={error} />

      {renderBuckets(ar, '应收账龄')}
      {renderLines(ar, 'ar')}
      {renderBuckets(ap, '应付账龄')}
      {renderLines(ap, 'ap')}
    </div>
  );
}
