'use client';

import {
  useEffect,
  useMemo,
  useState,
  type SubmitEvent,
} from 'react';
import {
  Button,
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
import type { GlAccountDto, GlJournalDto, PageMeta } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { StatusBadge } from '../../components/status-badge';
import { glJournalApi } from '../../lib/api';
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

type GlJournalsPanelProps = {
  liveAccounts: GlAccountDto[];
  journals: GlJournalDto[];
  journalPage: number;
  journalMeta: PageMeta | null;
  pageBusy: boolean;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadJournalsPage: (page: number) => void;
};

export function GlJournalsPanel({
  liveAccounts,
  journals,
  journalPage,
  journalMeta,
  pageBusy,
  onRefresh,
  onMessage,
  onError,
  onLoadJournalsPage,
}: GlJournalsPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [journalEntryDate, setJournalEntryDate] = useState(todayIsoDate());
  const [journalMemo, setJournalMemo] = useState('');
  const [editingJournalId, setEditingJournalId] = useState<string | null>(null);
  const [journalLines, setJournalLines] = useState<JournalDraftLine[]>([
    emptyJournalDraftLine(),
    emptyJournalDraftLine(),
  ]);

  const postableAccounts = useMemo(
    () => liveAccounts.filter((row) => row.isPostable),
    [liveAccounts],
  );

  useEffect(() => {
    setJournalLines((prev) => {
      if (prev.some((line) => line.accountId)) return prev;
      const first = postableAccounts[0]?.id ?? '';
      const second =
        postableAccounts.find((row) => row.id !== first)?.id ?? first;
      return [emptyJournalDraftLine(first), emptyJournalDraftLine(second)];
    });
  }, [postableAccounts]);

  async function onCreateJournal(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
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
      onError(t('finance.journals.needTwoLines'));
      return;
    }
    const debitSum = lines.reduce((sum, line) => sum + line.debit, 0);
    const creditSum = lines.reduce((sum, line) => sum + line.credit, 0);
    if (Math.abs(debitSum - creditSum) > 0.0001) {
      onError(
        t('finance.journals.unbalanced', { debit: debitSum, credit: creditSum }),
      );
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(journalEntryDate)) {
      onError(t('finance.journals.dateInvalid'));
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
        onMessage(t('finance.journals.updated', { number: updated.number }));
        setEditingJournalId(null);
      } else {
        const created = await glJournalApi.create(payload);
        onMessage(
          t('finance.journals.createdDraft', { number: created.number }),
        );
      }
      setJournalMemo('');
      setJournalEntryDate(todayIsoDate());
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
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
    onError(null);
    onMessage(null);
    try {
      const submitted = await glJournalApi.submit(journal.id);
      onMessage(t('finance.journals.submitted', { number: submitted.number }));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteJournal(journal: GlJournalDto) {
    if (
      !window.confirm(
        t('finance.journals.confirmDelete', { number: journal.number }),
      )
    ) {
      return;
    }
    setBusyId(`del-${journal.id}`);
    onError(null);
    onMessage(null);
    try {
      await glJournalApi.delete(journal.id);
      if (editingJournalId === journal.id) setEditingJournalId(null);
      onMessage(t('finance.journals.deleted', { number: journal.number }));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onReverseJournal(journal: GlJournalDto) {
    if (
      !window.confirm(
        t('finance.journals.confirmReverse', { number: journal.number }),
      )
    ) {
      return;
    }
    setBusyId(`rev-${journal.id}`);
    onError(null);
    onMessage(null);
    try {
      const reversing = await glJournalApi.reverse(journal.id);
      onMessage(t('finance.journals.reversed', { number: reversing.number }));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('finance.journals.title')}</h2>
      <p className="status-msg mt-0">{t('finance.journals.lede')}</p>
      <form className="form-grid mb-4" onSubmit={(e) => void onCreateJournal(e)}>
        <label>
          {t('finance.journals.entryDate')}
          <Input
            type="date"
            value={journalEntryDate}
            onChange={(e) => setJournalEntryDate(e.target.value)}
            required
          />
        </label>
        <label className="col-span-full">
          {t('finance.journals.memo')}
          <Input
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
                        i === index
                          ? { ...row, accountId: e.target.value }
                          : row,
                      ),
                    )
                  }
                >
                  <NativeSelectOption value="">
                    {t('finance.selectAccount')}
                  </NativeSelectOption>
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
                      className="num"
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
                      className="num"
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
                      className="num"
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
                      className="num"
                      type="number"
                      min="0"
                      step="any"
                      value={line.debit}
                      onChange={(e) =>
                        setJournalLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? { ...row, debit: e.target.value, credit: '' }
                              : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    {t('finance.journals.credit')}
                    <Input
                      className="num"
                      type="number"
                      min="0"
                      step="any"
                      value={line.credit}
                      onChange={(e) =>
                        setJournalLines((prev) =>
                          prev.map((row, i) =>
                            i === index
                              ? { ...row, credit: e.target.value, debit: '' }
                              : row,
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
                emptyJournalDraftLine(postableAccounts[0]?.id ?? ''),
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
            {editingJournalId
              ? t('finance.journals.saveDraft')
              : t('finance.journals.createDraft')}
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
      {journals.length === 0 ? (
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
              <TableHead className="num">
                {t('finance.journals.credit')}
              </TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {journals.map((journal) => {
              const debit = journal.lines.reduce(
                (sum, line) => sum + Number(line.debit),
                0,
              );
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
                      ? t('finance.journals.sourceReversal', {
                          id: journal.reversesJournalId.slice(0, 8),
                        })
                      : journal.sourceType
                        ? `${journal.sourceType}:${(journal.sourceId ?? '').slice(0, 8)}`
                        : t('finance.journals.sourceManual')}
                  </TableCell>
                  <TableCell>{journal.memo || '—'}</TableCell>
                  <TableCell className="num">{formatMoney(debit)}</TableCell>
                  <TableCell className="num">{formatMoney(credit)}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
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
                      ) : journal.status === 'POSTED' &&
                        !journal.reversesJournalId ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busyId === `rev-${journal.id}`}
                          onClick={() => void onReverseJournal(journal)}
                        >
                          {t('finance.journals.reverse')}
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
        page={journalPage}
        totalPages={journalMeta?.totalPages ?? 1}
        total={journalMeta?.total ?? journals.length}
        busy={pageBusy}
        onChange={onLoadJournalsPage}
      />
    </div>
  );
}
