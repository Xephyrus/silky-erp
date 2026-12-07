'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@silky/ui';
import { GlAccountType } from '@silky/common';
import { CardsSkeleton, TableSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  CustomerDto,
  FinanceAgingBucket,
  FinanceAgingLineDto,
  FinanceAgingSummaryDto,
  GlAccountBalanceDto,
  GlAccountDto,
  GlJournalDto,
  TaxRateDto,
  VendorDto,
} from '@silky/contracts';
import {
  ApiError,
  financeAgingApi,
  glAccountApi,
  glJournalApi,
  purchaseApi,
  purchaseDebitNoteApi,
  purchaseInvoiceApi,
  salesApi,
  salesCreditNoteApi,
  salesInvoiceApi,
  taxRateApi,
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

const ACCOUNT_TYPE_LABELS: Record<GlAccountType, string> = {
  [GlAccountType.ASSET]: '资产',
  [GlAccountType.LIABILITY]: '负债',
  [GlAccountType.EQUITY]: '权益',
  [GlAccountType.REVENUE]: '收入',
  [GlAccountType.EXPENSE]: '费用',
};

const ACCOUNT_TYPES = Object.values(GlAccountType);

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

type JournalDraftLine = {
  accountId: string;
  debit: string;
  credit: string;
};

export function FinancePanel() {
  const [ar, setAr] = useState<FinanceAgingSummaryDto | null>(null);
  const [ap, setAp] = useState<FinanceAgingSummaryDto | null>(null);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [accounts, setAccounts] = useState<GlAccountDto[]>([]);
  const [journals, setJournals] = useState<GlJournalDto[]>([]);
  const [balances, setBalances] = useState<GlAccountBalanceDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});

  const [taxCode, setTaxCode] = useState('VAT13');
  const [taxName, setTaxName] = useState('增值税 13%');
  const [taxRateValue, setTaxRateValue] = useState('0.13');
  const [taxIsDefault, setTaxIsDefault] = useState(true);

  const [acctCode, setAcctCode] = useState('');
  const [acctName, setAcctName] = useState('');
  const [acctType, setAcctType] = useState<GlAccountType>(GlAccountType.ASSET);

  const [journalMemo, setJournalMemo] = useState('');
  const [journalLines, setJournalLines] = useState<JournalDraftLine[]>([
    { accountId: '', debit: '', credit: '' },
    { accountId: '', debit: '', credit: '' },
  ]);

  const customerMap = useMemo(
    () => new Map(customers.map((row) => [row.id, row])),
    [customers],
  );
  const vendorMap = useMemo(() => new Map(vendors.map((row) => [row.id, row])), [vendors]);
  const accountMap = useMemo(
    () => new Map(accounts.map((row) => [row.id, row])),
    [accounts],
  );
  const postableAccounts = useMemo(
    () => accounts.filter((row) => row.isPostable),
    [accounts],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextAr,
        nextAp,
        nextCustomers,
        nextVendors,
        nextTaxRates,
        nextAccounts,
        nextJournals,
        nextBalances,
      ] = await Promise.all([
        financeAgingApi.ar(),
        financeAgingApi.ap(),
        salesApi.listCustomers(),
        purchaseApi.listVendors(),
        taxRateApi.list(),
        glAccountApi.list(),
        glJournalApi.list({ page: 1, pageSize: 20 }),
        glAccountApi.balances(),
      ]);
      setAr(nextAr);
      setAp(nextAp);
      setCustomers(nextCustomers);
      setVendors(nextVendors);
      setTaxRates(nextTaxRates);
      setAccounts(nextAccounts);
      setJournals(nextJournals.items);
      setBalances(nextBalances);
      setPayAmounts((prev) => {
        const next: Record<string, string> = {};
        for (const line of [...nextAr.lines, ...nextAp.lines]) {
          const key = lineKey(line);
          next[key] = prev[key] ?? String(Math.abs(line.openAmount));
        }
        return next;
      });
      setJournalLines((prev) => {
        if (prev.some((line) => line.accountId)) return prev;
        const first = nextAccounts.find((row) => row.isPostable)?.id ?? '';
        const second =
          nextAccounts.find((row) => row.isPostable && row.id !== first)?.id ?? first;
        return [
          { accountId: first, debit: '', credit: '' },
          { accountId: second, debit: '', credit: '' },
        ];
      });
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
      setHasLoaded(true);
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

  async function onCreateTaxRate(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const rate = Number(taxRateValue);
    if (!taxCode.trim() || !taxName.trim() || !Number.isFinite(rate) || rate < 0) {
      setError('请填写有效税率编码、名称与非负比率（如 0.13）');
      return;
    }
    setBusyId('create-tax');
    try {
      const created = await taxRateApi.create({
        code: taxCode.trim(),
        name: taxName.trim(),
        rate,
        isDefault: taxIsDefault,
        isActive: true,
      });
      setMessage(`税率 ${created.code} 已创建`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onSetDefaultTax(rate: TaxRateDto) {
    setBusyId(rate.id);
    setError(null);
    setMessage(null);
    try {
      await taxRateApi.update(rate.id, { isDefault: true, isActive: true });
      setMessage(`已将 ${rate.code} 设为默认税率`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateAccount(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!acctCode.trim() || !acctName.trim()) {
      setError('请填写科目编码与名称');
      return;
    }
    setBusyId('create-acct');
    try {
      const created = await glAccountApi.create({
        code: acctCode.trim(),
        name: acctName.trim(),
        type: acctType,
        isPostable: true,
      });
      setMessage(`科目 ${created.code} 已创建`);
      setAcctCode('');
      setAcctName('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateJournal(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const lines = journalLines
      .map((line) => ({
        accountId: line.accountId,
        debit: Number(line.debit || 0),
        credit: Number(line.credit || 0),
      }))
      .filter((line) => line.accountId && (line.debit > 0 || line.credit > 0));
    if (lines.length < 2) {
      setError('手录凭证至少两行有效分录');
      return;
    }
    const debitSum = lines.reduce((sum, line) => sum + line.debit, 0);
    const creditSum = lines.reduce((sum, line) => sum + line.credit, 0);
    if (Math.abs(debitSum - creditSum) > 0.0001) {
      setError(`借贷不平衡：借 ${debitSum} / 贷 ${creditSum}`);
      return;
    }
    setBusyId('create-journal');
    try {
      const created = await glJournalApi.create({
        memo: journalMemo.trim() || undefined,
        lines: lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit > 0 ? line.debit : undefined,
          credit: line.credit > 0 ? line.credit : undefined,
        })),
      });
      setMessage(`凭证 ${created.number} 已创建（DRAFT）`);
      setJournalMemo('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onPostJournal(journal: GlJournalDto) {
    setBusyId(journal.id);
    setError(null);
    setMessage(null);
    try {
      const posted = await glJournalApi.post(journal.id);
      setMessage(`凭证 ${posted.number} 已过账`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function renderBuckets(summary: FinanceAgingSummaryDto | null, title: string) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!hasLoaded && loading && !summary ? (
            <CardsSkeleton count={4} className="xl:grid-cols-4" />
          ) : !summary ? (
            <div className="min-h-36">
              <p className="status-msg">暂无账龄数据</p>
            </div>
          ) : (
            <>
              <p className="status-msg">
                净未结 <strong>{summary.totalOpenAmount}</strong>
                {' · '}发票 {summary.invoiceOpenAmount}
                {' · '}贷/借项 {summary.noteOpenAmount}
                {' · '}asOf{' '}
                <span className="mono">{new Date(summary.asOf).toLocaleString()}</span>
              </p>
              <div className="form-grid">
                {summary.buckets.map((row) => (
                  <div
                    key={row.bucket}
                    className="bg-muted/30 ring-foreground/5 rounded-lg px-3 py-2 ring-1"
                  >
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
        </CardContent>
      </Card>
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
      <Card>
        <CardHeader>
          <CardTitle>{side === 'ar' ? '应收开放单据' : '应付开放单据'}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!hasLoaded && loading && !summary ? (
            <TableSkeleton />
          ) : !summary || summary.lines.length === 0 ? (
            <div className="min-h-76">
              <p className="status-msg">暂无未结单据</p>
            </div>
          ) : (
            <Table className={loading ? 'table table-busy' : 'table'}>
              <TableHeader>
                <TableRow>
                  <TableHead>类型</TableHead>
                  <TableHead>单号</TableHead>
                  <TableHead>{partnerLabel}</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="num">未结</TableHead>
                  <TableHead className="num">账龄天</TableHead>
                  <TableHead>分桶</TableHead>
                  <TableHead>收付</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.lines.map((line) => {
                  const key = lineKey(line);
                  const partner =
                    side === 'ar'
                      ? customerMap.get(line.partnerId)
                      : vendorMap.get(line.partnerId);
                  return (
                    <TableRow key={key}>
                      <TableCell>{DOC_TYPE_LABELS[line.docType]}</TableCell>
                      <TableCell className="mono">{line.number}</TableCell>
                      <TableCell>
                        {partner
                          ? `${partner.code} · ${partner.name}`
                          : line.partnerId.slice(0, 8)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={line.status} />
                      </TableCell>
                      <TableCell className="num">{line.openAmount}</TableCell>
                      <TableCell className="num">{line.daysOutstanding}</TableCell>
                      <TableCell>{BUCKET_LABELS[line.bucket]}</TableCell>
                      <TableCell>
                        <div className="form-actions">
                          <Input
                            className="num"
                            name="payAmounts"
                            autoComplete="off"
                            type="number"
                            min="0"
                            step="any"
                            aria-label={`${payLabel(line.docType)}金额 ${line.number}`}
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
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>财务</h1>
          <p className="lede">
            应收/应付账龄与开放单据收付款；税率、科目表、凭证与科目余额（Phase-lite
            总账雏形）。新建发票仍在销售/采购面板。
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          刷新
        </Button>
      </div>

      <StatusBanner
        message={message}
        error={error}
        loading={loading ? '加载财务…' : null}
      />

      {renderBuckets(ar, '应收账龄')}
      {renderLines(ar, 'ar')}
      {renderBuckets(ap, '应付账龄')}
      {renderLines(ap, 'ap')}

      <div className="panel">
        <h2>税率主档</h2>
        <p className="status-msg mt-0">
          发票含税合计按税率拆净额/税额；未绑税率则税额为 0。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateTaxRate}>
          <label>
            编码
            <Input
              className="field"
              value={taxCode}
              onChange={(e) => setTaxCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <Input
              className="field"
              value={taxName}
              onChange={(e) => setTaxName(e.target.value)}
              required
            />
          </label>
          <label>
            比率
            <Input
              className="field num"
              type="number"
              min="0"
              step="any"
              value={taxRateValue}
              onChange={(e) => setTaxRateValue(e.target.value)}
              required
            />
          </label>
          <label className="flex items-center gap-2 self-end pb-2">
            <Checkbox
              checked={taxIsDefault}
              onCheckedChange={(checked) => setTaxIsDefault(checked === true)}
            />
            设为默认
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-tax'}>
              新建税率
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : taxRates.length === 0 ? (
          <p className="status-msg">暂无税率</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>名称</TableHead>
                <TableHead className="num">比率</TableHead>
                <TableHead>默认</TableHead>
                <TableHead>启用</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {taxRates.map((rate) => (
                <TableRow key={rate.id}>
                  <TableCell className="mono">{rate.code}</TableCell>
                  <TableCell>{rate.name}</TableCell>
                  <TableCell className="num">{(Number(rate.rate) * 100).toFixed(2)}%</TableCell>
                  <TableCell>{rate.isDefault ? '是' : '—'}</TableCell>
                  <TableCell>{rate.isActive ? '是' : '否'}</TableCell>
                  <TableCell>
                    {!rate.isDefault ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === rate.id}
                        onClick={() => void onSetDefaultTax(rate)}
                      >
                        设默认
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>科目表</h2>
        <p className="status-msg mt-0">
          租户首次访问会种子默认科目（现金、应收、应付、收入、进销项税等）。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateAccount}>
          <label>
            编码
            <Input
              className="field"
              value={acctCode}
              onChange={(e) => setAcctCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <Input
              className="field"
              value={acctName}
              onChange={(e) => setAcctName(e.target.value)}
              required
            />
          </label>
          <label>
            类型
            <NativeSelect
              className="w-full"
              value={acctType}
              onChange={(e) => setAcctType(e.target.value as GlAccountType)}
            >
              {ACCOUNT_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {ACCOUNT_TYPE_LABELS[type]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-acct'}>
              新建科目
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : accounts.length === 0 ? (
          <p className="status-msg">暂无科目</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>可过账</TableHead>
                <TableHead>系统</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((acct) => (
                <TableRow key={acct.id}>
                  <TableCell className="mono">{acct.code}</TableCell>
                  <TableCell>{acct.name}</TableCell>
                  <TableCell>{ACCOUNT_TYPE_LABELS[acct.type] ?? acct.type}</TableCell>
                  <TableCell>{acct.isPostable ? '是' : '否'}</TableCell>
                  <TableCell>{acct.isSystem ? '是' : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>凭证</h2>
        <p className="status-msg mt-0">
          手录须借贷平衡；发票签发/收付款会自动生成已过账凭证。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateJournal}>
          <label className="col-span-full">
            摘要
            <Input
              className="field"
              value={journalMemo}
              onChange={(e) => setJournalMemo(e.target.value)}
              placeholder="可选"
            />
          </label>
          {journalLines.map((line, index) => (
            <div key={index} className="form-grid col-span-full border-t pt-3">
              <label>
                科目
                <NativeSelect
                  className="w-full"
                  value={line.accountId}
                  onChange={(e) =>
                    setJournalLines((prev) =>
                      prev.map((row, i) =>
                        i === index ? { ...row, accountId: e.target.value } : row,
                      ),
                    )
                  }
                >
                  <NativeSelectOption value="">选择科目</NativeSelectOption>
                  {postableAccounts.map((acct) => (
                    <NativeSelectOption key={acct.id} value={acct.id}>
                      {acct.code} · {acct.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label>
                借方
                <Input
                  className="field num"
                  type="number"
                  min="0"
                  step="any"
                  value={line.debit}
                  onChange={(e) =>
                    setJournalLines((prev) =>
                      prev.map((row, i) =>
                        i === index ? { ...row, debit: e.target.value, credit: '' } : row,
                      ),
                    )
                  }
                />
              </label>
              <label>
                贷方
                <Input
                  className="field num"
                  type="number"
                  min="0"
                  step="any"
                  value={line.credit}
                  onChange={(e) =>
                    setJournalLines((prev) =>
                      prev.map((row, i) =>
                        i === index ? { ...row, credit: e.target.value, debit: '' } : row,
                      ),
                    )
                  }
                />
              </label>
            </div>
          ))}
          <div className="form-actions col-span-full">
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setJournalLines((prev) => [
                  ...prev,
                  { accountId: postableAccounts[0]?.id ?? '', debit: '', credit: '' },
                ])
              }
            >
              加行
            </Button>
            <Button type="submit" disabled={busyId === 'create-journal'}>
              新建草稿凭证
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : journals.length === 0 ? (
          <p className="status-msg">暂无凭证</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>来源</TableHead>
                <TableHead>摘要</TableHead>
                <TableHead className="num">借方</TableHead>
                <TableHead className="num">贷方</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {journals.map((journal) => {
                const debit = journal.lines.reduce((sum, line) => sum + Number(line.debit), 0);
                const credit = journal.lines.reduce(
                  (sum, line) => sum + Number(line.credit),
                  0,
                );
                return (
                  <TableRow key={journal.id}>
                    <TableCell className="mono">{journal.number}</TableCell>
                    <TableCell>
                      <StatusBadge status={journal.status} />
                    </TableCell>
                    <TableCell className="mono">
                      {journal.sourceType
                        ? `${journal.sourceType}:${(journal.sourceId ?? '').slice(0, 8)}`
                        : '手录'}
                    </TableCell>
                    <TableCell>{journal.memo || '—'}</TableCell>
                    <TableCell className="num">{debit}</TableCell>
                    <TableCell className="num">{credit}</TableCell>
                    <TableCell>
                      {journal.status === 'DRAFT' ? (
                        <Button
                          type="button"
                          disabled={busyId === journal.id}
                          onClick={() => void onPostJournal(journal)}
                        >
                          过账
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>科目余额</h2>
        <p className="status-msg mt-0">按已过账凭证汇总；余额 = 借方合计 − 贷方合计。</p>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : balances.length === 0 ? (
          <p className="status-msg">暂无余额（尚无已过账凭证）</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>名称</TableHead>
                <TableHead>类型</TableHead>
                <TableHead className="num">借方合计</TableHead>
                <TableHead className="num">贷方合计</TableHead>
                <TableHead className="num">余额</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {balances.map((row) => (
                <TableRow key={row.accountId}>
                  <TableCell className="mono">{row.code}</TableCell>
                  <TableCell>
                    {accountMap.get(row.accountId)?.name ?? row.name}
                  </TableCell>
                  <TableCell>{ACCOUNT_TYPE_LABELS[row.type] ?? row.type}</TableCell>
                  <TableCell className="num">{row.debitTotal}</TableCell>
                  <TableCell className="num">{row.creditTotal}</TableCell>
                  <TableCell className="num">{row.balance}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
