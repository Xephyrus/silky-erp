'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import { EmployeeStatus } from '@silky/common';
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
} from '@silky/ui';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  EmployeeDto,
  PageMeta,
  ShiftAttendanceKind,
  ShiftAttendanceReportRowDto,
  ShiftRosterEntryDto,
  WorkShiftDto,
} from '@silky/contracts';
import { employeeApi, shiftRosterApi, workShiftApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  SHIFT_KIND_KEYS,
  SHIFT_SOURCE_KEYS,
  WorkdayMaskPicker,
  todayIsoDate,
} from './hr-constants';
import { HrHolidaysPanel } from './hr-holidays-panel';

export function HrShiftsSection() {
  const t = useT();
  const shiftKindLabel = useCallback((kind: ShiftAttendanceKind) => t(SHIFT_KIND_KEYS[kind]), [t]);

  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [workShifts, setWorkShifts] = useState<WorkShiftDto[]>([]);
  const [liveWorkShifts, setLiveWorkShifts] = useState<WorkShiftDto[]>([]);
  const [workShiftPage, setWorkShiftPage] = useState(1);
  const [workShiftMeta, setWorkShiftMeta] = useState<PageMeta | null>(null);
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [shiftCode, setShiftCode] = useState('');
  const [shiftName, setShiftName] = useState('');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('18:00');
  const [shiftBreak, setShiftBreak] = useState('60');
  const [shiftLateGrace, setShiftLateGrace] = useState('0');
  const [shiftEarlyGrace, setShiftEarlyGrace] = useState('0');
  const [shiftWeekdays, setShiftWeekdays] = useState('31');
  const [shiftActive, setShiftActive] = useState(true);
  const [shiftDeductAnomalies, setShiftDeductAnomalies] = useState(false);
  const [shiftRuleEffectiveFrom, setShiftRuleEffectiveFrom] = useState('');
  const [shiftReportFrom, setShiftReportFrom] = useState(() => todayIsoDate());
  const [shiftReportTo, setShiftReportTo] = useState(() => todayIsoDate());
  const [shiftReportEmployeeId, setShiftReportEmployeeId] = useState('');
  const [shiftReportRows, setShiftReportRows] = useState<ShiftAttendanceReportRowDto[]>([]);
  const [rosterFrom, setRosterFrom] = useState(() => todayIsoDate());
  const [rosterTo, setRosterTo] = useState(() => todayIsoDate());
  const [rosterEmployeeId, setRosterEmployeeId] = useState('');
  const [rosterWorkDate, setRosterWorkDate] = useState(() => todayIsoDate());
  const [rosterShiftId, setRosterShiftId] = useState('');
  const [rosterEntries, setRosterEntries] = useState<ShiftRosterEntryDto[]>([]);

  const employeeMap = useMemo(
    () => new Map(liveEmployees.map((row) => [row.id, row])),
    [liveEmployees],
  );
  const activeEmployees = useMemo(
    () => liveEmployees.filter((row) => row.status === EmployeeStatus.ACTIVE),
    [liveEmployees],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextLiveEmployees, pagedShifts, liveShiftPage] = await Promise.all([
        employeeApi.list({ page: 1, pageSize: 100 }),
        workShiftApi.list({ page: 1, pageSize: 20 }).catch(() => ({
          items: [] as WorkShiftDto[],
          meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
        })),
        workShiftApi.list({ page: 1, pageSize: 100 }).catch(() => ({
          items: [] as WorkShiftDto[],
          meta: { page: 1, pageSize: 100, total: 0, totalPages: 1 },
        })),
      ]);
      setLiveEmployees(nextLiveEmployees.items);
      setWorkShifts(pagedShifts.items);
      setWorkShiftPage(1);
      setWorkShiftMeta(pagedShifts.meta);
      setLiveWorkShifts(liveShiftPage.items);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  async function loadWorkShiftsPage(page: number) {
    setPageBusy('work-shifts');
    setError(null);
    try {
      const paged = await workShiftApi.list({ page, pageSize: 20 });
      setWorkShifts(paged.items);
      setWorkShiftPage(page);
      setWorkShiftMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function resetShiftForm() {
    setEditingShiftId(null);
    setShiftCode('');
    setShiftName('');
    setShiftStart('09:00');
    setShiftEnd('18:00');
    setShiftBreak('60');
    setShiftLateGrace('0');
    setShiftEarlyGrace('0');
    setShiftWeekdays('31');
    setShiftActive(true);
    setShiftDeductAnomalies(false);
    setShiftRuleEffectiveFrom('');
  }

  function startEditShift(row: WorkShiftDto) {
    setEditingShiftId(row.id);
    setShiftCode(row.code);
    setShiftName(row.name);
    setShiftStart(row.startTime);
    setShiftEnd(row.endTime);
    setShiftBreak(String(row.breakMinutes));
    setShiftLateGrace(String(row.lateGraceMinutes));
    setShiftEarlyGrace(String(row.earlyLeaveGraceMinutes));
    setShiftWeekdays(String(row.workWeekdays));
    setShiftActive(row.isActive);
    setShiftDeductAnomalies(row.payrollDeductAnomalies === true);
    setShiftRuleEffectiveFrom('');
  }

  async function onSubmitShift(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!shiftCode.trim() || !shiftStart.trim() || !shiftEnd.trim()) {
      setError(t('hr.shift.codeTimeRequired'));
      return;
    }
    const breakMinutes = Number(shiftBreak || '0');
    const lateGraceMinutes = Number(shiftLateGrace || '0');
    const earlyLeaveGraceMinutes = Number(shiftEarlyGrace || '0');
    const workWeekdays = Number(shiftWeekdays || '31');
    if (
      ![breakMinutes, lateGraceMinutes, earlyLeaveGraceMinutes, workWeekdays].every(
        (n) => Number.isInteger(n) && n >= 0,
      ) ||
      workWeekdays > 127
    ) {
      setError(t('hr.shift.invalidWeekdays'));
      return;
    }
    setBusyId(editingShiftId ? `shift-edit-${editingShiftId}` : 'create-shift');
    try {
      const body = {
        code: shiftCode.trim(),
        name: shiftName.trim() || shiftCode.trim(),
        startTime: shiftStart.trim(),
        endTime: shiftEnd.trim(),
        breakMinutes,
        lateGraceMinutes,
        earlyLeaveGraceMinutes,
        workWeekdays,
        isActive: shiftActive,
        payrollDeductAnomalies: shiftDeductAnomalies,
      };
      if (editingShiftId) {
        const updated = await workShiftApi.update(editingShiftId, {
          ...body,
          ruleEffectiveFrom: shiftRuleEffectiveFrom.trim() || undefined,
        });
        setMessage(t('hr.shift.updated', { code: updated.code }));
      } else {
        const created = await workShiftApi.create(body);
        setMessage(t('hr.shift.created', { code: created.code }));
      }
      resetShiftForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteShift(row: WorkShiftDto) {
    if (!window.confirm(t('hr.shift.confirmDelete', { code: row.code }))) return;
    setBusyId(`shift-del-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await workShiftApi.delete(row.id);
      setMessage(t('hr.shift.deleted'));
      if (editingShiftId === row.id) resetShiftForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onQueryShiftReport(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!shiftReportFrom || !shiftReportTo) {
      setError(t('hr.shift.reportRangeRequired'));
      return;
    }
    setBusyId('shift-report');
    try {
      const rows = await workShiftApi.report({
        from: shiftReportFrom,
        to: shiftReportTo,
        employeeId: shiftReportEmployeeId || undefined,
      });
      setShiftReportRows(rows);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadRoster(event?: SubmitEvent) {
    event?.preventDefault();
    setError(null);
    setMessage(null);
    if (!rosterFrom || !rosterTo) {
      setError(t('hr.roster.rangeRequired'));
      return;
    }
    setBusyId('roster-load');
    try {
      const rows = await shiftRosterApi.list({
        from: rosterFrom,
        to: rosterTo,
        employeeId: rosterEmployeeId || undefined,
      });
      setRosterEntries(rows);
      setMessage(t('hr.roster.loaded', { count: rows.length }));
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onSaveRosterDay(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!rosterEmployeeId || !rosterWorkDate) {
      setError(t('hr.roster.employeeDateRequired'));
      return;
    }
    setBusyId('roster-save');
    try {
      await shiftRosterApi.upsert({
        entries: [
          {
            employeeId: rosterEmployeeId,
            workDate: rosterWorkDate,
            shiftId: rosterShiftId.trim() ? rosterShiftId : null,
          },
        ],
      });
      setMessage(t('hr.roster.saved'));
      await onLoadRoster();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onClearRoster() {
    if (!rosterFrom || !rosterTo) {
      setError(t('hr.roster.rangeRequired'));
      return;
    }
    if (!window.confirm(t('hr.roster.confirmClear'))) return;
    setError(null);
    setMessage(null);
    setBusyId('roster-clear');
    try {
      const result = await shiftRosterApi.clear({
        from: rosterFrom,
        to: rosterTo,
        employeeId: rosterEmployeeId || undefined,
      });
      setMessage(t('hr.roster.cleared', { deleted: result.deleted }));
      await onLoadRoster();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div>
        <StatusBanner error={error} message={message} loading={t('hr.loading')} />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>
      <StatusBanner message={message} error={error} loading={loading ? t('hr.loading') : null} />
      <div className="panel">
        <h2>{t('hr.shift.title')}</h2>
        <p className="status-msg mt-0">{t('hr.shift.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onSubmitShift(e)}>
          <label>
            {t('hr.shift.code')}
            <Input value={shiftCode} onChange={(e) => setShiftCode(e.target.value)} required />
          </label>
          <label>
            {t('hr.shift.name')}
            <Input value={shiftName} onChange={(e) => setShiftName(e.target.value)} />
          </label>
          <label>
            {t('hr.shift.startTime')}
            <Input
              className="mono"
              value={shiftStart}
              onChange={(e) => setShiftStart(e.target.value)}
              placeholder="09:00"
              required
            />
          </label>
          <label>
            {t('hr.shift.endTime')}
            <Input
              className="mono"
              value={shiftEnd}
              onChange={(e) => setShiftEnd(e.target.value)}
              placeholder="18:00"
              required
            />
          </label>
          <label>
            {t('hr.shift.breakMinutes')}
            <Input
              className="num"
              type="number"
              min="0"
              step="1"
              value={shiftBreak}
              onChange={(e) => setShiftBreak(e.target.value)}
            />
          </label>
          <label>
            {t('hr.shift.lateGrace')}
            <Input
              className="num"
              type="number"
              min="0"
              step="1"
              value={shiftLateGrace}
              onChange={(e) => setShiftLateGrace(e.target.value)}
            />
          </label>
          <label>
            {t('hr.shift.earlyGrace')}
            <Input
              className="num"
              type="number"
              min="0"
              step="1"
              value={shiftEarlyGrace}
              onChange={(e) => setShiftEarlyGrace(e.target.value)}
            />
          </label>
          <label className="flex h-9 items-center gap-2">
            <Checkbox checked={shiftActive} onCheckedChange={(v) => setShiftActive(v === true)} />
            {t('hr.shift.active')}
          </label>
          <label className="flex h-9 items-center gap-2">
            <Checkbox
              checked={shiftDeductAnomalies}
              onCheckedChange={(v) => {
                if (v === true) {
                  if (!window.confirm(t('hr.shift.deductEnableConfirm'))) {
                    return;
                  }
                  setShiftDeductAnomalies(true);
                } else {
                  setShiftDeductAnomalies(false);
                }
              }}
            />
            {t('hr.shift.payrollDeductAnomalies')}
          </label>
          {shiftDeductAnomalies ? (
            <p className="status-msg mt-0 w-full">{t('hr.shift.deductEnabledHint')}</p>
          ) : null}
          {editingShiftId ? (
            <>
              <label>
                {t('hr.shift.ruleEffectiveFrom')}
                <Input
                  type="date"
                  value={shiftRuleEffectiveFrom}
                  onChange={(e) => setShiftRuleEffectiveFrom(e.target.value)}
                />
              </label>
              <p className="status-msg mt-0 w-full">{t('hr.shift.ruleEffectiveHint')}</p>
            </>
          ) : null}
          <div className="form-actions">
            <Button
              type="submit"
              disabled={
                busyId === 'create-shift' ||
                Boolean(editingShiftId && busyId === `shift-edit-${editingShiftId}`)
              }
            >
              {t('hr.shift.save')}
            </Button>
            {editingShiftId ? (
              <Button type="button" variant="secondary" onClick={resetShiftForm}>
                {t('common.cancel')}
              </Button>
            ) : null}
          </div>
          <WorkdayMaskPicker
            mask={Number(shiftWeekdays)}
            onChange={(mask) => setShiftWeekdays(String(mask))}
          />
        </form>
        {workShifts.length === 0 ? (
          <p className="status-msg">{t('hr.shift.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.shift.code')}</TableHead>
                <TableHead>{t('hr.shift.name')}</TableHead>
                <TableHead>{t('hr.shift.startTime')}</TableHead>
                <TableHead>{t('hr.shift.endTime')}</TableHead>
                <TableHead className="num">{t('hr.shift.lateGrace')}</TableHead>
                <TableHead>{t('hr.shift.payrollDeductAnomaliesShort')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workShifts.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell className="mono">{row.startTime}</TableCell>
                  <TableCell className="mono">{row.endTime}</TableCell>
                  <TableCell className="num">{row.lateGraceMinutes}</TableCell>
                  <TableCell>
                    {row.payrollDeductAnomalies !== false ? t('common.yes') : t('common.no')}
                  </TableCell>
                  <TableCell>{row.isActive ? t('common.active') : t('common.inactive')}</TableCell>
                  <TableCell>
                    <div className="flex gap-2">
                      <Button type="button" variant="secondary" onClick={() => startEditShift(row)}>
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `shift-del-${row.id}`}
                        onClick={() => void onDeleteShift(row)}
                      >
                        {t('common.delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={workShiftPage}
          totalPages={workShiftMeta?.totalPages ?? 1}
          total={workShiftMeta?.total ?? workShifts.length}
          busy={pageBusy === 'work-shifts'}
          onChange={(page) => void loadWorkShiftsPage(page)}
        />
      </div>

      <HrHolidaysPanel />

      <div className="panel">
        <h2>{t('hr.roster.title')}</h2>
        <p className="status-msg mt-0">{t('hr.roster.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onLoadRoster(e)}>
          <label>
            {t('common.from')}
            <Input
              type="date"
              value={rosterFrom}
              onChange={(e) => setRosterFrom(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.to')}
            <Input
              type="date"
              value={rosterTo}
              onChange={(e) => setRosterTo(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.filterEmployee')}
            <NativeSelect
              className="w-full"
              value={rosterEmployeeId}
              onChange={(e) => setRosterEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'roster-load'}>
              {t('hr.roster.load')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busyId === 'roster-clear'}
              onClick={() => void onClearRoster()}
            >
              {t('hr.roster.clear')}
            </Button>
          </div>
        </form>
        <form className="form-grid mb-4" onSubmit={(e) => void onSaveRosterDay(e)}>
          <label>
            {t('common.employee')}
            <NativeSelect
              className="w-full"
              value={rosterEmployeeId}
              onChange={(e) => setRosterEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('common.employee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.workDate')}
            <Input
              type="date"
              value={rosterWorkDate}
              onChange={(e) => setRosterWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.shift.code')}
            <NativeSelect
              className="w-full"
              value={rosterShiftId}
              onChange={(e) => setRosterShiftId(e.target.value)}
            >
              <NativeSelectOption value="">{t('hr.roster.restDay')}</NativeSelectOption>
              {liveWorkShifts
                .filter((s) => s.isActive)
                .map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'roster-save'}>
              {t('hr.roster.saveDay')}
            </Button>
          </div>
        </form>
        {rosterEntries.length === 0 ? (
          <p className="status-msg">{t('hr.roster.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.shift.code')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rosterEntries.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">
                      {row.shiftId == null
                        ? t('hr.roster.restDay')
                        : (row.shiftCode ?? row.shiftId.slice(0, 8))}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.shift.reportTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.shift.reportLede')}</p>
        <p className="status-msg mt-0">{t('hr.shift.anomalyRulesHint')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onQueryShiftReport(e)}>
          <label>
            {t('common.from')}
            <Input
              type="date"
              value={shiftReportFrom}
              onChange={(e) => setShiftReportFrom(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.to')}
            <Input
              type="date"
              value={shiftReportTo}
              onChange={(e) => setShiftReportTo(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.filterEmployee')}
            <NativeSelect
              className="w-full"
              value={shiftReportEmployeeId}
              onChange={(e) => setShiftReportEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'shift-report'}>
              {t('hr.shift.reportQuery')}
            </Button>
          </div>
        </form>
        {shiftReportRows.length === 0 ? (
          <p className="status-msg">{t('hr.shift.reportEmpty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.shift.code')}</TableHead>
                <TableHead>{t('hr.roster.source')}</TableHead>
                <TableHead>{t('hr.shift.kind')}</TableHead>
                <TableHead>{t('hr.shift.firstPunch')}</TableHead>
                <TableHead>{t('hr.shift.lastPunch')}</TableHead>
                <TableHead className="num">{t('hr.shift.lateMinutes')}</TableHead>
                <TableHead className="num">{t('hr.shift.earlyMinutes')}</TableHead>
                <TableHead className="num">{t('hr.shift.workedMinutes')}</TableHead>
                <TableHead className="num">{t('hr.shift.expectedMinutes')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shiftReportRows.map((row) => (
                <TableRow key={`${row.employeeId}-${row.workDate}`}>
                  <TableCell className="mono">{row.workDate}</TableCell>
                  <TableCell>
                    {row.employeeCode} · {row.employeeName}
                  </TableCell>
                  <TableCell className="mono">{row.shiftCode ?? '—'}</TableCell>
                  <TableCell>{t(SHIFT_SOURCE_KEYS[row.source ?? 'DEFAULT'])}</TableCell>
                  <TableCell>{shiftKindLabel(row.kind)}</TableCell>
                  <TableCell className="mono">{row.firstPunchAt ?? '—'}</TableCell>
                  <TableCell className="mono">{row.lastPunchAt ?? '—'}</TableCell>
                  <TableCell className="num">{row.lateMinutes}</TableCell>
                  <TableCell className="num">{row.earlyLeaveMinutes}</TableCell>
                  <TableCell className="num">{row.workedMinutes}</TableCell>
                  <TableCell className="num">{row.expectedMinutes}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
