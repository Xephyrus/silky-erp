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
import { CardsSkeleton, TableSkeleton } from '../../components/page-loading';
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

export function FinancePanel() {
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
          next[key] = prev[key] ?? String(Math.abs(line.openAmount));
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
          next[key] = String(Math.abs(line.openAmount));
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
    setBusyId(key);
    setError(null);
    setMessage(null);
    try {
      if (line.docType === 'sales_invoice') {
        const updated = await salesInvoiceApi.recordPayment(line.id, { amount });
        setMessage(t('finance.openDocs.received', { number: updated.number, amount: amount }));
      } else if (line.docType === 'sales_credit_note') {
        const updated = await salesCreditNoteApi.recordPayment(line.id, { amount });
        setMessage(t('finance.openDocs.refunded', { number: updated.number, amount: amount }));
      } else if (line.docType === 'purchase_invoice') {
        const updated = await purchaseInvoiceApi.recordPayment(line.id, { amount });
        setMessage(t('finance.openDocs.paid', { number: updated.number, amount: amount }));
      } else {
        const updated = await purchaseDebitNoteApi.recordPayment(line.id, { amount });
        setMessage(t('finance.openDocs.offset', { number: updated.number, amount: amount }));
      }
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
                  total: summary.totalOpenAmount,
                  invoice: summary.invoiceOpenAmount,
                  note: summary.noteOpenAmount,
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
                    <div className="num text-lg font-semibold">{row.openAmount}</div>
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
                        <TableCell className="num">{line.openAmount}</TableCell>
                        <TableCell className="num">{line.daysOutstanding}</TableCell>
                        <TableCell>{t(BUCKET_KEYS[line.bucket])}</TableCell>
                        <TableCell>
                          <div className="form-actions">
                            <Input
                              className="num"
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

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <PageHeaderHeading href="/finance">
            {t('finance.pageTitle')}
          </PageHeaderHeading>
          <p className="lede">{t('finance.pageLede')}</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>

      <StatusBanner
        message={message}
        error={error}
        loading={loading ? t('finance.loading') : null}
      />

      {renderBuckets(ar, t('finance.aging.arTitle'))}
      {renderLines(ar, 'ar')}
      {renderBuckets(ap, t('finance.aging.apTitle'))}
      {renderLines(ap, 'ap')}

      <div className="panel">
        <h2>{t('finance.tax.title')}</h2>
        <p className="status-msg mt-0">{t('finance.tax.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateTaxRate}>
          <label>
            {t('common.encoding')}
            <Input
              className="field"
              value={taxCode}
              onChange={(e) => setTaxCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              className="field"
              value={taxName}
              onChange={(e) => setTaxName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('finance.tax.rate')}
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
            {t('finance.tax.setDefault')}
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-tax'}>
              {t('finance.tax.create')}
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : taxRates.length === 0 ? (
          <p className="status-msg">{t('finance.tax.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead className="num">{t('finance.tax.rate')}</TableHead>
                <TableHead>{t('finance.tax.colDefault')}</TableHead>
                <TableHead>{t('finance.tax.colActive')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {taxRates.map((rate) => (
                <TableRow key={rate.id}>
                  <TableCell className="mono">{rate.code}</TableCell>
                  <TableCell>{rate.name}</TableCell>
                  <TableCell className="num">{(Number(rate.rate) * 100).toFixed(2)}%</TableCell>
                  <TableCell>{rate.isDefault ? t('common.yes') : '—'}</TableCell>
                  <TableCell>{rate.isActive ? t('common.yes') : t('common.no')}</TableCell>
                  <TableCell>
                    {!rate.isDefault ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === rate.id}
                        onClick={() => void onSetDefaultTax(rate)}
                      >
                        {t('finance.tax.setDefaultAction')}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={taxRatePage}
          totalPages={taxRateMeta?.totalPages ?? 1}
          total={taxRateMeta?.total ?? taxRates.length}
          busy={pageBusy === 'tax-rates'}
          onChange={(page) => void loadTaxRatesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('finance.coa.title')}</h2>
        <p className="status-msg mt-0">{t('finance.coa.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateAccount}>
          <label>
            {t('common.encoding')}
            <Input
              className="field"
              value={acctCode}
              onChange={(e) => setAcctCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              className="field"
              value={acctName}
              onChange={(e) => setAcctName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.type')}
            <NativeSelect
              className="w-full"
              value={acctType}
              onChange={(e) => setAcctType(e.target.value as GlAccountType)}
            >
              {ACCOUNT_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {t(ACCOUNT_TYPE_KEYS[type])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('finance.coa.currency')}
            <Input
              className="field"
              value={acctCurrency}
              onChange={(e) => setAcctCurrency(e.target.value.toUpperCase())}
              placeholder={t('finance.coa.currencyPlaceholder')}
              maxLength={3}
              disabled={acctType !== GlAccountType.ASSET}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-acct'}>
              {t('finance.coa.create')}
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : accounts.length === 0 ? (
          <p className="status-msg">{t('finance.coa.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('finance.coa.currency')}</TableHead>
                <TableHead>{t('finance.coa.colPostable')}</TableHead>
                <TableHead>{t('finance.coa.colSystem')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.map((acct) => (
                <TableRow key={acct.id}>
                  <TableCell className="mono">{acct.code}</TableCell>
                  <TableCell>{acct.name}</TableCell>
                  <TableCell>{t(ACCOUNT_TYPE_KEYS[acct.type]) ?? acct.type}</TableCell>
                  <TableCell>{acct.currency ?? '—'}</TableCell>
                  <TableCell>{acct.isPostable ? t('common.yes') : t('common.no')}</TableCell>
                  <TableCell>{acct.isSystem ? t('common.yes') : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={accountPage}
          totalPages={accountMeta?.totalPages ?? 1}
          total={accountMeta?.total ?? accounts.length}
          busy={pageBusy === 'accounts'}
          onChange={(page) => void loadAccountsPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('finance.periods.title')}</h2>
        <p className="status-msg mt-0">{t('finance.periods.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onEnsurePeriods();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              className="field"
              type="number"
              value={periodYearDraft}
              onChange={(e) => setPeriodYearDraft(e.target.value)}
              onBlur={() => {
                const year = Number(periodYearDraft);
                if (Number.isInteger(year) && year >= 2000 && year <= 2100) {
                  setPeriodYear(year);
                } else {
                  setPeriodYearDraft(String(periodYear));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'ensure-periods'}>
              {t('finance.periods.ensureYear')}
            </Button>
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : periods.length === 0 ? (
          <p className="status-msg">{t('finance.periods.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('finance.periods.colRange')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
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
                        {t('finance.periods.close')}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === period.id}
                        onClick={() => void onReopenPeriod(period)}
                      >
                        {t('finance.periods.reopen')}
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
        <h2>{t('finance.monthEnd.title')}</h2>
        <p className="status-msg mt-0">{t('finance.monthEnd.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onMonthEndClose();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              className="field"
              type="number"
              value={monthEndYear}
              onChange={(e) => setMonthEndYear(Number(e.target.value))}
            />
          </label>
          <label>
            {t('common.month')}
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
              {t('finance.monthEnd.run')}
            </Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>{t('finance.yearEnd.title')}</h2>
        <p className="status-msg mt-0">{t('finance.yearEnd.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onYearEndClose();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              className="field"
              type="number"
              value={yearEndYear}
              onChange={(e) => setYearEndYear(Number(e.target.value))}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'year-end-close'}>
              {t('finance.yearEnd.run')}
            </Button>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>{t('finance.fxReval.title')}</h2>
        <p className="status-msg mt-0">{t('finance.fxReval.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadFxExposure();
          }}
        >
          <label>
            {t('common.year')}
            <Input
              className="field"
              type="number"
              value={fxRevalYear}
              onChange={(e) => setFxRevalYear(Number(e.target.value))}
            />
          </label>
          <label>
            {t('common.month')}
            <Input
              className="field"
              type="number"
              min={1}
              max={12}
              value={fxRevalMonth}
              onChange={(e) => setFxRevalMonth(Number(e.target.value))}
            />
          </label>
          <label>
            {t('finance.fx.currency')}
            <Input
              className="field"
              value={fxRateCurrency}
              onChange={(e) => setFxRateCurrency(e.target.value.toUpperCase())}
              maxLength={3}
            />
          </label>
          <label>
            {t('finance.fx.exchangeRate')}
            <Input
              className="field"
              type="number"
              min="0"
              step="any"
              value={fxRateValue}
              onChange={(e) => setFxRateValue(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onAddFxRate()}
            >
              {t('finance.fxReval.addRate')}
            </Button>
            <Button type="submit" disabled={busyId === 'fx-exposure'}>
              {t('finance.fxReval.preview')}
            </Button>
            <Button
              type="button"
              disabled={busyId === 'fx-revaluation' || fxRates.length === 0}
              onClick={() => void onPostFxRevaluation()}
            >
              {t('finance.fxReval.run')}
            </Button>
          </div>
        </form>
        {fxRates.length > 0 ? (
          <p className="status-msg m-0">
            {t('finance.fxReval.ratesList', {
              rates: fxRates
                .map((row) => `${row.currency}=${row.rate}`)
                .join(', '),
            })}
          </p>
        ) : null}
        {fxExposure ? (
          <div className="grid gap-3 mt-3">
            <p className="status-msg m-0">
              {t('finance.fxReval.summary', {
                asOf: fxExposure.asOf,
                base: fxExposure.baseCurrency,
                arDelta: fxExposure.ar.delta ?? '—',
                apDelta: fxExposure.ap.delta ?? '—',
                cashDelta: fxExposure.cash?.delta ?? '—',
              })}
            </p>
            {fxExposure.missingCurrencies.length > 0 ? (
              <p className="status-msg m-0">
                {t('finance.fxReval.missing', {
                  currencies: fxExposure.missingCurrencies.join(', '),
                })}
              </p>
            ) : null}
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('finance.fxReval.colSide')}</TableHead>
                  <TableHead>{t('finance.fx.currency')}</TableHead>
                  <TableHead className="num">
                    {t('finance.fxReval.colOpenDoc')}
                  </TableHead>
                  <TableHead className="num">
                    {t('finance.fxReval.colAtInvoice')}
                  </TableHead>
                  <TableHead className="num">
                    {t('finance.fxReval.colAtClosing')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fxExposure.ar.lines.map((row) => (
                  <TableRow key={`ar-${row.currency}`}>
                    <TableCell>{t('finance.fxReval.side.ar')}</TableCell>
                    <TableCell className="mono">{row.currency}</TableCell>
                    <TableCell className="num">{row.openDocAmount}</TableCell>
                    <TableCell className="num">{row.atInvoiceRateBase}</TableCell>
                    <TableCell className="num">
                      {row.atClosingRateBase ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
                {fxExposure.ap.lines.map((row) => (
                  <TableRow key={`ap-${row.currency}`}>
                    <TableCell>{t('finance.fxReval.side.ap')}</TableCell>
                    <TableCell className="mono">{row.currency}</TableCell>
                    <TableCell className="num">{row.openDocAmount}</TableCell>
                    <TableCell className="num">{row.atInvoiceRateBase}</TableCell>
                    <TableCell className="num">
                      {row.atClosingRateBase ?? '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {(fxExposure.cash?.lines?.length ?? 0) > 0 ? (
              <>
                <h3 className="m-0 text-sm font-medium">
                  {t('finance.fxReval.cashTitle')}
                </h3>
                <Table className="table">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('finance.fxReval.colSide')}</TableHead>
                      <TableHead>{t('finance.journals.account')}</TableHead>
                      <TableHead>{t('finance.fx.currency')}</TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colForeignBal')}
                      </TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colBaseBal')}
                      </TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colAtClosing')}
                      </TableHead>
                      <TableHead className="num">
                        {t('finance.fxReval.colDelta')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {fxExposure.cash.lines.map((row) => (
                      <TableRow key={`cash-${row.accountId}`}>
                        <TableCell>{t('finance.fxReval.side.cash')}</TableCell>
                        <TableCell className="mono">{row.accountCode}</TableCell>
                        <TableCell className="mono">{row.currency}</TableCell>
                        <TableCell className="num">{row.foreignBalance}</TableCell>
                        <TableCell className="num">{row.baseBalance}</TableCell>
                        <TableCell className="num">
                          {row.atClosingRateBase ?? '—'}
                        </TableCell>
                        <TableCell className="num">{row.delta ?? '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </>
            ) : null}
          </div>
        ) : (
          <p className="status-msg">{t('finance.fxReval.emptyHint')}</p>
        )}
      </div>

      <div className="panel">
        <h2>{t('finance.cashFlow.title')}</h2>
        <p className="status-msg mt-0">{t('finance.cashFlow.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadCashFlow();
          }}
        >
          <label>
            {t('common.from')}
            <Input
              className="field"
              type="date"
              value={cashFlowFrom}
              onChange={(e) => setCashFlowFrom(e.target.value)}
            />
          </label>
          <label>
            {t('common.to')}
            <Input
              className="field"
              type="date"
              value={cashFlowTo}
              onChange={(e) => setCashFlowTo(e.target.value)}
            />
          </label>
          <label>
            {t('finance.cashFlow.method')}
            <NativeSelect
              className="field"
              value={cashFlowMethod}
              onChange={(e) =>
                setCashFlowMethod(
                  e.target.value === 'indirect' ? 'indirect' : 'direct',
                )
              }
            >
              <NativeSelectOption value="direct">
                {t('finance.cashFlow.method.direct')}
              </NativeSelectOption>
              <NativeSelectOption value="indirect">
                {t('finance.cashFlow.method.indirect')}
              </NativeSelectOption>
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'cash-flow'}>
              {t('finance.cashFlow.query')}
            </Button>
          </div>
        </form>
        {cashFlow ? (
          <div className="grid gap-3">
            <p className="status-msg m-0">
              {t('finance.cashFlow.summary', {
                opening: cashFlow.openingCash,
                closing: cashFlow.closingCash,
                net: cashFlow.netChange,
                method:
                  cashFlow.method === 'indirect'
                    ? t('finance.cashFlow.method.indirect')
                    : t('finance.cashFlow.method.direct'),
              })}
            </p>
            {cashFlow.method === 'indirect' &&
            (cashFlow.operatingAdjustments?.length ?? 0) > 0 ? (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('finance.cashFlow.colAdjustment')}</TableHead>
                    <TableHead className="num">
                      {t('finance.cashFlow.colNet')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cashFlow.operatingAdjustments!.map((row) => (
                    <TableRow key={row.key}>
                      <TableCell>
                        {row.key === 'netIncome'
                          ? t('finance.cashFlow.adj.netIncome')
                          : t('finance.cashFlow.adj.delta', {
                              code: row.accountCode ?? row.key,
                            })}
                      </TableCell>
                      <TableCell className="num">{row.amount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
            <Table className="table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t('finance.cashFlow.colSection')}</TableHead>
                  <TableHead className="num">{t('finance.cashFlow.colInflow')}</TableHead>
                  <TableHead className="num">{t('finance.cashFlow.colOutflow')}</TableHead>
                  <TableHead className="num">{t('finance.cashFlow.colNet')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cashFlow.sections.map((row) => (
                  <TableRow key={row.section}>
                    <TableCell>
                      {row.section === 'operating'
                        ? t('finance.cashFlow.section.operating')
                        : row.section === 'investing'
                          ? t('finance.cashFlow.section.investing')
                          : t('finance.cashFlow.section.financing')}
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
          <p className="status-msg">{t('finance.cashFlow.emptyHint')}</p>
        )}

        <h3 className="mt-6">{t('finance.cashFlow.mapping.title')}</h3>
        <p className="status-msg mt-0">{t('finance.cashFlow.mapping.lede')}</p>
        <form
          className="form-grid mb-4"
          onSubmit={onCreateCashFlowMapping}
        >
          <label>
            {t('finance.cashFlow.mapping.account')}
            <NativeSelect
              className="field"
              value={cfmAccountId}
              onChange={(e) => setCfmAccountId(e.target.value)}
            >
              <NativeSelectOption value="">
                {t('finance.cashFlow.mapping.selectAccount')}
              </NativeSelectOption>
              {liveAccounts
                .filter(
                  (a) =>
                    a.code !== '1001' &&
                    !liveCashFlowMappings.some((m) => m.accountId === a.id),
                )
                .map((a) => (
                  <NativeSelectOption key={a.id} value={a.id}>
                    {a.code} {a.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <label>
            {t('finance.cashFlow.mapping.section')}
            <NativeSelect
              className="field"
              value={cfmSection}
              onChange={(e) =>
                setCfmSection(e.target.value as CashFlowSection)
              }
            >
              <NativeSelectOption value="operating">
                {t('finance.cashFlow.section.operating')}
              </NativeSelectOption>
              <NativeSelectOption value="investing">
                {t('finance.cashFlow.section.investing')}
              </NativeSelectOption>
              <NativeSelectOption value="financing">
                {t('finance.cashFlow.section.financing')}
              </NativeSelectOption>
            </NativeSelect>
          </label>
          <label>
            {t('finance.cashFlow.mapping.wcRole')}
            <NativeSelect
              className="field"
              value={cfmWcRole}
              onChange={(e) =>
                setCfmWcRole(e.target.value as CashFlowWcRole)
              }
            >
              <NativeSelectOption value="none">
                {t('finance.cashFlow.mapping.wcRole.none')}
              </NativeSelectOption>
              <NativeSelectOption value="asset">
                {t('finance.cashFlow.mapping.wcRole.asset')}
              </NativeSelectOption>
              <NativeSelectOption value="liability">
                {t('finance.cashFlow.mapping.wcRole.liability')}
              </NativeSelectOption>
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'cfm-create'}>
              {t('finance.cashFlow.mapping.create')}
            </Button>
          </div>
        </form>
        {cashFlowMappings.length === 0 ? (
          <p className="status-msg">{t('finance.cashFlow.mapping.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('finance.cashFlow.mapping.account')}</TableHead>
                <TableHead>{t('finance.cashFlow.mapping.section')}</TableHead>
                <TableHead>{t('finance.cashFlow.mapping.wcRole')}</TableHead>
                <TableHead>{t('finance.cashFlow.mapping.system')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cashFlowMappings.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    {row.accountCode} {row.accountName}
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      className="field"
                      value={row.section}
                      disabled={busyId === `cfm-${row.id}`}
                      onChange={(e) =>
                        void onUpdateCashFlowMapping(row, {
                          section: e.target.value as CashFlowSection,
                        })
                      }
                    >
                      <NativeSelectOption value="operating">
                        {t('finance.cashFlow.section.operating')}
                      </NativeSelectOption>
                      <NativeSelectOption value="investing">
                        {t('finance.cashFlow.section.investing')}
                      </NativeSelectOption>
                      <NativeSelectOption value="financing">
                        {t('finance.cashFlow.section.financing')}
                      </NativeSelectOption>
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    <NativeSelect
                      className="field"
                      value={row.wcRole}
                      disabled={busyId === `cfm-${row.id}`}
                      onChange={(e) =>
                        void onUpdateCashFlowMapping(row, {
                          wcRole: e.target.value as CashFlowWcRole,
                        })
                      }
                    >
                      <NativeSelectOption value="none">
                        {t('finance.cashFlow.mapping.wcRole.none')}
                      </NativeSelectOption>
                      <NativeSelectOption value="asset">
                        {t('finance.cashFlow.mapping.wcRole.asset')}
                      </NativeSelectOption>
                      <NativeSelectOption value="liability">
                        {t('finance.cashFlow.mapping.wcRole.liability')}
                      </NativeSelectOption>
                    </NativeSelect>
                  </TableCell>
                  <TableCell>
                    {row.isSystem ? t('common.yes') : t('common.no')}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={
                        row.isSystem || busyId === `cfm-del-${row.id}`
                      }
                      onClick={() => void onDeleteCashFlowMapping(row)}
                    >
                      {t('common.delete')}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={cashFlowMappingPage}
          totalPages={cashFlowMappingMeta?.totalPages ?? 1}
          total={cashFlowMappingMeta?.total ?? cashFlowMappings.length}
          busy={pageBusy === 'cash-flow-mappings'}
          onChange={(page) => void loadCashFlowMappingsPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('finance.bank.title')}</h2>
        <p className="status-msg mt-0">{t('finance.bank.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateBankAccount}>
          <label>
            {t('finance.bank.accountCode')}
            <Input
              className="field"
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.name')}
            <Input
              className="field"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('finance.bank.glAccount')}
            <NativeSelect
              className="w-full"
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
            <NativeSelect
              className="w-full"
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
              className="field"
              type="date"
              value={stmtDate}
              onChange={(e) => setStmtDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('finance.bank.opening')}
            <Input
              className="field num"
              type="number"
              step="any"
              value={stmtOpening}
              onChange={(e) => setStmtOpening(e.target.value)}
            />
          </label>
          <label>
            {t('finance.bank.closing')}
            <Input
              className="field num"
              type="number"
              step="any"
              value={stmtClosing}
              onChange={(e) => setStmtClosing(e.target.value)}
            />
          </label>
          <label>
            {t('finance.bank.lineAmount')}
            <Input
              className="field num"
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
              className="field"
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
                    <TableCell className="num">{statement.openingBalance}</TableCell>
                    <TableCell className="num">{statement.closingBalance}</TableCell>
                    <TableCell className="flex flex-wrap gap-2">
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
                      <label className="grid gap-1">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.csvFormat')}
                        </span>
                        <NativeSelect
                          className="field"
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
                      <label className="grid gap-1">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.csvFileHint')}
                        </span>
                        <Input
                          className="field"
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
                      <label className="grid gap-1">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.csvPasteHint')}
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
                              <NativeSelectOption value="">{t('finance.bank.selectLine')}</NativeSelectOption>
                              {candidates.map((cand) => (
                                <NativeSelectOption
                                  key={cand.journalLineId}
                                  value={cand.journalLineId}
                                >
                                  {t('finance.bank.candidateOption', {
                                    journalNumber: cand.journalNumber,
                                    openAmount: cand.openAmount,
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

      <div className="panel">
        <h2>{t('finance.journals.title')}</h2>
        <p className="status-msg mt-0">{t('finance.journals.lede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateJournal}>
          <label>
            {t('finance.journals.entryDate')}
            <Input
              className="field"
              type="date"
              value={journalEntryDate}
              onChange={(e) => setJournalEntryDate(e.target.value)}
              required
            />
          </label>
          <label className="col-span-full">
            {t('finance.journals.memo')}
            <Input
              className="field"
              value={journalMemo}
              onChange={(e) => setJournalMemo(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          {journalLines.map((line, index) => {
            const lineAccount = liveAccounts.find((a) => a.id === line.accountId);
            const isForeignCash = Boolean(lineAccount?.currency);
            return (
            <div key={index} className="form-grid col-span-full border-t pt-3">
              <label>
                {t('finance.journals.account')}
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
                  <NativeSelectOption value="">{t('finance.selectAccount')}</NativeSelectOption>
                  {postableAccounts.map((acct) => (
                    <NativeSelectOption key={acct.id} value={acct.id}>
                      {acct.code} · {acct.name}
                      {acct.currency ? ` (${acct.currency})` : ''}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              {isForeignCash ? (
                <>
                  <label>
                    {t('finance.journals.foreignDebit')}
                    <Input
                      className="field num"
                      type="number"
                      min="0"
                      step="any"
                      value={line.foreignDebit}
                      onChange={(e) =>
                        setJournalLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? {
                                  ...row,
                                  foreignDebit: e.target.value,
                                  foreignCredit: '',
                                  debit: '',
                                  credit: '',
                                }
                              : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    {t('finance.journals.foreignCredit')}
                    <Input
                      className="field num"
                      type="number"
                      min="0"
                      step="any"
                      value={line.foreignCredit}
                      onChange={(e) =>
                        setJournalLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? {
                                  ...row,
                                  foreignCredit: e.target.value,
                                  foreignDebit: '',
                                  debit: '',
                                  credit: '',
                                }
                              : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    {t('finance.journals.exchangeRate')}
                    <Input
                      className="field num"
                      type="number"
                      min="0"
                      step="any"
                      value={line.exchangeRate}
                      onChange={(e) =>
                        setJournalLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? { ...row, exchangeRate: e.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                  </label>
                </>
              ) : (
                <>
              <label>
                {t('finance.journals.debit')}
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
                {t('finance.journals.credit')}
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
                </>
              )}
            </div>
            );
          })}
          <div className="form-actions col-span-full">
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setJournalLines((prev) => [
                  ...prev,
                  {
                    accountId: postableAccounts[0]?.id ?? '',
                    debit: '',
                    credit: '',
                    foreignDebit: '',
                    foreignCredit: '',
                    exchangeRate: '',
                  },
                ])
              }
            >
              {t('finance.journals.addLine')}
            </Button>
            <Button
              type="submit"
              disabled={
                busyId === 'create-journal' ||
                Boolean(editingJournalId && busyId === `save-${editingJournalId}`)
              }
            >
              {editingJournalId ? t('finance.journals.saveDraft') : t('finance.journals.createDraft')}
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
                {t('finance.journals.cancelEdit')}
              </Button>
            ) : null}
          </div>
        </form>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : journals.length === 0 ? (
          <p className="status-msg">{t('finance.journals.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('inventory.docNumber')}</TableHead>
                <TableHead>{t('finance.journals.entryDate')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('finance.journals.colSource')}</TableHead>
                <TableHead>{t('finance.journals.memo')}</TableHead>
                <TableHead className="num">{t('finance.journals.debit')}</TableHead>
                <TableHead className="num">{t('finance.journals.credit')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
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
                        ? t('finance.journals.sourceReversal', { id: journal.reversesJournalId.slice(0, 8) })
                        : journal.sourceType
                          ? `${journal.sourceType}:${(journal.sourceId ?? '').slice(0, 8)}`
                          : t('finance.journals.sourceManual')}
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
                            {t('common.edit')}
                          </Button>
                          <Button
                            type="button"
                            disabled={busyId === journal.id}
                            onClick={() => void onSubmitJournal(journal)}
                          >
                            {t('finance.journals.submit')}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `del-${journal.id}`}
                            onClick={() => void onDeleteJournal(journal)}
                          >
                            {t('common.delete')}
                          </Button>
                        </>
                      ) : journal.status === 'PENDING_APPROVAL' ? (
                        <span className="muted text-sm">
                          {t('finance.journals.pendingApproval')}
                        </span>
                      ) : journal.status === 'POSTED' && !journal.reversesJournalId ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === `rev-${journal.id}`}
                          onClick={() => void onReverseJournal(journal)}
                        >
                          {t('finance.journals.reverse')}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        <Pager
          page={journalPage}
          totalPages={journalMeta?.totalPages ?? 1}
          total={journalMeta?.total ?? journals.length}
          busy={pageBusy === 'journals'}
          onChange={(page) => void loadJournals(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('finance.balances.title')}</h2>
        <p className="status-msg mt-0">{t('finance.balances.lede')}</p>
        {!hasLoaded && loading ? (
          <TableSkeleton />
        ) : balances.length === 0 ? (
          <p className="status-msg">{t('finance.balances.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.encoding')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('finance.coa.currency')}</TableHead>
                <TableHead className="num">{t('finance.balances.colDebitTotal')}</TableHead>
                <TableHead className="num">{t('finance.balances.colCreditTotal')}</TableHead>
                <TableHead className="num">{t('finance.balances.colBalance')}</TableHead>
                <TableHead className="num">{t('finance.balances.colForeign')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {balances.map((row) => (
                <TableRow key={row.accountId}>
                  <TableCell className="mono">{row.code}</TableCell>
                  <TableCell>
                    {accountMap.get(row.accountId)?.name ?? row.name}
                  </TableCell>
                  <TableCell>{t(ACCOUNT_TYPE_KEYS[row.type]) ?? row.type}</TableCell>
                  <TableCell>{row.currency ?? '—'}</TableCell>
                  <TableCell className="num">{row.debitTotal}</TableCell>
                  <TableCell className="num">{row.creditTotal}</TableCell>
                  <TableCell className="num">{row.balance}</TableCell>
                  <TableCell className="num">
                    {row.foreignBalance == null ? '—' : row.foreignBalance}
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
          busy={pageBusy === 'balances'}
          onChange={(page) => void loadBalancesPage(page)}
        />
      </div>
    </div>
  );
}
