'use client';

import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import {
  Button,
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
import type {
  BankAccountDto,
  BankReconCandidateDto,
  BankReconMatchSuggestionDto,
  BankStatementDto,
  BankStatementImportFormat,
  GlAccountDto,
  PageMeta,
} from '@silky/contracts';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { bankAccountApi, bankStatementApi } from '../../lib/api';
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

type BankReconPanelProps = {
  liveAccounts: GlAccountDto[];
  bankAccounts: BankAccountDto[];
  statements: BankStatementDto[];
  statementPage: number;
  statementMeta: PageMeta | null;
  pageBusy: boolean;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadStatementsPage: (page: number) => void;
};

export function BankReconPanel({
  liveAccounts,
  bankAccounts,
  statements,
  statementPage,
  statementMeta,
  pageBusy,
  onRefresh,
  onMessage,
  onError,
  onLoadStatementsPage,
}: BankReconPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [bankCode, setBankCode] = useState('MAIN-BANK');
  const [bankName, setBankName] = useState(() => t('finance.bank.defaultName'));
  const [bankGlAccountId, setBankGlAccountId] = useState('');
  const [stmtBankAccountId, setStmtBankAccountId] = useState('');
  const [stmtDate, setStmtDate] = useState(todayIsoDate());
  const [stmtOpening, setStmtOpening] = useState('0');
  const [stmtClosing, setStmtClosing] = useState('0');
  const [stmtLineAmount, setStmtLineAmount] = useState('');
  const [stmtLineMemo, setStmtLineMemo] = useState('');
  const [selectedStatementId, setSelectedStatementId] = useState<string | null>(null);
  const [selectedStatement, setSelectedStatement] = useState<BankStatementDto | null>(null);
  const selectedStatementIdRef = useRef(selectedStatementId);
  selectedStatementIdRef.current = selectedStatementId;
  const [candidates, setCandidates] = useState<BankReconCandidateDto[]>([]);
  const [suggestions, setSuggestions] = useState<BankReconMatchSuggestionDto[]>([]);
  const [suggestionWindowDays, setSuggestionWindowDays] = useState('3');
  const [suggestionFeeTolerance, setSuggestionFeeTolerance] = useState('0');
  const [selectedSuggestionLines, setSelectedSuggestionLines] = useState<Record<string, boolean>>(
    {},
  );
  const [matchCandidateByLine, setMatchCandidateByLine] = useState<Record<string, string>>({});
  const [matchAmountByLine, setMatchAmountByLine] = useState<Record<string, string>>({});
  const autoSuggestionAmountLineIdsRef = useRef<Set<string>>(new Set());
  const [importCsvText, setImportCsvText] = useState('txnDate,amount,memo\n');
  const [importCsvFormat, setImportCsvFormat] = useState<BankStatementImportFormat>('auto');

  function applySuggestionsToForm(rows: BankReconMatchSuggestionDto[]) {
    setSuggestions(rows);
    setSelectedSuggestionLines(Object.fromEntries(rows.map((row) => [row.lineId, true])));
    setMatchCandidateByLine((prev) => {
      const next = { ...prev };
      for (const row of rows) {
        next[row.lineId] = row.journalLineId;
      }
      return next;
    });
    setMatchAmountByLine((prev) => {
      const next = { ...prev };
      for (const lineId of autoSuggestionAmountLineIdsRef.current) {
        delete next[lineId];
      }
      const nextAutoLineIds = new Set<string>();
      for (const row of rows) {
        if (row.kind === 'OVER') {
          next[row.lineId] = String(row.amount);
          nextAutoLineIds.add(row.lineId);
        }
      }
      autoSuggestionAmountLineIdsRef.current = nextAutoLineIds;
      return next;
    });
  }

  function clearSuggestions() {
    setSuggestions([]);
    setSelectedSuggestionLines({});
    if (autoSuggestionAmountLineIdsRef.current.size > 0) {
      const autoLineIds = [...autoSuggestionAmountLineIdsRef.current];
      autoSuggestionAmountLineIdsRef.current = new Set();
      setMatchAmountByLine((prev) => {
        const next = { ...prev };
        for (const lineId of autoLineIds) {
          delete next[lineId];
        }
        return next;
      });
    }
  }

  function suggestionWindowDaysValue(): number | null {
    const raw = suggestionWindowDays.trim();
    const value = raw === '' ? 3 : Number(raw);
    if (!Number.isInteger(value) || value < 0 || value > 365) return null;
    return value;
  }

  function suggestionFeeToleranceValue(): number | null {
    const raw = suggestionFeeTolerance.trim();
    const value = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(value) || value < 0) return null;
    return value;
  }

  async function loadMatchSuggestions(
    statement: BankStatementDto,
    opts?: { announce?: boolean; windowDays?: number; feeTolerance?: number },
  ) {
    if (statement.status !== 'DRAFT') {
      clearSuggestions();
      return;
    }
    const rows = await bankStatementApi.matchSuggestions(statement.id, {
      dateWindowDays: opts?.windowDays ?? suggestionWindowDaysValue() ?? 3,
      feeTolerance: opts?.feeTolerance ?? suggestionFeeToleranceValue() ?? 0,
    });
    applySuggestionsToForm(rows);
    if (opts?.announce) {
      onMessage(
        rows.length === 0
          ? t('finance.bank.suggestionsEmpty')
          : t('finance.bank.suggestionsLoaded', { count: rows.length }),
      );
    }
  }

  useEffect(() => {
    if (!bankGlAccountId) {
      const cash = liveAccounts.find((row) => row.code === '1001');
      if (cash) setBankGlAccountId(cash.id);
    }
  }, [liveAccounts, bankGlAccountId]);

  useEffect(() => {
    if (!stmtBankAccountId && bankAccounts[0]) {
      setStmtBankAccountId(bankAccounts[0].id);
    }
  }, [bankAccounts, stmtBankAccountId]);

  useEffect(() => {
    const selectedId = selectedStatementIdRef.current;
    if (!selectedId) return;

    const onPage = statements.find((row) => row.id === selectedId);
    if (onPage) {
      setSelectedStatement(onPage);
      return;
    }

    let cancelled = false;
    void bankStatementApi
      .get(selectedId)
      .then((row) => {
        if (!cancelled) setSelectedStatement(row);
      })
      .catch(() => {
        if (cancelled) return;
        setSelectedStatementId(null);
        setSelectedStatement(null);
        setCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [statements]);

  async function onCreateBankAccount(event: SubmitEvent) {
    event.preventDefault();
    if (!bankCode.trim() || !bankName.trim() || !bankGlAccountId) {
      onError(t('finance.bank.accountFieldsRequired'));
      return;
    }
    setBusyId('create-bank');
    onError(null);
    onMessage(null);
    try {
      const created = await bankAccountApi.create({
        code: bankCode.trim(),
        name: bankName.trim(),
        glAccountId: bankGlAccountId,
      });
      onMessage(t('finance.bank.accountCreated', { code: created.code }));
      setStmtBankAccountId(created.id);
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateStatement(event: SubmitEvent) {
    event.preventDefault();
    const amount = Number(stmtLineAmount);
    if (!stmtBankAccountId || !Number.isFinite(amount) || amount === 0) {
      onError(t('finance.bank.statementLineRequired'));
      return;
    }
    setBusyId('create-stmt');
    onError(null);
    onMessage(null);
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
      setSelectedStatement(created);
      onMessage(t('finance.bank.statementCreated'));
      setStmtLineAmount('');
      setStmtLineMemo('');
      setMatchCandidateByLine({});
      setMatchAmountByLine({});
      const nextCandidates = await bankAccountApi.candidates(stmtBankAccountId);
      setCandidates(nextCandidates);
      await onRefresh();
      await loadMatchSuggestions(created);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSelectStatement(statement: BankStatementDto) {
    setSelectedStatementId(statement.id);
    setSelectedStatement(statement);
    setStmtBankAccountId(statement.bankAccountId);
    setMatchCandidateByLine({});
    setMatchAmountByLine({});
    clearSuggestions();
    onError(null);
    onMessage(null);
    try {
      const nextCandidates = await bankAccountApi.candidates(statement.bankAccountId);
      setCandidates(nextCandidates);
      await loadMatchSuggestions(statement, { announce: true });
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onRefreshSuggestions(statement: BankStatementDto) {
    const windowDays = suggestionWindowDaysValue();
    if (windowDays === null) {
      onError(t('finance.bank.invalidWindow'));
      return;
    }
    const feeTolerance = suggestionFeeToleranceValue();
    if (feeTolerance === null) {
      onError(t('finance.bank.invalidFeeTolerance'));
      return;
    }
    setBusyId(`suggest-${statement.id}`);
    onError(null);
    onMessage(null);
    try {
      const nextCandidates = await bankAccountApi.candidates(statement.bankAccountId);
      setCandidates(nextCandidates);
      await loadMatchSuggestions(statement, { announce: true, windowDays, feeTolerance });
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onConfirmSuggestions(statement: BankStatementDto) {
    const selected = suggestions.filter((row) => selectedSuggestionLines[row.lineId] === true);
    if (selected.length === 0) {
      onError(t('finance.bank.noSuggestionsToConfirm'));
      return;
    }
    setBusyId(`confirm-suggest-${statement.id}`);
    onError(null);
    onMessage(null);
    try {
      const updated = await bankStatementApi.confirmMatches(statement.id, {
        matches: selected.map((row) => ({
          lineId: row.lineId,
          journalLineId: row.journalLineId,
          ...(row.kind === 'OVER' ? { amount: row.amount } : {}),
        })),
      });
      onMessage(t('finance.bank.suggestionsConfirmed', { count: selected.length }));
      setSelectedStatement(updated);
      setMatchCandidateByLine({});
      setMatchAmountByLine({});
      clearSuggestions();
      const nextCandidates = await bankAccountApi.candidates(statement.bankAccountId);
      setCandidates(nextCandidates);
      await onRefresh();
      await loadMatchSuggestions(updated);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function importStatementCsvText(statement: BankStatementDto, csv: string) {
    if (statement.status !== 'DRAFT') {
      onError(t('finance.bank.importDraftOnly'));
      return;
    }
    setBusyId(`import-${statement.id}`);
    onError(null);
    onMessage(null);
    try {
      const updated = await bankStatementApi.import(statement.id, {
        csv,
        format: importCsvFormat,
      });
      onMessage(t('finance.bank.imported', { count: updated.lines.length }));
      setImportCsvText('txnDate,amount,memo\n');
      setSelectedStatement(updated);
      const nextCandidates = await bankAccountApi.candidates(updated.bankAccountId);
      setCandidates(nextCandidates);
      await onRefresh();
      await loadMatchSuggestions(updated, { announce: true });
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onImportStatementCsv(statement: BankStatementDto) {
    await importStatementCsvText(statement, importCsvText);
  }

  async function onImportStatementCsvFile(statement: BankStatementDto, file: File | null) {
    if (!file) return;
    try {
      const csv = await file.text();
      await importStatementCsvText(statement, csv);
    } catch (err) {
      onError(formatPanelError(err, t));
    }
  }

  async function onMatchLine(statement: BankStatementDto, lineId: string) {
    const journalLineId = matchCandidateByLine[lineId];
    if (!journalLineId) {
      onError(t('finance.bank.selectMatchFirst'));
      return;
    }
    const amountRaw = (matchAmountByLine[lineId] ?? '').trim();
    let amount: number | undefined;
    if (amountRaw) {
      amount = Number(amountRaw);
      if (!Number.isFinite(amount) || amount === 0) {
        onError(t('finance.bank.matchAmountInvalid'));
        return;
      }
    }
    setBusyId(`match-${lineId}`);
    onError(null);
    onMessage(null);
    try {
      await bankStatementApi.match(statement.id, {
        lineId,
        journalLineId,
        ...(amount === undefined ? {} : { amount }),
      });
      onMessage(
        amount === undefined ? t('finance.bank.matchedDefault') : t('finance.bank.matchedPartial'),
      );
      setMatchAmountByLine((prev) => {
        const next = { ...prev };
        delete next[lineId];
        return next;
      });
      const nextCandidates = await bankAccountApi.candidates(statement.bankAccountId);
      setCandidates(nextCandidates);
      await onRefresh();
      const refreshed = await bankStatementApi.get(statement.id);
      setSelectedStatement(refreshed);
      await loadMatchSuggestions(refreshed);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onUnmatchLine(statement: BankStatementDto, lineId: string) {
    if (statement.status !== 'DRAFT') {
      onError(t('finance.bank.unmatchDraftOnly'));
      return;
    }
    setBusyId(`unmatch-${lineId}`);
    onError(null);
    onMessage(null);
    try {
      await bankStatementApi.unmatch(statement.id, lineId);
      onMessage(t('finance.bank.unmatchedDone'));
      const nextCandidates = await bankAccountApi.candidates(statement.bankAccountId);
      setCandidates(nextCandidates);
      await onRefresh();
      const refreshed = await bankStatementApi.get(statement.id);
      setSelectedStatement(refreshed);
      await loadMatchSuggestions(refreshed);
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCompleteStatement(statement: BankStatementDto) {
    setBusyId(`complete-${statement.id}`);
    onError(null);
    onMessage(null);
    try {
      const done = await bankStatementApi.complete(statement.id);
      onMessage(t('finance.bank.completed', { status: done.status }));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReopenStatement(statement: BankStatementDto) {
    setBusyId(`reopen-${statement.id}`);
    onError(null);
    onMessage(null);
    try {
      const draft = await bankStatementApi.reopen(statement.id);
      onMessage(t('finance.bank.reopened', { status: draft.status }));
      const nextCandidates = await bankAccountApi.candidates(statement.bankAccountId);
      setCandidates(nextCandidates);
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('finance.bank.title')}</h2>
      <p className="status-msg mt-0">{t('finance.bank.lede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreateBankAccount}>
        <label>
          {t('finance.bank.accountCode')}
          <Input value={bankCode} onChange={(e) => setBankCode(e.target.value)} required />
        </label>
        <label>
          {t('common.name')}
          <Input value={bankName} onChange={(e) => setBankName(e.target.value)} required />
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
            type="date"
            value={stmtDate}
            onChange={(e) => setStmtDate(e.target.value)}
            required
          />
        </label>
        <label>
          {t('finance.bank.opening')}
          <Input
            className="num"
            type="number"
            step="any"
            value={stmtOpening}
            onChange={(e) => setStmtOpening(e.target.value)}
          />
        </label>
        <label>
          {t('finance.bank.closing')}
          <Input
            className="num"
            type="number"
            step="any"
            value={stmtClosing}
            onChange={(e) => setStmtClosing(e.target.value)}
          />
        </label>
        <label>
          {t('finance.bank.lineAmount')}
          <Input
            className="num"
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
          <Input value={stmtLineMemo} onChange={(e) => setStmtLineMemo(e.target.value)} />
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
              const bank = bankAccounts.find((row) => row.id === statement.bankAccountId);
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
        busy={pageBusy}
        onChange={onLoadStatementsPage}
      />
      {selectedStatement
        ? (() => {
            const statement = selectedStatement;
            const selectedSuggestionCount = suggestions.filter(
              (row) => selectedSuggestionLines[row.lineId] === true,
            ).length;
            return (
              <div className="grid gap-3">
                <h3 className="m-0 text-sm font-medium">
                  {t('finance.bank.matchingTitle', {
                    date: statement.statementDate,
                    count: statement.lines.length,
                  })}
                </h3>
                {statement.status === 'DRAFT' ? (
                  <>
                    <div className="form-actions items-end">
                      <label className="grid gap-2.5">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.windowDays')}
                        </span>
                        <Input
                          type="number"
                          className="max-w-28"
                          min="0"
                          max="365"
                          step="1"
                          value={suggestionWindowDays}
                          onChange={(e) => setSuggestionWindowDays(e.target.value)}
                        />
                      </label>
                      <label className="grid gap-2.5">
                        <span className="text-muted-foreground text-xs">
                          {t('finance.bank.feeTolerance')}
                        </span>
                        <Input
                          type="number"
                          className="num max-w-28"
                          min="0"
                          step="any"
                          value={suggestionFeeTolerance}
                          onChange={(e) => setSuggestionFeeTolerance(e.target.value)}
                        />
                      </label>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `suggest-${statement.id}`}
                        onClick={() => void onRefreshSuggestions(statement)}
                      >
                        {t('finance.bank.suggestMatches')}
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          selectedSuggestionCount === 0 ||
                          busyId === `confirm-suggest-${statement.id}`
                        }
                        onClick={() => void onConfirmSuggestions(statement)}
                      >
                        {t('finance.bank.confirmSelectedSuggestions')}
                        {suggestions.length > 0
                          ? ` (${selectedSuggestionCount}/${suggestions.length})`
                          : ''}
                      </Button>
                    </div>
                    <p className="status-msg m-0 text-xs">
                      {t('finance.bank.windowHint')} {t('finance.bank.suggestionRulesHint')}
                    </p>
                  </>
                ) : null}
                {statement.status === 'DRAFT' ? (
                  <div className="grid gap-2 border-t pt-3">
                    <p className="status-msg m-0 text-xs">{t('finance.bank.csvFormatsHint')}</p>
                    <label className="grid gap-2.5">
                      <span className="text-muted-foreground text-xs">
                        {t('finance.bank.csvFormat')}
                      </span>
                      <NativeSelect
                        value={importCsvFormat}
                        onChange={(e) =>
                          setImportCsvFormat(e.target.value as BankStatementImportFormat)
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
                      <Textarea
                        className="min-h-24 font-mono text-xs"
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
                {statement.lines.map((line) => {
                  const suggestion = suggestions.find((row) => row.lineId === line.id);
                  return (
                    <div key={line.id} className="form-grid items-end border-t pt-3">
                      <div>
                        <div className="text-muted-foreground text-xs">
                          {t('finance.bank.txnLine')}
                        </div>
                        <div>
                          {line.txnDate} · {line.amount}
                          {line.memo ? ` · ${line.memo}` : ''}
                        </div>
                        <div className="text-muted-foreground text-xs">
                          {line.matchedJournalLineId
                            ? t('finance.bank.matchedShort', {
                                id: line.matchedJournalLineId.slice(0, 8),
                              })
                            : suggestion
                              ? t('finance.bank.suggestedBadge', {
                                  days: suggestion.dayDelta,
                                  kind: t(
                                    suggestion.kind === 'UNDER'
                                      ? 'finance.bank.suggestionKind.UNDER'
                                      : suggestion.kind === 'OVER'
                                        ? 'finance.bank.suggestionKind.OVER'
                                        : 'finance.bank.suggestionKind.EXACT',
                                  ),
                                  fee:
                                    suggestion.kind === 'EXACT'
                                      ? ''
                                      : t('finance.bank.suggestionFeeDelta', {
                                          feeDelta: suggestion.feeDelta,
                                        }),
                                })
                              : t('finance.bank.unmatched')}
                        </div>
                        {suggestion &&
                        statement.status === 'DRAFT' &&
                        !line.matchedJournalLineId ? (
                          <label className="mt-1 flex items-center gap-2 text-xs">
                            <Checkbox
                              checked={selectedSuggestionLines[line.id] === true}
                              onCheckedChange={(checked) =>
                                setSelectedSuggestionLines((prev) => ({
                                  ...prev,
                                  [line.id]: checked === true,
                                }))
                              }
                            />
                            {t('finance.bank.acceptSuggestion')}
                          </label>
                        ) : null}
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
                              <NativeSelectOption value="">
                                {t('finance.bank.selectLine')}
                              </NativeSelectOption>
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
                            <Input
                              className="num"
                              type="number"
                              step="any"
                              value={matchAmountByLine[line.id] ?? ''}
                              onChange={(e) =>
                                setMatchAmountByLine((prev) => ({
                                  ...prev,
                                  [line.id]: e.target.value,
                                }))
                              }
                              placeholder={t('finance.bank.matchAmountPlaceholder', {
                                amount: line.amount,
                              })}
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
                  );
                })}
              </div>
            );
          })()
        : null}
    </div>
  );
}
