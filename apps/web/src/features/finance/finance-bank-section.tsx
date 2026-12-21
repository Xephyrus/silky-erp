'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SubmitEvent,
} from 'react';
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
import { PageHeaderHeading } from '../../components/console-icons';
import { CardsSkeleton, TableSkeleton, PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  AccountingPeriodDto,
  BankAccountDto,
  BankReconCandidateDto,
  BankStatementDto,
  BankStatementImportFormat,
  CashFlowAccountMappingDto,
  CashFlowSection,
  CashFlowStatementDto,
  CashFlowWcRole,
  CustomerDto,
  FinanceAgingBucket,
  FinanceAgingLineDto,
  FinanceAgingSummaryDto,
  FxExposureDto,
  GlAccountBalanceDto,
  GlAccountDto,
  GlJournalDto,
  PageMeta,
  TaxRateDto,
  VendorDto,
} from '@silky/contracts';
import {
  ApiError,
  accountingPeriodApi,
  bankAccountApi,
  bankStatementApi,
  cashFlowMappingApi,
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
import { Pager } from '../../components/pager';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Finance money at 4dp — collapse IEEE float display noise. */
function formatMoney(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return String(Math.round((n + Number.EPSILON) * 10000) / 10000);
}

const BUCKET_KEYS: Record<FinanceAgingBucket, 'finance.aging.bucket.0_30' | 'finance.aging.bucket.31_60' | 'finance.aging.bucket.61_90' | 'finance.aging.bucket.90_plus'> = {
  '0_30': 'finance.aging.bucket.0_30',
  '31_60': 'finance.aging.bucket.31_60',
  '61_90': 'finance.aging.bucket.61_90',
  '90_plus': 'finance.aging.bucket.90_plus',
};


const DOC_TYPE_KEYS: Record<
  FinanceAgingLineDto['docType'],
  'sales.invoice.title' | 'sales.creditNote.title' | 'purchase.invoice.title' | 'purchase.debitNote.title'
> = {
  sales_invoice: 'sales.invoice.title',
  sales_credit_note: 'sales.creditNote.title',
  purchase_invoice: 'purchase.invoice.title',
  purchase_debit_note: 'purchase.debitNote.title',
};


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


const ACCOUNT_TYPES = Object.values(GlAccountType);


function lineKey(line: FinanceAgingLineDto): string {
  return `${line.docType}:${line.id}`;
}

type JournalDraftLine = {
  accountId: string;
  debit: string;
  credit: string;
  foreignDebit: string;
  foreignCredit: string;
  exchangeRate: string;
};

function emptyJournalDraftLine(accountId = ''): JournalDraftLine {
  return {
    accountId,
    debit: '',
    credit: '',
    foreignDebit: '',
    foreignCredit: '',
    exchangeRate: '',
  };
}

export function FinanceBankSection() {

  const t = useT();
  const [ar, setAr] = useState<FinanceAgingSummaryDto | null>(null);
  const [ap, setAp] = useState<FinanceAgingSummaryDto | null>(null);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [vendors, setVendors] = useState<VendorDto[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRateDto[]>([]);
  const [taxRatePage, setTaxRatePage] = useState(1);
  const [taxRateMeta, setTaxRateMeta] = useState<PageMeta | null>(null);
  const [accounts, setAccounts] = useState<GlAccountDto[]>([]);
  const [accountPage, setAccountPage] = useState(1);
  const [accountMeta, setAccountMeta] = useState<PageMeta | null>(null);
  const [liveAccounts, setLiveAccounts] = useState<GlAccountDto[]>([]);
  const [journals, setJournals] = useState<GlJournalDto[]>([]);
  const [journalPage, setJournalPage] = useState(1);
  const [journalMeta, setJournalMeta] = useState<PageMeta | null>(null);
  const [balances, setBalances] = useState<GlAccountBalanceDto[]>([]);
  const [balancePage, setBalancePage] = useState(1);
  const [balanceMeta, setBalanceMeta] = useState<PageMeta | null>(null);
  const [periods, setPeriods] = useState<AccountingPeriodDto[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountDto[]>([]);
  const [statements, setStatements] = useState<BankStatementDto[]>([]);
  const [statementPage, setStatementPage] = useState(1);
  const [statementMeta, setStatementMeta] = useState<PageMeta | null>(null);
  const [candidates, setCandidates] = useState<BankReconCandidateDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [payAmounts, setPayAmounts] = useState<Record<string, string>>({});
  const [payBanks, setPayBanks] = useState<Record<string, string>>({});

  const [taxCode, setTaxCode] = useState('VAT13');
  const [taxName, setTaxName] = useState(() => t('finance.tax.defaultName'));
  const [taxRateValue, setTaxRateValue] = useState('0.13');
  const [taxIsDefault, setTaxIsDefault] = useState(true);

  const [acctCode, setAcctCode] = useState('');
  const [acctName, setAcctName] = useState('');
  const [acctType, setAcctType] = useState<GlAccountType>(GlAccountType.ASSET);
  const [acctCurrency, setAcctCurrency] = useState('');

  const currentYear = new Date().getFullYear();
  const [periodYear, setPeriodYear] = useState(currentYear);
  const [periodYearDraft, setPeriodYearDraft] = useState(String(currentYear));
  const [monthEndYear, setMonthEndYear] = useState(new Date().getUTCFullYear());
  const [monthEndMonth, setMonthEndMonth] = useState(
    new Date().getUTCMonth() + 1,
  );
  const [yearEndYear, setYearEndYear] = useState(new Date().getUTCFullYear());
  const [fxRevalYear, setFxRevalYear] = useState(new Date().getUTCFullYear());
  const [fxRevalMonth, setFxRevalMonth] = useState(new Date().getUTCMonth() + 1);
  const [fxRateCurrency, setFxRateCurrency] = useState('USD');
  const [fxRateValue, setFxRateValue] = useState('7');
  const [fxRates, setFxRates] = useState<Array<{ currency: string; rate: number }>>(
    [],
  );
  const [fxExposure, setFxExposure] = useState<FxExposureDto | null>(null);
  const [cashFlowFrom, setCashFlowFrom] = useState(
    () => `${new Date().getFullYear()}-01-01`,
  );
  const [cashFlowTo, setCashFlowTo] = useState(todayIsoDate());
  const [cashFlowMethod, setCashFlowMethod] = useState<'direct' | 'indirect'>(
    'direct',
  );
  const [cashFlow, setCashFlow] = useState<CashFlowStatementDto | null>(null);
  const [cashFlowMappings, setCashFlowMappings] = useState<
    CashFlowAccountMappingDto[]
  >([]);
  const [liveCashFlowMappings, setLiveCashFlowMappings] = useState<
    CashFlowAccountMappingDto[]
  >([]);
  const [cashFlowMappingPage, setCashFlowMappingPage] = useState(1);
  const [cashFlowMappingMeta, setCashFlowMappingMeta] =
    useState<PageMeta | null>(null);
  const [cfmAccountId, setCfmAccountId] = useState('');
  const [cfmSection, setCfmSection] = useState<CashFlowSection>('operating');
  const [cfmWcRole, setCfmWcRole] = useState<CashFlowWcRole>('none');
  const [bankCode, setBankCode] = useState('MAIN-BANK');
  const [bankName, setBankName] = useState(() => t('finance.bank.defaultName'));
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
  const [selectedStatement, setSelectedStatement] =
    useState<BankStatementDto | null>(null);
  const selectedStatementIdRef = useRef(selectedStatementId);
  selectedStatementIdRef.current = selectedStatementId;
  const [matchCandidateByLine, setMatchCandidateByLine] = useState<
    Record<string, string>
  >({});
  const [matchAmountByLine, setMatchAmountByLine] = useState<
    Record<string, string>
  >({});
  const [importCsvText, setImportCsvText] = useState(
    'txnDate,amount,memo\n',
  );
  const [importCsvFormat, setImportCsvFormat] =
    useState<BankStatementImportFormat>('auto');

  const [journalEntryDate, setJournalEntryDate] = useState(todayIsoDate());
  const [journalMemo, setJournalMemo] = useState('');
  const [editingJournalId, setEditingJournalId] = useState<string | null>(null);
  const [journalLines, setJournalLines] = useState<JournalDraftLine[]>([
    {
      accountId: '',
      debit: '',
      credit: '',
      foreignDebit: '',
      foreignCredit: '',
      exchangeRate: '',
    },
    {
      accountId: '',
      debit: '',
      credit: '',
      foreignDebit: '',
      foreignCredit: '',
      exchangeRate: '',
    },
  ]);

  const customerMap = useMemo(
    () => new Map(customers.map((row) => [row.id, row])),
    [customers],
  );
  const vendorMap = useMemo(() => new Map(vendors.map((row) => [row.id, row])), [vendors]);
  const accountMap = useMemo(
    () => new Map(liveAccounts.map((row) => [row.id, row])),
    [liveAccounts],
  );
  const postableAccounts = useMemo(
    () => liveAccounts.filter((row) => row.isPostable),
    [liveAccounts],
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
        pagedTaxRates,
        pagedAccounts,
        liveAccountPage,
        nextJournals,
        pagedBalances,
        nextPeriods,
        nextBankAccounts,
        pagedStatements,
        pagedCashFlowMappings,
        liveCashFlowMappingPage,
      ] = await Promise.all([
        financeAgingApi.ar({ page: 1, pageSize: 20 }),
        financeAgingApi.ap({ page: 1, pageSize: 20 }),
        salesApi.listCustomers({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        purchaseApi.listVendors({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        taxRateApi.list({ page: 1, pageSize: 20 }),
        glAccountApi.list({ page: 1, pageSize: 20 }),
        glAccountApi.list({ page: 1, pageSize: 100 }),
        glJournalApi.list({ page: 1, pageSize: 30 }),
        glAccountApi.balances({ page: 1, pageSize: 20 }),
        accountingPeriodApi.list({ year: periodYear }),
        bankAccountApi.list({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        bankStatementApi.list({ page: 1, pageSize: 20 }),
        cashFlowMappingApi.list({ page: 1, pageSize: 20 }),
        cashFlowMappingApi.list({ page: 1, pageSize: 100 }),
      ]);
      setAr(nextAr);
      setAp(nextAp);
      setCustomers(nextCustomers);
      setVendors(nextVendors);
      setTaxRates(pagedTaxRates.items);
      setTaxRatePage(1);
      setTaxRateMeta(pagedTaxRates.meta);
      setAccounts(pagedAccounts.items);
      setAccountPage(1);
      setAccountMeta(pagedAccounts.meta);
      setLiveAccounts(liveAccountPage.items);
      setJournals(nextJournals.items);
      setJournalPage(1);
      setJournalMeta(nextJournals.meta);
      setBalances(pagedBalances.items);
      setBalancePage(1);
      setBalanceMeta(pagedBalances.meta);
      setPeriods(nextPeriods);
      setBankAccounts(nextBankAccounts);
      setStatements(pagedStatements.items);
      setStatementPage(1);
      setStatementMeta(pagedStatements.meta);
      setCashFlowMappings(pagedCashFlowMappings.items);
      setCashFlowMappingPage(1);
      setCashFlowMappingMeta(pagedCashFlowMappings.meta);
      setLiveCashFlowMappings(liveCashFlowMappingPage.items);
      if (!bankGlAccountId) {
        const cash = liveAccountPage.items.find((row) => row.code === '1001');
        if (cash) setBankGlAccountId(cash.id);
      }
      if (!stmtBankAccountId && nextBankAccounts[0]) {
        setStmtBankAccountId(nextBankAccounts[0].id);
      }
      const selectedId = selectedStatementIdRef.current;
      if (selectedId) {
        const onPage = pagedStatements.items.find((row) => row.id === selectedId);
        if (onPage) {
          setSelectedStatement(onPage);
        } else {
          try {
            setSelectedStatement(await bankStatementApi.get(selectedId));
          } catch {
            setSelectedStatementId(null);
            setSelectedStatement(null);
            setCandidates([]);
          }
        }
      }
      setPayAmounts((prev) => {
        const next: Record<string, string> = {};
        for (const line of [...nextAr.lines, ...nextAp.lines]) {
          const key = lineKey(line);
          next[key] = prev[key] ?? formatMoney(Math.abs(line.openAmount));
        }
        return next;
      });
      setJournalLines((prev) => {
        if (prev.some((line) => line.accountId)) return prev;
        const first =
          liveAccountPage.items.find((row) => row.isPostable)?.id ?? '';
        const second =
          liveAccountPage.items.find(
            (row) => row.isPostable && row.id !== first,
          )?.id ?? first;
        return [
          emptyJournalDraftLine(first),
          emptyJournalDraftLine(second),
        ];
      });
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [periodYear, t]);

  async function loadStatements(page: number) {
    setPageBusy('statements');
    setError(null);
    try {
      const paged = await bankStatementApi.list({ page, pageSize: 20 });
      setStatements(paged.items);
      setStatementPage(page);
      setStatementMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadJournals(page: number) {
    setPageBusy('journals');
    setError(null);
    try {
      const paged = await glJournalApi.list({ page, pageSize: 30 });
      setJournals(paged.items);
      setJournalPage(page);
      setJournalMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadTaxRatesPage(page: number) {
    setPageBusy('tax-rates');
    setError(null);
    try {
      const paged = await taxRateApi.list({ page, pageSize: 20 });
      setTaxRates(paged.items);
      setTaxRatePage(page);
      setTaxRateMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadAccountsPage(page: number) {
    setPageBusy('accounts');
    setError(null);
    try {
      const paged = await glAccountApi.list({ page, pageSize: 20 });
      setAccounts(paged.items);
      setAccountPage(page);
      setAccountMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadCashFlowMappingsPage(page: number) {
    setPageBusy('cash-flow-mappings');
    setError(null);
    try {
      const paged = await cashFlowMappingApi.list({ page, pageSize: 20 });
      setCashFlowMappings(paged.items);
      setCashFlowMappingPage(page);
      setCashFlowMappingMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadBalancesPage(page: number) {
    setPageBusy('balances');
    setError(null);
    try {
      const paged = await glAccountApi.balances({ page, pageSize: 20 });
      setBalances(paged.items);
      setBalancePage(page);
      setBalanceMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  function seedPayAmounts(lines: FinanceAgingLineDto[]) {
    setPayAmounts((prev) => {
      const next = { ...prev };
      for (const line of lines) {
        const key = lineKey(line);
        if (next[key] == null) {
          next[key] = formatMoney(Math.abs(line.openAmount));
        }
      }
      return next;
    });
  }

  async function loadArAging(page: number) {
    setPageBusy('ar-aging');
    setError(null);
    try {
      const next = await financeAgingApi.ar({ page, pageSize: 20 });
      setAr(next);
      seedPayAmounts(next.lines);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadApAging(page: number) {
    setPageBusy('ap-aging');
    setError(null);
    try {
      const next = await financeAgingApi.ap({ page, pageSize: 20 });
      setAp(next);
      seedPayAmounts(next.lines);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onPay(line: FinanceAgingLineDto) {
    const key = lineKey(line);
    const amount = Number(payAmounts[key] ?? '');
    if (!Number.isFinite(amount) || amount <= 0) {
      setError(t('finance.openDocs.amountInvalid'));
      return;
    }
    const bankAccountId = payBanks[key]?.trim() || undefined;
    setBusyId(key);
    setError(null);
    setMessage(null);
    try {
      if (line.docType === 'sales_invoice') {
        const updated = await salesInvoiceApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(t('finance.openDocs.received', { number: updated.number, amount: amount }));
      } else if (line.docType === 'sales_credit_note') {
        const updated = await salesCreditNoteApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(t('finance.openDocs.refunded', { number: updated.number, amount: amount }));
      } else if (line.docType === 'purchase_invoice') {
        const updated = await purchaseInvoiceApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(t('finance.openDocs.paid', { number: updated.number, amount: amount }));
      } else {
        const updated = await purchaseDebitNoteApi.recordPayment(line.id, {
          amount,
          bankAccountId,
        });
        setMessage(t('finance.openDocs.offset', { number: updated.number, amount: amount }));
      }
      setPayBanks((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setError(t('finance.tax.invalid'));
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
      setMessage(t('finance.tax.created', { code: created.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('finance.tax.defaultSet', { code: rate.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateAccount(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!acctCode.trim() || !acctName.trim()) {
      setError(t('finance.coa.codeNameRequired'));
      return;
    }
    setBusyId('create-acct');
    try {
      const created = await glAccountApi.create({
        code: acctCode.trim(),
        name: acctName.trim(),
        type: acctType,
        isPostable: true,
        currency: acctCurrency.trim() || null,
      });
      setMessage(t('finance.coa.created', { code: created.code }));
      setAcctCode('');
      setAcctName('');
      setAcctCurrency('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateJournal(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const lines = journalLines
      .map((line) => {
        const account = liveAccounts.find((a) => a.id === line.accountId);
        const foreign =
          Boolean(account?.currency) &&
          (Number(line.foreignDebit || 0) > 0 ||
            Number(line.foreignCredit || 0) > 0);
        const rate = Number(line.exchangeRate || 0);
        const foreignDebit = Number(line.foreignDebit || 0);
        const foreignCredit = Number(line.foreignCredit || 0);
        const debit = foreign
          ? foreignDebit > 0
            ? foreignDebit * rate
            : 0
          : Number(line.debit || 0);
        const credit = foreign
          ? foreignCredit > 0
            ? foreignCredit * rate
            : 0
          : Number(line.credit || 0);
        return {
          accountId: line.accountId,
          debit,
          credit,
          foreign,
          foreignDebit,
          foreignCredit,
          exchangeRate: rate,
        };
      })
      .filter(
        (line) =>
          line.accountId &&
          (line.debit > 0 ||
            line.credit > 0 ||
            line.foreignDebit > 0 ||
            line.foreignCredit > 0),
      );
    if (lines.length < 2) {
      setError(t('finance.journals.needTwoLines'));
      return;
    }
    const debitSum = lines.reduce((sum, line) => sum + line.debit, 0);
    const creditSum = lines.reduce((sum, line) => sum + line.credit, 0);
    if (Math.abs(debitSum - creditSum) > 0.0001) {
      setError(t('finance.journals.unbalanced', { debit: debitSum, credit: creditSum }));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(journalEntryDate)) {
      setError(t('finance.journals.dateInvalid'));
      return;
    }
    setBusyId(editingJournalId ? `save-${editingJournalId}` : 'create-journal');
    try {
      const payload = {
        entryDate: journalEntryDate,
        memo: journalMemo.trim() || undefined,
        lines: lines.map((line) =>
          line.foreign
            ? {
                accountId: line.accountId,
                foreignDebit:
                  line.foreignDebit > 0 ? line.foreignDebit : undefined,
                foreignCredit:
                  line.foreignCredit > 0 ? line.foreignCredit : undefined,
                exchangeRate: line.exchangeRate,
              }
            : {
                accountId: line.accountId,
                debit: line.debit > 0 ? line.debit : undefined,
                credit: line.credit > 0 ? line.credit : undefined,
              },
        ),
      };
      if (editingJournalId) {
        const updated = await glJournalApi.update(editingJournalId, payload);
        setMessage(t('finance.journals.updated', { number: updated.number }));
        setEditingJournalId(null);
      } else {
        const created = await glJournalApi.create(payload);
        setMessage(t('finance.journals.createdDraft', { number: created.number }));
      }
      setJournalMemo('');
      setJournalEntryDate(todayIsoDate());
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
        foreignDebit:
          line.foreignDebit != null && Number(line.foreignDebit) > 0
            ? String(line.foreignDebit)
            : '',
        foreignCredit:
          line.foreignCredit != null && Number(line.foreignCredit) > 0
            ? String(line.foreignCredit)
            : '',
        exchangeRate:
          line.exchangeRate != null && Number(line.exchangeRate) > 0
            ? String(line.exchangeRate)
            : '',
      })),
    );
  }

  async function onSubmitJournal(journal: GlJournalDto) {
    setBusyId(journal.id);
    setError(null);
    setMessage(null);
    try {
      const submitted = await glJournalApi.submit(journal.id);
      setMessage(t('finance.journals.submitted', { number: submitted.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteJournal(journal: GlJournalDto) {
    if (!window.confirm(t('finance.journals.confirmDelete', { number: journal.number }))) return;
    setBusyId(`del-${journal.id}`);
    setError(null);
    setMessage(null);
    try {
      await glJournalApi.delete(journal.id);
      if (editingJournalId === journal.id) setEditingJournalId(null);
      setMessage(t('finance.journals.deleted', { number: journal.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReverseJournal(journal: GlJournalDto) {
    if (!window.confirm(t('finance.journals.confirmReverse', { number: journal.number }))) return;
    setBusyId(`rev-${journal.id}`);
    setError(null);
    setMessage(null);
    try {
      const reversing = await glJournalApi.reverse(journal.id);
      setMessage(t('finance.journals.reversed', { number: reversing.number }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('finance.periods.ensured', { year: periodYear }));
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('finance.periods.closed', { code: period.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('finance.periods.reopened', { code: period.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
        t('finance.monthEnd.done', {
          period: `${monthEndYear}-${String(monthEndMonth).padStart(2, '0')}`,
          number: journal.number,
          entryDate: journal.entryDate,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
        t('finance.yearEnd.done', { year: yearEndYear, number: journal.number, entryDate: journal.entryDate }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function monthEndIso(year: number, month: number): string {
    const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function onAddFxRate() {
    const currency = fxRateCurrency.trim().toUpperCase();
    const rate = Number(fxRateValue);
    if (!/^[A-Z]{3}$/.test(currency) || !(rate > 0)) {
      setError(t('finance.fxReval.rateInvalid'));
      return;
    }
    setFxRates((prev) => {
      const next = prev.filter((row) => row.currency !== currency);
      next.push({ currency, rate });
      next.sort((a, b) => a.currency.localeCompare(b.currency));
      return next;
    });
    setError(null);
  }

  async function onLoadFxExposure() {
    setBusyId('fx-exposure');
    setError(null);
    setMessage(null);
    try {
      const asOf = monthEndIso(fxRevalYear, fxRevalMonth);
      const report = await glJournalApi.fxExposure({
        asOf,
        rates: fxRates.length > 0 ? fxRates : undefined,
      });
      setFxExposure(report);
      setMessage(
        t('finance.fxReval.exposureLoaded', {
          asOf: report.asOf,
          base: report.baseCurrency,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onPostFxRevaluation() {
    setBusyId('fx-revaluation');
    setError(null);
    setMessage(null);
    try {
      const journal = await glJournalApi.fxRevaluation({
        year: fxRevalYear,
        month: fxRevalMonth,
        rates: fxRates,
      });
      setMessage(
        t('finance.fxReval.done', {
          period: `${fxRevalYear}-${String(fxRevalMonth).padStart(2, '0')}`,
          number: journal.number,
          entryDate: journal.entryDate,
        }),
      );
      await onLoadFxExposure();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
        method: cashFlowMethod,
      });
      setCashFlow(report);
      setMessage(
        t('finance.cashFlow.loaded', {
          from: report.from,
          to: report.to,
          net: report.netChange,
          method:
            report.method === 'indirect'
              ? t('finance.cashFlow.method.indirect')
              : t('finance.cashFlow.method.direct'),
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateCashFlowMapping(event: SubmitEvent) {
    event.preventDefault();
    if (!cfmAccountId) {
      setError(t('finance.cashFlow.mapping.selectAccount'));
      return;
    }
    setBusyId('cfm-create');
    setError(null);
    setMessage(null);
    try {
      const created = await cashFlowMappingApi.create({
        accountId: cfmAccountId,
        section: cfmSection,
        wcRole: cfmWcRole,
      });
      setMessage(
        t('finance.cashFlow.mapping.created', {
          code: created.accountCode,
          section: created.section,
        }),
      );
      setCfmAccountId('');
      setCfmSection('operating');
      setCfmWcRole('none');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUpdateCashFlowMapping(
    row: CashFlowAccountMappingDto,
    patch: { section?: CashFlowSection; wcRole?: CashFlowWcRole },
  ) {
    setBusyId(`cfm-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await cashFlowMappingApi.update(row.id, patch);
      setMessage(
        t('finance.cashFlow.mapping.updated', { code: updated.accountCode }),
      );
      setCashFlowMappings((prev) =>
        prev.map((m) => (m.id === updated.id ? updated : m)),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteCashFlowMapping(row: CashFlowAccountMappingDto) {
    setBusyId(`cfm-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await cashFlowMappingApi.delete(row.id);
      setMessage(
        t('finance.cashFlow.mapping.deleted', { code: row.accountCode }),
      );
      setCashFlowMappings((prev) => prev.filter((m) => m.id !== row.id));
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateBankAccount(event: SubmitEvent) {
    event.preventDefault();
    if (!bankCode.trim() || !bankName.trim() || !bankGlAccountId) {
      setError(t('finance.bank.accountFieldsRequired'));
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
      setMessage(t('finance.bank.accountCreated', { code: created.code }));
      setStmtBankAccountId(created.id);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateStatement(event: SubmitEvent) {
    event.preventDefault();
    const amount = Number(stmtLineAmount);
    if (!stmtBankAccountId || !Number.isFinite(amount) || amount === 0) {
      setError(t('finance.bank.statementLineRequired'));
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
      setMessage(t('finance.bank.statementCreated'));
      setStmtLineAmount('');
      setStmtLineMemo('');
      const nextCandidates = await bankAccountApi.candidates(stmtBankAccountId);
      setCandidates(nextCandidates);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSelectStatement(statement: BankStatementDto) {
    setSelectedStatementId(statement.id);
    setSelectedStatement(statement);
    setStmtBankAccountId(statement.bankAccountId);
    setError(null);
    try {
      const nextCandidates = await bankAccountApi.candidates(
        statement.bankAccountId,
      );
      setCandidates(nextCandidates);
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }

  async function importStatementCsvText(
    statement: BankStatementDto,
    csv: string,
  ) {
    if (statement.status !== 'DRAFT') {
      setError(t('finance.bank.importDraftOnly'));
      return;
    }
    setBusyId(`import-${statement.id}`);
    setError(null);
    setMessage(null);
    try {
      const updated = await bankStatementApi.import(statement.id, {
        csv,
        format: importCsvFormat,
      });
      setMessage(t('finance.bank.imported', { count: updated.lines.length }));
      setImportCsvText('txnDate,amount,memo\n');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setError(formatPanelError(err, t));
    }
  }

  async function onMatchLine(statement: BankStatementDto, lineId: string) {
    const journalLineId = matchCandidateByLine[lineId];
    if (!journalLineId) {
      setError(t('finance.bank.selectMatchFirst'));
      return;
    }
    const amountRaw = (matchAmountByLine[lineId] ?? '').trim();
    let amount: number | undefined;
    if (amountRaw) {
      amount = Number(amountRaw);
      if (!Number.isFinite(amount) || amount === 0) {
        setError(
          t('finance.bank.matchAmountInvalid'),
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
          ? t('finance.bank.matchedDefault')
          : t('finance.bank.matchedPartial'),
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
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUnmatchLine(statement: BankStatementDto, lineId: string) {
    if (statement.status !== 'DRAFT') {
      setError(t('finance.bank.unmatchDraftOnly'));
      return;
    }
    setBusyId(`unmatch-${lineId}`);
    setError(null);
    setMessage(null);
    try {
      await bankStatementApi.unmatch(statement.id, lineId);
      setMessage(t('finance.bank.unmatchedDone'));
      const nextCandidates = await bankAccountApi.candidates(
        statement.bankAccountId,
      );
      setCandidates(nextCandidates);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
      setMessage(t('finance.bank.completed', { status: done.status }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReopenStatement(statement: BankStatementDto) {
    setBusyId(`reopen-${statement.id}`);
    setError(null);
    setMessage(null);
    try {
      const draft = await bankStatementApi.reopen(statement.id);
      setMessage(t('finance.bank.reopened', { status: draft.status }));
      const nextCandidates = await bankAccountApi.candidates(
        statement.bankAccountId,
      );
      setCandidates(nextCandidates);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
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
              <p className="status-msg">{t('finance.aging.empty')}</p>
            </div>
          ) : (
            <>
              <p className="status-msg">
                {t('finance.aging.summary', {
                  total: formatMoney(summary.totalOpenAmount),
                  invoice: formatMoney(summary.invoiceOpenAmount),
                  note: formatMoney(summary.noteOpenAmount),
                  asOf: new Date(summary.asOf).toLocaleString(),
                })}
              </p>
              <div className="form-grid">
                {summary.buckets.map((row) => (
                  <div
                    key={row.bucket}
                    className="bg-muted/30 ring-foreground/5 rounded-lg px-3 py-2 ring-1"
                  >
                    <div className="text-muted-foreground text-xs">
                      {t(BUCKET_KEYS[row.bucket])}
                    </div>
                    <div className="num text-lg font-semibold">{formatMoney(row.openAmount)}</div>
                    <div className="status-msg">{t('finance.aging.count', { count: row.count })}</div>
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
    const partnerLabel = side === 'ar' ? t('sales.customers.title') : t('inventory.vendor');
    const payLabel =
      side === 'ar'
        ? (docType: FinanceAgingLineDto['docType']) =>
            docType === 'sales_credit_note' ? t('sales.creditNote.refund') : t('sales.invoice.pay')
        : (docType: FinanceAgingLineDto['docType']) =>
            docType === 'purchase_debit_note' ? t('purchase.debitNote.refund') : t('purchase.invoice.pay');
    const busyKey = side === 'ar' ? 'ar-aging' : 'ap-aging';
    const onPageChange = side === 'ar' ? loadArAging : loadApAging;

    return (
      <Card>
        <CardHeader>
          <CardTitle>{side === 'ar' ? t('finance.openDocs.arTitle') : t('finance.openDocs.apTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!hasLoaded && loading && !summary ? (
            <TableSkeleton />
          ) : !summary ||
            (summary.lines.length === 0 && summary.linesMeta.total === 0) ? (
            <div className="min-h-76">
              <p className="status-msg">{t('finance.openDocs.empty')}</p>
            </div>
          ) : (
            <>
              <Table className={loading || pageBusy === busyKey ? 'table table-busy' : 'table'}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('common.type')}</TableHead>
                    <TableHead>{t('inventory.docNumber')}</TableHead>
                    <TableHead>{partnerLabel}</TableHead>
                    <TableHead>{t('common.status')}</TableHead>
                    <TableHead className="num">{t('finance.openDocs.colOpen')}</TableHead>
                    <TableHead className="num">{t('finance.openDocs.colDays')}</TableHead>
                    <TableHead>{t('finance.openDocs.colBucket')}</TableHead>
                    <TableHead>{t('finance.openDocs.colPay')}</TableHead>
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
                        <TableCell>{t(DOC_TYPE_KEYS[line.docType])}</TableCell>
                        <TableCell className="mono">{line.number}</TableCell>
                        <TableCell>
                          {partner
                            ? `${partner.code} · ${partner.name}`
                            : line.partnerId.slice(0, 8)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={line.status} />
                        </TableCell>
                        <TableCell className="num">{formatMoney(line.openAmount)}</TableCell>
                        <TableCell className="num">{line.daysOutstanding}</TableCell>
                        <TableCell>{t(BUCKET_KEYS[line.bucket])}</TableCell>
                        <TableCell>
                          <div className="form-actions">
                            <Input className="num"
                              name="payAmounts"
                              autoComplete="off"
                              type="number"
                              min="0"
                              step="any"
                              aria-label={t('finance.openDocs.payAmountAria', {
                                action: payLabel(line.docType),
                                number: line.number,
                              })}
                              value={payAmounts[key] ?? ''}
                              onChange={(e) =>
                                setPayAmounts((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              }
                            />
                            {line.docType === 'purchase_invoice' ||
                            line.docType === 'purchase_debit_note' ||
                            line.docType === 'sales_invoice' ||
                            line.docType === 'sales_credit_note' ? (
                              <NativeSelect
                                className="max-w-40"
                                aria-label={
                                  line.docType === 'sales_invoice' ||
                                  line.docType === 'sales_credit_note'
                                    ? t('sales.invoice.payBank')
                                    : t('purchase.invoice.payBank')
                                }
                                value={payBanks[key] ?? ''}
                                onChange={(e) =>
                                  setPayBanks((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                              >
                                <NativeSelectOption value="">
                                  {line.docType === 'sales_invoice' ||
                                  line.docType === 'sales_credit_note'
                                    ? t('sales.invoice.payBankDefault')
                                    : t('purchase.invoice.payBankDefault')}
                                </NativeSelectOption>
                                {bankAccounts
                                  .filter((bank) => bank.isActive)
                                  .map((bank) => (
                                    <NativeSelectOption key={bank.id} value={bank.id}>
                                      {bank.code} · {bank.name}
                                    </NativeSelectOption>
                                  ))}
                              </NativeSelect>
                            ) : null}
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
              <Pager
                page={summary.linesMeta.page}
                totalPages={summary.linesMeta.totalPages}
                total={summary.linesMeta.total}
                busy={pageBusy === busyKey}
                onChange={(page) => void onPageChange(page)}
              />
            </>
          )}
        </CardContent>
      </Card>
    );
  }


  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('finance.loading')} />
        <PageContentLoading />
      </>
    );
  }

  return (
    <>
      <StatusBanner
        error={error}
        message={message}
        loading={loading ? t('common.refreshing') : null}
      />
      <div className="panel">
        <h2>{t('finance.bank.title')}</h2>
        <p className="status-msg mt-0">{t('finance.bank.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateBankAccount}>
          <label>
            {t('finance.bank.accountCode')}
            <Input
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('finance.bank.glAccount')}
            <NativeSelect className="w-full"
              value={bankGlAccountId}
              onChange={(e) => setBankGlAccountId(e.target.value)}
            >
              <NativeSelectOption value="">{t('finance.selectAccount')}</NativeSelectOption>
              {liveAccounts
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
              {t('finance.bank.createAccount')}
            </Button>
          </div>
        </form>
        {bankAccounts.length > 0 ? (
          <p className="status-msg">
            {t('finance.bank.existingAccounts', {
              list: bankAccounts.map((row) => `${row.code}(${row.name})`).join(', '),
            })}
          </p>
        ) : null}
        <form className="form-grid mb-4" onSubmit={onCreateStatement}>
          <label>
            {t('finance.bank.account')}
            <NativeSelect className="w-full"
              value={stmtBankAccountId}
              onChange={(e) => setStmtBankAccountId(e.target.value)}
            >
              <NativeSelectOption value="">{t('finance.bank.selectAccount')}</NativeSelectOption>
              {bankAccounts.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('finance.bank.statementDate')}
            <Input
              type="date"
              value={stmtDate}
              onChange={(e) => setStmtDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('finance.bank.opening')}
            <Input className="num"
              type="number"
              step="any"
              value={stmtOpening}
              onChange={(e) => setStmtOpening(e.target.value)}
            />
          </label>
          <label>
            {t('finance.bank.closing')}
            <Input className="num"
              type="number"
              step="any"
              value={stmtClosing}
              onChange={(e) => setStmtClosing(e.target.value)}
            />
          </label>
          <label>
            {t('finance.bank.lineAmount')}
            <Input className="num"
              type="number"
              step="any"
              value={stmtLineAmount}
              onChange={(e) => setStmtLineAmount(e.target.value)}
              placeholder={t('finance.bank.lineAmountPlaceholder')}
              required
            />
          </label>
          <label>
            {t('finance.bank.lineMemo')}
            <Input
              value={stmtLineMemo}
              onChange={(e) => setStmtLineMemo(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-stmt'}>
              {t('finance.bank.createStatement')}
            </Button>
          </div>
        </form>
        {statements.length === 0 ? (
          <p className="status-msg">{t('finance.bank.emptyStatements')}</p>
        ) : (
          <Table className="table mb-4">
            <TableHeader>
              <TableRow>
                <TableHead>{t('finance.bank.colDate')}</TableHead>
                <TableHead>{t('finance.bank.colAccount')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">{t('finance.bank.opening')}</TableHead>
                <TableHead className="num">{t('finance.bank.closing')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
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
                    <TableCell className="num">{formatMoney(statement.openingBalance)}</TableCell>
                    <TableCell className="num">{formatMoney(statement.closingBalance)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => void onSelectStatement(statement)}
                        >
                          {t('finance.bank.match')}
                        </Button>
                        {statement.status === 'DRAFT' ? (
                          <Button
                            type="button"
                            disabled={busyId === `complete-${statement.id}`}
                            onClick={() => void onCompleteStatement(statement)}
                          >
                            {t('finance.bank.complete')}
                          </Button>
                        ) : null}
                        {statement.status === 'RECONCILED' ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `reopen-${statement.id}`}
                            onClick={() => void onReopenStatement(statement)}
                          >
                            {t('finance.bank.reopen')}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={statementPage}
          totalPages={statementMeta?.totalPages ?? 1}
          total={statementMeta?.total ?? statements.length}
          busy={pageBusy === 'statements'}
          onChange={(page) => void loadStatements(page)}
        />
        {selectedStatement
          ? (() => {
              const statement = selectedStatement;
              return (
                <div className="grid gap-3">
                  <h3 className="m-0 text-sm font-medium">
                    {t('finance.bank.matchingTitle', {
                      date: statement.statementDate,
                      count: statement.lines.length,
                    })}
                  </h3>
                  {statement.status === 'DRAFT' ? (
                    <div className="grid gap-2 border-t pt-3">
                      <p className="status-msg m-0 text-xs">
                        {t('finance.bank.csvFormatsHint')}
                      </p>
                      <label className="grid gap-2.5">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.csvFormat')}
                        </span>
                        <NativeSelect
                          value={importCsvFormat}
                          onChange={(e) =>
                            setImportCsvFormat(
                              e.target.value as BankStatementImportFormat,
                            )
                          }
                        >
                          <NativeSelectOption value="auto">
                            {t('finance.bank.csvFormat.auto')}
                          </NativeSelectOption>
                          <NativeSelectOption value="signed">
                            {t('finance.bank.csvFormat.signed')}
                          </NativeSelectOption>
                          <NativeSelectOption value="debit_credit">
                            {t('finance.bank.csvFormat.debitCredit')}
                          </NativeSelectOption>
                        </NativeSelect>
                      </label>
                      <label className="grid gap-2.5">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.csvFileHint')}
                        </span>
                        <Input
                          type="file"
                          accept=".csv,.tsv,text/csv,text/tab-separated-values"
                          disabled={busyId === `import-${statement.id}`}
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            void onImportStatementCsvFile(statement, file);
                          }}
                        />
                      </label>
                      <label className="grid gap-2.5">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.csvPasteHint')}
                        </span>
                        <Textarea className="min-h-24 font-mono text-xs"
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
                          {t('finance.bank.importPaste')}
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
                        <div className="text-muted-foreground text-xs">{t('finance.bank.txnLine')}</div>
                        <div>
                          {line.txnDate} · {line.amount}
                          {line.memo ? ` · ${line.memo}` : ''}
                        </div>
                        <div className="text-muted-foreground text-xs">
                          {line.matchedJournalLineId
                            ? t('finance.bank.matchedShort', { id: line.matchedJournalLineId.slice(0, 8) })
                            : t('finance.bank.unmatched')}
                        </div>
                      </div>
                      {statement.status === 'DRAFT' && !line.matchedJournalLineId ? (
                        <>
                          <label>
                            {t('finance.bank.candidateLine')}
                            <NativeSelect className="w-full"
                              value={matchCandidateByLine[line.id] ?? ''}
                              onChange={(e) =>
                                setMatchCandidateByLine((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                            >
                              <NativeSelectOption value="">{t('finance.bank.selectLine')}</NativeSelectOption>
                              {candidates.map((cand) => (
                                <NativeSelectOption
                                  key={cand.journalLineId}
                                  value={cand.journalLineId}
                                >
                                  {t('finance.bank.candidateOption', {
                                    journalNumber: cand.journalNumber,
                                    openAmount: formatMoney(cand.openAmount),
                                    matchedSuffix:
                                      cand.matchedAmount > 0
                                        ? t('finance.bank.candidateMatchedSuffix', {
                                            amount: cand.matchedAmount,
                                          })
                                        : '',
                                    entryDate: cand.entryDate,
                                  })}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                          </label>
                          <label>
                            {t('finance.bank.matchAmount')}
                            <Input className="num"
                              type="number"
                              step="any"
                              value={matchAmountByLine[line.id] ?? ''}
                              onChange={(e) =>
                                setMatchAmountByLine((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                              placeholder={t('finance.bank.matchAmountPlaceholder', { amount: line.amount })}
                            />
                          </label>
                          <Button
                            type="button"
                            disabled={busyId === `match-${line.id}`}
                            onClick={() => void onMatchLine(statement, line.id)}
                          >
                            {t('finance.bank.match')}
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
                          {t('finance.bank.unmatch')}
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              );
            })()
          : null}
      </div>
    </>
  );
}
