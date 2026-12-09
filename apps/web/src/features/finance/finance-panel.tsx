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
  Textarea,
} from '@silky/ui';
import { GlAccountType } from '@silky/common';
import { CardsSkeleton, TableSkeleton } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  AccountingPeriodDto,
  BankAccountDto,
  BankReconCandidateDto,
  BankStatementDto,
  CashFlowStatementDto,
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
  accountingPeriodApi,
  bankAccountApi,
  bankStatementApi,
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

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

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
  const [periods, setPeriods] = useState<AccountingPeriodDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [statements, setStatements] = useState<BankStatementDto[]>([]);
  const [candidates, setCandidates] = useState<BankReconCandidateDto[]>([]);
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

  const [periodYear, setPeriodYear] = useState(new Date().getUTCFullYear());
  const [monthEndYear, setMonthEndYear] = useState(new Date().getUTCFullYear());
  const [monthEndMonth, setMonthEndMonth] = useState(
    new Date().getUTCMonth() + 1,
  );
  const [yearEndYear, setYearEndYear] = useState(new Date().getUTCFullYear());
  const [cashFlowFrom, setCashFlowFrom] = useState(
    () => `${new Date().getUTCFullYear()}-01-01`,
  );
  const [cashFlowTo, setCashFlowTo] = useState(todayIsoDate());
  const [cashFlow, setCashFlow] = useState<CashFlowStatementDto | null>(null);
  const [bankCode, setBankCode] = useState('MAIN-BANK');
  const [bankName, setBankName] = useState('基本户');
  const [bankGlAccountId, setBankGlAccountId] = useState('');
  const [stmtBankAccountId, setStmtBankAccountId] = useState('');
  const [stmtDate, setStmtDate] = useState(todayIsoDate());
  const [stmtOpening, setStmtOpening] = useState('0');
  const [stmtClosing, setStmtClosing] = useState('0');
  const [stmtLineAmount, setStmtLineAmount] = useState('');
  const [stmtLineMemo, setStmtLineMemo] = useState('');
  const [selectedStatementId, setSelectedStatementId] = useState<string | null>(
    null,
  );
  const [matchCandidateByLine, setMatchCandidateByLine] = useState<
    Record<string, string>
  >({});
  const [matchAmountByLine, setMatchAmountByLine] = useState<
    Record<string, string>
  >({});
  const [importCsvText, setImportCsvText] = useState(
    'txnDate,amount,memo\n',
  );

  const [journalEntryDate, setJournalEntryDate] = useState(todayIsoDate());
  const [journalMemo, setJournalMemo] = useState('');
  const [editingJournalId, setEditingJournalId] = useState<string | null>(null);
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
        nextPeriods,
        nextBankAccounts,
        nextStatements,
      ] = await Promise.all([
        financeAgingApi.ar(),
        financeAgingApi.ap(),
        salesApi.listCustomers(),
        purchaseApi.listVendors(),
        taxRateApi.list(),
        glAccountApi.list(),
        glJournalApi.list({ page: 1, pageSize: 30 }),
        glAccountApi.balances(),
        accountingPeriodApi.list({ year: periodYear }),
        bankAccountApi.list(),
        bankStatementApi.list(),
      ]);
      setAr(nextAr);
      setAp(nextAp);
      setCustomers(nextCustomers);
      setVendors(nextVendors);
      setTaxRates(nextTaxRates);
      setAccounts(nextAccounts);
      setJournals(nextJournals.items);
      setBalances(nextBalances);
      setPeriods(nextPeriods);
      setBankAccounts(nextBankAccounts);
      setStatements(nextStatements);
      if (!bankGlAccountId) {
        const cash = nextAccounts.find((row) => row.code === '1001');
        if (cash) setBankGlAccountId(cash.id);
      }
      if (!stmtBankAccountId && nextBankAccounts[0]) {
        setStmtBankAccountId(nextBankAccounts[0].id);
      }
      if (selectedStatementId) {
        const still = nextStatements.find((row) => row.id === selectedStatementId);
        if (!still) {
          setSelectedStatementId(null);
          setCandidates([]);
        }
      }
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
  }, [periodYear, bankGlAccountId, stmtBankAccountId, selectedStatementId]);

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
    if (!/^\d{4}-\d{2}-\d{2}$/.test(journalEntryDate)) {
      setError('凭证日期须为 YYYY-MM-DD');
      return;
    }
    setBusyId(editingJournalId ? `save-${editingJournalId}` : 'create-journal');
    try {
      const payload = {
        entryDate: journalEntryDate,
        memo: journalMemo.trim() || undefined,
        lines: lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit > 0 ? line.debit : undefined,
          credit: line.credit > 0 ? line.credit : undefined,
        })),
      };
      if (editingJournalId) {
        const updated = await glJournalApi.update(editingJournalId, payload);
        setMessage(`凭证 ${updated.number} 已更新`);
        setEditingJournalId(null);
      } else {
        const created = await glJournalApi.create(payload);
        setMessage(`凭证 ${created.number} 已创建（DRAFT）`);
      }
      setJournalMemo('');
      setJournalEntryDate(todayIsoDate());
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  function loadJournalDraft(journal: GlJournalDto) {
    setEditingJournalId(journal.id);
    setJournalEntryDate(journal.entryDate);
    setJournalMemo(journal.memo ?? '');
    setJournalLines(
      journal.lines.map((line) => ({
        accountId: line.accountId,
        debit: Number(line.debit) > 0 ? String(line.debit) : '',
        credit: Number(line.credit) > 0 ? String(line.credit) : '',
      })),
    );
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

  async function onDeleteJournal(journal: GlJournalDto) {
    if (!window.confirm(`删除草稿凭证 ${journal.number}？`)) return;
    setBusyId(`del-${journal.id}`);
    setError(null);
    setMessage(null);
    try {
      await glJournalApi.delete(journal.id);
      if (editingJournalId === journal.id) setEditingJournalId(null);
      setMessage(`凭证 ${journal.number} 已删除`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onReverseJournal(journal: GlJournalDto) {
    if (!window.confirm(`冲销已过账凭证 ${journal.number}？`)) return;
    setBusyId(`rev-${journal.id}`);
    setError(null);
    setMessage(null);
    try {
      const reversing = await glJournalApi.reverse(journal.id);
      setMessage(`已生成冲销凭证 ${reversing.number}`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onEnsurePeriods() {
    setBusyId('ensure-periods');
    setError(null);
    setMessage(null);
    try {
      const rows = await accountingPeriodApi.ensureYear({ year: periodYear });
      setPeriods(rows);
      setMessage(`已确保 ${periodYear} 年 12 个会计期间`);
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onClosePeriod(period: AccountingPeriodDto) {
    setBusyId(period.id);
    setError(null);
    setMessage(null);
    try {
      await accountingPeriodApi.close(period.id);
      setMessage(`期间 ${period.code} 已关账`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onReopenPeriod(period: AccountingPeriodDto) {
    setBusyId(period.id);
    setError(null);
    setMessage(null);
    try {
      await accountingPeriodApi.reopen(period.id);
      setMessage(`期间 ${period.code} 已重开`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onMonthEndClose() {
    setBusyId('month-end-close');
    setError(null);
    setMessage(null);
    try {
      const journal = await glJournalApi.monthEndClose({
        year: monthEndYear,
        month: monthEndMonth,
      });
      setMessage(
        `月结 ${monthEndYear}-${String(monthEndMonth).padStart(2, '0')} 完成：凭证 ${journal.number}（${journal.entryDate}）；期间未自动关账`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onYearEndClose() {
    setBusyId('year-end-close');
    setError(null);
    setMessage(null);
    try {
      const journal = await glJournalApi.yearEndClose({ year: yearEndYear });
      setMessage(
        `年结 ${yearEndYear} 完成：凭证 ${journal.number}（${journal.entryDate}）`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadCashFlow() {
    setBusyId('cash-flow');
    setError(null);
    setMessage(null);
    try {
      const report = await glJournalApi.cashFlow({
        from: cashFlowFrom,
        to: cashFlowTo,
      });
      setCashFlow(report);
      setMessage(
        `现金流量表 ${report.from} → ${report.to}（净变动 ${report.netChange}）`,
      );
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateBankAccount(event: SubmitEvent) {
    event.preventDefault();
    if (!bankCode.trim() || !bankName.trim() || !bankGlAccountId) {
      setError('请填写银行账户编码、名称并选择 GL 科目');
      return;
    }
    setBusyId('create-bank');
    setError(null);
    setMessage(null);
    try {
      const created = await bankAccountApi.create({
        code: bankCode.trim(),
        name: bankName.trim(),
        glAccountId: bankGlAccountId,
      });
      setMessage(`银行账户 ${created.code} 已创建`);
      setStmtBankAccountId(created.id);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateStatement(event: SubmitEvent) {
    event.preventDefault();
    const amount = Number(stmtLineAmount);
    if (!stmtBankAccountId || !Number.isFinite(amount) || amount === 0) {
      setError('请选择银行账户并填写非零流水金额（流入为正）');
      return;
    }
    setBusyId('create-stmt');
    setError(null);
    setMessage(null);
    try {
      const created = await bankStatementApi.create({
        bankAccountId: stmtBankAccountId,
        statementDate: stmtDate,
        openingBalance: Number(stmtOpening || 0),
        closingBalance: Number(stmtClosing || 0),
        lines: [
          {
            txnDate: stmtDate,
            amount,
            memo: stmtLineMemo.trim() || undefined,
          },
        ],
      });
      setSelectedStatementId(created.id);
      setMessage('对账单已创建（DRAFT）');
      setStmtLineAmount('');
      setStmtLineMemo('');
      const nextCandidates = await bankAccountApi.candidates(stmtBankAccountId);
      setCandidates(nextCandidates);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onSelectStatement(statement: BankStatementDto) {
    setSelectedStatementId(statement.id);
    setStmtBankAccountId(statement.bankAccountId);
    setError(null);
    try {
      const nextCandidates = await bankAccountApi.candidates(
        statement.bankAccountId,
      );
      setCandidates(nextCandidates);
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function importStatementCsvText(
    statement: BankStatementDto,
    csv: string,
  ) {
    if (statement.status !== 'DRAFT') {
      setError('仅 DRAFT 对账单可导入');
      return;
    }
    setBusyId(`import-${statement.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await bankStatementApi.import(statement.id, { csv });
      setMessage(`已导入 ${updated.lines.length} 行（含原有行）`);
      setImportCsvText('txnDate,amount,memo\n');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onImportStatementCsv(statement: BankStatementDto) {
    await importStatementCsvText(statement, importCsvText);
  }

  async function onImportStatementCsvFile(
    statement: BankStatementDto,
    file: File | null,
  ) {
    if (!file) return;
    try {
      const csv = await file.text();
      await importStatementCsvText(statement, csv);
    } catch (err) {
      setError(errMessage(err));
    }
  }

  async function onMatchLine(statement: BankStatementDto, lineId: string) {
    const journalLineId = matchCandidateByLine[lineId];
    if (!journalLineId) {
      setError('请先选择要勾对的分录');
      return;
    }
    const amountRaw = (matchAmountByLine[lineId] ?? '').trim();
    let amount: number | undefined;
    if (amountRaw) {
      amount = Number(amountRaw);
      if (!Number.isFinite(amount) || amount === 0) {
        setError(
          '勾对金额须为非零数字（与流水同号；可小于流水或凭证剩余以部分勾对）',
        );
        return;
      }
    }
    setBusyId(`match-${lineId}`);
    setError(null);
    setMessage(null);
    try {
      await bankStatementApi.match(statement.id, {
        lineId,
        journalLineId,
        ...(amount === undefined ? {} : { amount }),
      });
      setMessage(
        amount === undefined
          ? '已勾对（省略金额时按流水与凭证剩余取较小值）'
          : '已勾对（小于流水则拆余量；凭证可跨多笔流水部分勾对）',
      );
      setMatchAmountByLine((prev) => {
        const next = { ...prev };
        delete next[lineId];
        return next;
      });
      const nextCandidates = await bankAccountApi.candidates(
        statement.bankAccountId,
      );
      setCandidates(nextCandidates);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onUnmatchLine(statement: BankStatementDto, lineId: string) {
    if (statement.status !== 'DRAFT') {
      setError('仅 DRAFT 对账单可取消勾对');
      return;
    }
    setBusyId(`unmatch-${lineId}`);
    setError(null);
    setMessage(null);
    try {
      await bankStatementApi.unmatch(statement.id, lineId);
      setMessage('已取消勾对');
      const nextCandidates = await bankAccountApi.candidates(
        statement.bankAccountId,
      );
      setCandidates(nextCandidates);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCompleteStatement(statement: BankStatementDto) {
    setBusyId(`complete-${statement.id}`);
    setError(null);
    setMessage(null);
    try {
      const done = await bankStatementApi.complete(statement.id);
      setMessage(`对账单已完成（${done.status}）`);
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
            应收/应付账龄与开放单据收付款；会计期间关账、年终结转、现金流量表雏形、银行对账、手录凭证（含冲销）与科目余额。新建发票仍在销售/采购面板。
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
        <h2>会计期间</h2>
        <p className="status-msg mt-0">
          按月软关账：关闭后该月 entryDate 不可再过账；可重开。关账不出损益凭证，建议先月结损益再关账。
        </p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onEnsurePeriods();
          }}
        >
          <label>
            年份
            <Input
              className="field"
              type="number"
              value={periodYear}
              onChange={(e) => setPeriodYear(Number(e.target.value))}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'ensure-periods'}>
              确保全年期间
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : periods.length === 0 ? (
          <p className="status-msg">暂无期间，先点「确保全年期间」。</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>起止</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {periods.map((period) => (
                <TableRow key={period.id}>
                  <TableCell className="mono">{period.code}</TableCell>
                  <TableCell>
                    {period.startDate} → {period.endDate}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={period.status} />
                  </TableCell>
                  <TableCell>
                    {period.status === 'OPEN' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === period.id}
                        onClick={() => void onClosePeriod(period)}
                      >
                        关账
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === period.id}
                        onClick={() => void onReopenPeriod(period)}
                      >
                        重开
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>月结损益</h2>
        <p className="status-msg mt-0">
          将月末日及以前 REVENUE/EXPENSE 余额结转到 3103；幂等；该月期间须
          OPEN。不自动软关账。
        </p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onMonthEndClose();
          }}
        >
          <label>
            年份
            <Input
              className="field"
              type="number"
              value={monthEndYear}
              onChange={(e) => setMonthEndYear(Number(e.target.value))}
            />
          </label>
          <label>
            月份
            <Input
              className="field"
              type="number"
              min={1}
              max={12}
              value={monthEndMonth}
              onChange={(e) => setMonthEndMonth(Number(e.target.value))}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'month-end-close'}>
              执行月结
            </Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>年终结转</h2>
        <p className="status-msg mt-0">
          将年末日及以前 REVENUE/EXPENSE 余额结转到 3103 未分配利润；幂等；12
          月期间须 OPEN。若各月已月结，年结可能无余额可结。
        </p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onYearEndClose();
          }}
        >
          <label>
            年份
            <Input
              className="field"
              type="number"
              value={yearEndYear}
              onChange={(e) => setYearEndYear(Number(e.target.value))}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'year-end-close'}>
              执行年结
            </Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>现金流量表</h2>
        <p className="status-msg mt-0">
          直接法雏形：期间内 1001 已过账流水，按对方科目粗分经营/投资/筹资。
        </p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadCashFlow();
          }}
        >
          <label>
            从
            <Input
              className="field"
              type="date"
              value={cashFlowFrom}
              onChange={(e) => setCashFlowFrom(e.target.value)}
            />
          </label>
          <label>
            至
            <Input
              className="field"
              type="date"
              value={cashFlowTo}
              onChange={(e) => setCashFlowTo(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'cash-flow'}>
              查询
            </Button>
          </div>
        </form>
        {cashFlow ? (
          <div className="grid gap-3">
            <p className="status-msg m-0">
              期初现金 {cashFlow.openingCash} · 期末现金 {cashFlow.closingCash} ·
              净变动 {cashFlow.netChange}
            </p>
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>分类</TableHead>
                  <TableHead className="num">流入</TableHead>
                  <TableHead className="num">流出</TableHead>
                  <TableHead className="num">净额</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cashFlow.sections.map((row) => (
                  <TableRow key={row.section}>
                    <TableCell>
                      {row.section === 'operating'
                        ? '经营'
                        : row.section === 'investing'
                          ? '投资'
                          : '筹资'}
                    </TableCell>
                    <TableCell className="num">{row.inflow}</TableCell>
                    <TableCell className="num">{row.outflow}</TableCell>
                    <TableCell className="num">{row.net}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="status-msg">选择区间后查询。</p>
        )}
      </div>

      <div className="panel">
        <h2>银行对账</h2>
        <p className="status-msg mt-0">
          银行账户挂 GL 资产科目；对账单行（流入为正）可文件或粘贴 CSV 导入；勾对支持银行流水与凭证分录双向部分金额（多笔流水可对同一分录），已勾对行可取消勾对；全部勾对后完成对账。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateBankAccount}>
          <label>
            账户编码
            <Input
              className="field"
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              required
            />
          </label>
          <label>
            名称
            <Input
              className="field"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              required
            />
          </label>
          <label>
            GL 科目
            <NativeSelect
              className="w-full"
              value={bankGlAccountId}
              onChange={(e) => setBankGlAccountId(e.target.value)}
            >
              <NativeSelectOption value="">选择科目</NativeSelectOption>
              {accounts
                .filter((row) => row.type === GlAccountType.ASSET && row.isPostable)
                .map((acct) => (
                  <NativeSelectOption key={acct.id} value={acct.id}>
                    {acct.code} · {acct.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-bank'}>
              新建银行账户
            </Button>
          </div>
        </form>
        {bankAccounts.length > 0 ? (
          <p className="status-msg">
            已有账户：
            {bankAccounts.map((row) => `${row.code}(${row.name})`).join('、')}
          </p>
        ) : null}
        <form className="form-grid mb-4" onSubmit={onCreateStatement}>
          <label>
            银行账户
            <NativeSelect
              className="w-full"
              value={stmtBankAccountId}
              onChange={(e) => setStmtBankAccountId(e.target.value)}
            >
              <NativeSelectOption value="">选择账户</NativeSelectOption>
              {bankAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            对账日
            <Input
              className="field"
              type="date"
              value={stmtDate}
              onChange={(e) => setStmtDate(e.target.value)}
              required
            />
          </label>
          <label>
            期初
            <Input
              className="field num"
              type="number"
              step="any"
              value={stmtOpening}
              onChange={(e) => setStmtOpening(e.target.value)}
            />
          </label>
          <label>
            期末
            <Input
              className="field num"
              type="number"
              step="any"
              value={stmtClosing}
              onChange={(e) => setStmtClosing(e.target.value)}
            />
          </label>
          <label>
            流水金额
            <Input
              className="field num"
              type="number"
              step="any"
              value={stmtLineAmount}
              onChange={(e) => setStmtLineAmount(e.target.value)}
              placeholder="流入为正"
              required
            />
          </label>
          <label>
            流水摘要
            <Input
              className="field"
              value={stmtLineMemo}
              onChange={(e) => setStmtLineMemo(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-stmt'}>
              新建对账单+一行
            </Button>
          </div>
        </form>
        {statements.length === 0 ? (
          <p className="status-msg">暂无对账单</p>
        ) : (
          <Table className="table mb-4">
            <TableHeader>
              <TableRow>
                <TableHead>日期</TableHead>
                <TableHead>账户</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="num">期初</TableHead>
                <TableHead className="num">期末</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {statements.map((statement) => {
                const bank = bankAccounts.find(
                  (row) => row.id === statement.bankAccountId,
                );
                return (
                  <TableRow key={statement.id}>
                    <TableCell className="mono">{statement.statementDate}</TableCell>
                    <TableCell>{bank?.code ?? statement.bankAccountId.slice(0, 8)}</TableCell>
                    <TableCell>
                      <StatusBadge status={statement.status} />
                    </TableCell>
                    <TableCell className="num">{statement.openingBalance}</TableCell>
                    <TableCell className="num">{statement.closingBalance}</TableCell>
                    <TableCell className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void onSelectStatement(statement)}
                      >
                        勾对
                      </Button>
                      {statement.status === 'DRAFT' ? (
                        <Button
                          type="button"
                          disabled={busyId === `complete-${statement.id}`}
                          onClick={() => void onCompleteStatement(statement)}
                        >
                          完成对账
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {selectedStatementId
          ? (() => {
              const statement = statements.find(
                (row) => row.id === selectedStatementId,
              );
              if (!statement) return null;
              return (
                <div className="grid gap-3">
                  <h3 className="m-0 text-sm font-medium">
                    勾对中：{statement.statementDate}（{statement.lines.length} 行）
                  </h3>
                  {statement.status === 'DRAFT' ? (
                    <div className="grid gap-2 border-t pt-3">
                      <label className="grid gap-1">
                        <span className="text-muted-foreground text-xs">
                          选择 CSV 文件（表头 txnDate,amount,memo；追加到本单）
                        </span>
                        <Input
                          className="field"
                          type="file"
                          accept=".csv,text/csv"
                          disabled={busyId === `import-${statement.id}`}
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            void onImportStatementCsvFile(statement, file);
                          }}
                        />
                      </label>
                      <label className="grid gap-1">
                        <span className="text-muted-foreground text-xs">
                          或粘贴 CSV 文本
                        </span>
                        <Textarea
                          className="field min-h-24 font-mono text-xs"
                          value={importCsvText}
                          onChange={(e) => setImportCsvText(e.target.value)}
                        />
                      </label>
                      <div className="form-actions">
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === `import-${statement.id}`}
                          onClick={() => void onImportStatementCsv(statement)}
                        >
                          导入粘贴内容
                        </Button>
                      </div>
                    </div>
                  ) : null}
                  {statement.lines.map((line) => (
                    <div
                      key={line.id}
                      className="form-grid items-end border-t pt-3"
                    >
                      <div>
                        <div className="text-muted-foreground text-xs">流水</div>
                        <div>
                          {line.txnDate} · {line.amount}
                          {line.memo ? ` · ${line.memo}` : ''}
                        </div>
                        <div className="text-muted-foreground text-xs">
                          {line.matchedJournalLineId
                            ? `已勾对 ${line.matchedJournalLineId.slice(0, 8)}`
                            : '未勾对'}
                        </div>
                      </div>
                      {statement.status === 'DRAFT' && !line.matchedJournalLineId ? (
                        <>
                          <label>
                            候选分录
                            <NativeSelect
                              className="w-full"
                              value={matchCandidateByLine[line.id] ?? ''}
                              onChange={(e) =>
                                setMatchCandidateByLine((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                            >
                              <NativeSelectOption value="">选择分录</NativeSelectOption>
                              {candidates.map((cand) => (
                                <NativeSelectOption
                                  key={cand.journalLineId}
                                  value={cand.journalLineId}
                                >
                                  {cand.journalNumber} · 剩余 {cand.openAmount}
                                  {cand.matchedAmount > 0
                                    ? `（已勾 ${cand.matchedAmount}）`
                                    : ''}{' '}
                                  · {cand.entryDate}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                          </label>
                          <label>
                            勾对金额
                            <Input
                              className="field num"
                              type="number"
                              step="any"
                              value={matchAmountByLine[line.id] ?? ''}
                              onChange={(e) =>
                                setMatchAmountByLine((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                              placeholder={`默认整行 ${line.amount}`}
                            />
                          </label>
                          <Button
                            type="button"
                            disabled={busyId === `match-${line.id}`}
                            onClick={() => void onMatchLine(statement, line.id)}
                          >
                            勾对
                          </Button>
                        </>
                      ) : null}
                      {statement.status === 'DRAFT' && line.matchedJournalLineId ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === `unmatch-${line.id}`}
                          onClick={() => void onUnmatchLine(statement, line.id)}
                        >
                          取消勾对
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              );
            })()
          : null}
      </div>

      <div className="panel">
        <h2>凭证</h2>
        <p className="status-msg mt-0">
          手录须借贷平衡并填写记账日；发票签发/收付款会自动生成已过账凭证；已过账可冲销。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateJournal}>
          <label>
            记账日
            <Input
              className="field"
              type="date"
              value={journalEntryDate}
              onChange={(e) => setJournalEntryDate(e.target.value)}
              required
            />
          </label>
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
            <Button
              type="submit"
              disabled={
                busyId === 'create-journal' ||
                Boolean(editingJournalId && busyId === `save-${editingJournalId}`)
              }
            >
              {editingJournalId ? '保存草稿' : '新建草稿凭证'}
            </Button>
            {editingJournalId ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setEditingJournalId(null);
                  setJournalEntryDate(todayIsoDate());
                  setJournalMemo('');
                }}
              >
                取消编辑
              </Button>
            ) : null}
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
                <TableHead>记账日</TableHead>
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
                    <TableCell className="mono">{journal.entryDate}</TableCell>
                    <TableCell>
                      <StatusBadge status={journal.status} />
                    </TableCell>
                    <TableCell className="mono">
                      {journal.reversesJournalId
                        ? `冲销:${journal.reversesJournalId.slice(0, 8)}`
                        : journal.sourceType
                          ? `${journal.sourceType}:${(journal.sourceId ?? '').slice(0, 8)}`
                          : '手录'}
                    </TableCell>
                    <TableCell>{journal.memo || '—'}</TableCell>
                    <TableCell className="num">{debit}</TableCell>
                    <TableCell className="num">{credit}</TableCell>
                    <TableCell className="flex flex-wrap gap-2">
                      {journal.status === 'DRAFT' ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => loadJournalDraft(journal)}
                          >
                            编辑
                          </Button>
                          <Button
                            type="button"
                            disabled={busyId === journal.id}
                            onClick={() => void onPostJournal(journal)}
                          >
                            过账
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `del-${journal.id}`}
                            onClick={() => void onDeleteJournal(journal)}
                          >
                            删除
                          </Button>
                        </>
                      ) : journal.status === 'POSTED' && !journal.reversesJournalId ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === `rev-${journal.id}`}
                          onClick={() => void onReverseJournal(journal)}
                        >
                          冲销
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
        <p className="status-msg mt-0">
          按已过账凭证、记账日截止汇总；余额 = 借方合计 − 贷方合计。
        </p>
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
