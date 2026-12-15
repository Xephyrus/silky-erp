'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SubmitEvent,
} from 'react';
import {
  EmployeeStatus,
  LeaveAccrualMode,
  LeaveRequestStatus,
  LeaveType,
  OvertimeRequestStatus,
} from '@silky/common';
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
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  EmployeeDto,
  LeaveBalanceDto,
  LeavePolicyDto,
  LeaveRequestDto,
  OvertimeRequestDto,
  PageMeta,
} from '@silky/contracts';
import {
  employeeApi,
  leaveBalanceApi,
  leavePolicyApi,
  leaveRequestApi,
  overtimeRequestApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  ACCRUAL_MODE_KEYS,
  LEAVE_TYPE_KEYS,
  LEAVE_TYPES,
  POLICY_LEAVE_TYPES,
  currentYearMonth,
  todayIsoDate,
} from './hr-constants';

export function HrLeaveSection() {
  const t = useT();
  const leaveTypeLabel = useCallback((type: LeaveType) => t(LEAVE_TYPE_KEYS[type]), [t]);
  const accrualModeLabel = useCallback((mode: LeaveAccrualMode) => t(ACCRUAL_MODE_KEYS[mode]), [t]);

  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestDto[]>([]);
  const [leavePage, setLeavePage] = useState(1);
  const [leaveMeta, setLeaveMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [leavePolicies, setLeavePolicies] = useState<LeavePolicyDto[]>([]);
  const [leavePolicyPage, setLeavePolicyPage] = useState(1);
  const [leavePolicyMeta, setLeavePolicyMeta] = useState<PageMeta | null>(null);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceDto[]>([]);
  const [overtimeRequests, setOvertimeRequests] = useState<OvertimeRequestDto[]>([]);
  const [otPage, setOtPage] = useState(1);
  const [otMeta, setOtMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [leaveEmployeeId, setLeaveEmployeeId] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>(LeaveType.ANNUAL);
  const [leaveStart, setLeaveStart] = useState(() => todayIsoDate());
  const [leaveEnd, setLeaveEnd] = useState(() => todayIsoDate());
  const [leaveDays, setLeaveDays] = useState('1');
  const [leaveReason, setLeaveReason] = useState('');

  const [policyType, setPolicyType] = useState<LeaveType>(LeaveType.ANNUAL);
  const [policyDays, setPolicyDays] = useState('10');
  const [policyAccrualMode, setPolicyAccrualMode] = useState<LeaveAccrualMode>(
    LeaveAccrualMode.FULL,
  );
  const [policyCarryoverMax, setPolicyCarryoverMax] = useState('0');
  const [balanceEmployeeId, setBalanceEmployeeId] = useState('');
  const [balanceYear, setBalanceYear] = useState(String(new Date().getFullYear()));
  const [balanceYearDraft, setBalanceYearDraft] = useState(String(new Date().getFullYear()));
  const [accrueMonth, setAccrueMonth] = useState(String(currentYearMonth().month));

  const [otEmployeeId, setOtEmployeeId] = useState('');
  const [otWorkDate, setOtWorkDate] = useState(() => todayIsoDate());
  const [otHours, setOtHours] = useState('2');
  const [otReason, setOtReason] = useState('');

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
      const [nextLiveEmployees, pagedLeave, pagedPolicies, pagedOt] = await Promise.all([
        employeeApi.list({ page: 1, pageSize: 100 }),
        leaveRequestApi.list({ page: 1, pageSize: 30 }),
        leavePolicyApi.list({ page: 1, pageSize: 20 }),
        overtimeRequestApi.list({ page: 1, pageSize: 30 }),
      ]);
      setLiveEmployees(nextLiveEmployees.items);
      setLeaveRequests(pagedLeave.items);
      setLeavePage(1);
      setLeaveMeta(pagedLeave.meta);
      setLeavePolicies(pagedPolicies.items);
      setLeavePolicyPage(1);
      setLeavePolicyMeta(pagedPolicies.meta);
      setOvertimeRequests(pagedOt.items);
      setOtPage(1);
      setOtMeta(pagedOt.meta);
      const firstActive =
        nextLiveEmployees.items.find((row) => row.status === EmployeeStatus.ACTIVE)?.id || '';
      setLeaveEmployeeId((value) => value || firstActive);
      setBalanceEmployeeId((value) => value || firstActive);
      setOtEmployeeId((value) => value || firstActive);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [t]);

  async function loadLeavePoliciesPage(page: number) {
    setPageBusy('leave-policies');
    setError(null);
    try {
      const paged = await leavePolicyApi.list({ page, pageSize: 20 });
      setLeavePolicies(paged.items);
      setLeavePolicyPage(page);
      setLeavePolicyMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadLeavePage(page: number) {
    setPageBusy('leave');
    setError(null);
    try {
      const paged = await leaveRequestApi.list({ page, pageSize: 30 });
      setLeaveRequests(paged.items);
      setLeavePage(page);
      setLeaveMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  async function loadOvertimePage(page: number) {
    setPageBusy('overtime');
    setError(null);
    try {
      const paged = await overtimeRequestApi.list({ page, pageSize: 30 });
      setOvertimeRequests(paged.items);
      setOtPage(page);
      setOtMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  const refreshBalances = useCallback(async () => {
    const emp =
      balanceEmployeeId ||
      liveEmployees.find((row) => row.status === EmployeeStatus.ACTIVE)?.id ||
      '';
    if (!emp) {
      setLeaveBalances([]);
      return;
    }
    const yearNum = Number(balanceYear) || new Date().getFullYear();
    try {
      const paged = await leaveBalanceApi.list({
        employeeId: emp,
        year: yearNum,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }, [balanceEmployeeId, balanceYear, liveEmployees, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refreshBalances();
  }, [refreshBalances]);

  async function onCreateLeave(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!leaveEmployeeId || !leaveStart || !leaveEnd) {
      setError(t('hr.leaveEmployeeDatesRequired'));
      return;
    }
    const days = Number(leaveDays);
    if (!Number.isFinite(days) || days <= 0) {
      setError(t('hr.leaveDaysPositive'));
      return;
    }
    setBusyId('create-leave');
    try {
      const created = await leaveRequestApi.create({
        employeeId: leaveEmployeeId,
        leaveType,
        startDate: leaveStart,
        endDate: leaveEnd,
        days,
        reason: leaveReason.trim() || undefined,
      });
      setMessage(t('hr.leaveCreated', { number: created.number }));
      setLeaveReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreatePolicy(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const days = Number(policyDays);
    if (!Number.isFinite(days) || days <= 0) {
      setError(t('hr.annualDaysPositive'));
      return;
    }
    const carry = Number(policyCarryoverMax);
    if (!Number.isFinite(carry) || carry < 0) {
      setError(t('hr.annualDaysPositive'));
      return;
    }
    setBusyId('create-policy');
    try {
      const created = await leavePolicyApi.create({
        leaveType: policyType,
        annualDays: days,
        accrualMode: policyAccrualMode,
        carryoverMaxDays: carry,
      });
      setMessage(
        t('hr.policySaved', {
          type: leaveTypeLabel(created.leaveType),
          days: created.annualDays,
          mode: accrualModeLabel(created.accrualMode),
          carry: created.carryoverMaxDays,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeletePolicy(row: LeavePolicyDto) {
    if (!window.confirm(t('hr.confirmDeletePolicy', { type: leaveTypeLabel(row.leaveType) }))) {
      return;
    }
    setBusyId(`del-policy-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await leavePolicyApi.delete(row.id);
      setMessage(t('hr.policyDeleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadBalances() {
    if (!balanceEmployeeId) {
      setError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    const monthNum = Number(accrueMonth) || new Date().getMonth() + 1;
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError(t('hr.invalidYear'));
      return;
    }
    setBusyId('load-balances');
    setError(null);
    setMessage(null);
    try {
      await leaveBalanceApi.accrue({
        year: yearNum,
        month: monthNum,
        employeeId: balanceEmployeeId,
      });
      const paged = await leaveBalanceApi.list({
        employeeId: balanceEmployeeId,
        year: yearNum,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
      setMessage(
        t('hr.balancesLoaded', { year: yearNum, count: paged.items.length }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onAccrueBalances() {
    if (!balanceEmployeeId) {
      setError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    const monthNum = Number(accrueMonth);
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError(t('hr.invalidYear'));
      return;
    }
    if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
      setError(t('hr.invalidYear'));
      return;
    }
    setBusyId('accrue-balances');
    setError(null);
    setMessage(null);
    try {
      const result = await leaveBalanceApi.accrue({
        year: yearNum,
        month: monthNum,
        employeeId: balanceEmployeeId,
      });
      const paged = await leaveBalanceApi.list({
        employeeId: balanceEmployeeId,
        year: yearNum,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
      setMessage(
        t('hr.accrueDone', {
          year: result.year,
          month: result.month,
          updated: result.updated,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCarryoverBalances() {
    if (!balanceEmployeeId) {
      setError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError(t('hr.invalidYear'));
      return;
    }
    setBusyId('carryover-balances');
    setError(null);
    setMessage(null);
    try {
      const result = await leaveBalanceApi.carryover({
        fromYear: yearNum,
        employeeId: balanceEmployeeId,
      });
      const paged = await leaveBalanceApi.list({
        employeeId: balanceEmployeeId,
        year: result.toYear,
        page: 1,
        pageSize: 100,
      });
      setLeaveBalances(paged.items);
      setBalanceYear(String(result.toYear));
      setBalanceYearDraft(String(result.toYear));
      setMessage(
        t('hr.carryoverDone', {
          fromYear: result.fromYear,
          toYear: result.toYear,
          updated: result.updated,
        }),
      );
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runLeaveAction(
    row: LeaveRequestDto,
    action: 'submit' | 'approve' | 'reject' | 'cancel' | 'delete',
  ) {
    setBusyId(`${action}-leave-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('hr.confirmDeleteLeave', { number: row.number }))) {
          return;
        }
        await leaveRequestApi.delete(row.id);
        setMessage(t('hr.leaveDeleted', { number: row.number }));
      } else {
        const updated = await leaveRequestApi[action](row.id);
        setMessage(
          t('hr.statusChanged', {
            number: updated.number,
            status: updated.status,
          }),
        );
      }
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateOvertime(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!otEmployeeId || !otWorkDate) {
      setError(t('hr.otEmployeeDateRequired'));
      return;
    }
    const hours = Number(otHours);
    if (!Number.isFinite(hours) || hours <= 0) {
      setError(t('hr.otHoursPositive'));
      return;
    }
    setBusyId('create-ot');
    try {
      const created = await overtimeRequestApi.create({
        employeeId: otEmployeeId,
        workDate: otWorkDate,
        hours,
        reason: otReason.trim() || undefined,
      });
      setMessage(t('hr.otCreated', { number: created.number }));
      setOtReason('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runOtAction(
    row: OvertimeRequestDto,
    action: 'submit' | 'approve' | 'reject' | 'cancel' | 'delete',
  ) {
    setBusyId(`${action}-ot-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('hr.confirmDeleteOt', { number: row.number }))) {
          return;
        }
        await overtimeRequestApi.delete(row.id);
        setMessage(t('hr.otDeleted', { number: row.number }));
      } else {
        const updated = await overtimeRequestApi[action](row.id);
        setMessage(
          t('hr.statusChanged', {
            number: updated.number,
            status: updated.status,
          }),
        );
      }
      await refresh();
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
        <h2>{t('hr.balanceTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.balanceLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreatePolicy}>
          <label>
            {t('common.type')}
            <NativeSelect className="w-full"
              value={policyType}
              onChange={(e) => setPolicyType(e.target.value as LeaveType)}
            >
              {POLICY_LEAVE_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {leaveTypeLabel(type)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.annualDays')}
            <Input className="num"
              type="number"
              min="0.5"
              step="0.5"
              value={policyDays}
              onChange={(e) => setPolicyDays(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.accrualMode')}
            <NativeSelect className="w-full"
              value={policyAccrualMode}
              onChange={(e) => setPolicyAccrualMode(e.target.value as LeaveAccrualMode)}
            >
              {Object.values(LeaveAccrualMode).map((mode) => (
                <NativeSelectOption key={mode} value={mode}>
                  {accrualModeLabel(mode)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.carryoverMaxDays')}
            <Input className="num"
              type="number"
              min="0"
              step="0.5"
              value={policyCarryoverMax}
              onChange={(e) => setPolicyCarryoverMax(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-policy'}>
              {t('hr.savePolicy')}
            </Button>
          </div>
        </form>
        {leavePolicies.length === 0 ? (
          <p className="status-msg">{t('hr.emptyPolicies')}</p>
        ) : (
          <Table className="table mb-4">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead className="num">{t('hr.annualQuota')}</TableHead>
                <TableHead>{t('hr.accrualMode')}</TableHead>
                <TableHead className="num">{t('hr.carryoverMaxDays')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leavePolicies.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                  <TableCell className="num">{row.annualDays}</TableCell>
                  <TableCell>{accrualModeLabel(row.accrualMode)}</TableCell>
                  <TableCell className="num">{row.carryoverMaxDays}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busyId === `del-policy-${row.id}`}
                      onClick={() => void onDeletePolicy(row)}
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
          page={leavePolicyPage}
          totalPages={leavePolicyMeta?.totalPages ?? 1}
          total={leavePolicyMeta?.total ?? leavePolicies.length}
          busy={pageBusy === 'leave-policies'}
          onChange={(page) => void loadLeavePoliciesPage(page)}
        />
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadBalances();
          }}
        >
          <label>
            {t('common.employee')}
            <NativeSelect className="w-full"
              value={balanceEmployeeId}
              onChange={(e) => setBalanceEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.selectEmployee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.year')}
            <Input className="num"
              type="number"
              min="2000"
              step="1"
              value={balanceYearDraft}
              onChange={(e) => setBalanceYearDraft(e.target.value)}
              onBlur={() => {
                const year = Number(balanceYearDraft);
                if (Number.isInteger(year) && year >= 2000 && year <= 2100) {
                  setBalanceYear(String(year));
                } else {
                  setBalanceYearDraft(balanceYear);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </label>
          <label>
            {t('common.month')}
            <Input className="num"
              type="number"
              min="1"
              max="12"
              step="1"
              value={accrueMonth}
              onChange={(e) => setAccrueMonth(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" variant="secondary" disabled={busyId === 'load-balances'}>
              {t('hr.queryBalance')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyId === 'accrue-balances'}
              onClick={() => void onAccrueBalances()}
            >
              {t('hr.accrueBalances')}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={busyId === 'carryover-balances'}
              onClick={() => void onCarryoverBalances()}
            >
              {t('hr.carryoverBalances')}
            </Button>
          </div>
        </form>
        {leaveBalances.length === 0 ? (
          <p className="status-msg">{t('hr.emptyBalances')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('common.year')}</TableHead>
                <TableHead className="num">{t('hr.granted')}</TableHead>
                <TableHead className="num">{t('hr.carriedIn')}</TableHead>
                <TableHead className="num">{t('hr.used')}</TableHead>
                <TableHead className="num">{t('hr.remaining')}</TableHead>
                <TableHead className="num">{t('hr.accruedThrough')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaveBalances.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                  <TableCell className="mono">{row.year}</TableCell>
                  <TableCell className="num">{row.grantedDays}</TableCell>
                  <TableCell className="num">{row.carriedInDays}</TableCell>
                  <TableCell className="num">{row.usedDays}</TableCell>
                  <TableCell className="num">{row.remainingDays}</TableCell>
                  <TableCell className="num">{row.accruedThroughMonth}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.leaveTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.leaveLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateLeave}>
          <label>
            {t('common.employee')}
            <NativeSelect className="w-full"
              value={leaveEmployeeId}
              onChange={(e) => setLeaveEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('common.selectEmployee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.type')}
            <NativeSelect className="w-full"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
            >
              {LEAVE_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {leaveTypeLabel(type)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('common.start')}
            <Input
              type="date"
              value={leaveStart}
              onChange={(e) => setLeaveStart(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.end')}
            <Input
              type="date"
              value={leaveEnd}
              onChange={(e) => setLeaveEnd(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.days')}
            <Input className="num"
              type="number"
              min="0.5"
              step="0.5"
              value={leaveDays}
              onChange={(e) => setLeaveDays(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.reason')}
            <Input
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-leave'}>
              {t('hr.createLeave')}
            </Button>
          </div>
        </form>

        {loading && !leaveRequests.length ? (
          <TableSkeleton />
        ) : leaveRequests.length === 0 ? (
          <p className="status-msg">{t('hr.emptyLeave')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.number')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('common.type')}</TableHead>
                <TableHead>{t('hr.range')}</TableHead>
                <TableHead className="num">{t('hr.days')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaveRequests.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.number}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                    <TableCell className="mono">
                      {row.startDate} → {row.endDate}
                    </TableCell>
                    <TableCell className="num">{row.days}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {row.status === LeaveRequestStatus.DRAFT ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `submit-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'submit')}
                            >
                              {t('common.submit')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `delete-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === LeaveRequestStatus.SUBMITTED ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `approve-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'approve')}
                            >
                              {t('hr.approve')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `reject-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'reject')}
                            >
                              {t('hr.reject')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === LeaveRequestStatus.DRAFT ||
                        row.status === LeaveRequestStatus.SUBMITTED ||
                        row.status === LeaveRequestStatus.APPROVED ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `cancel-leave-${row.id}`}
                            onClick={() => void runLeaveAction(row, 'cancel')}
                          >
                            {t('common.cancel')}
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
          page={leavePage}
          totalPages={leaveMeta?.totalPages ?? 1}
          total={leaveMeta?.total ?? leaveRequests.length}
          busy={pageBusy === 'leave'}
          onChange={(page) => void loadLeavePage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('hr.overtimeTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.overtimeLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateOvertime}>
          <label>
            {t('common.employee')}
            <NativeSelect className="w-full"
              value={otEmployeeId}
              onChange={(e) => setOtEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">{t('common.selectEmployee')}</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            {t('hr.overtimeDate')}
            <Input
              type="date"
              value={otWorkDate}
              onChange={(e) => setOtWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.otHours')}
            <Input className="num"
              type="number"
              min="0.5"
              step="0.5"
              value={otHours}
              onChange={(e) => setOtHours(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.reason')}
            <Input
              value={otReason}
              onChange={(e) => setOtReason(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-ot'}>
              {t('hr.createOvertime')}
            </Button>
          </div>
        </form>

        {loading && !overtimeRequests.length ? (
          <TableSkeleton />
        ) : overtimeRequests.length === 0 ? (
          <p className="status-msg">{t('hr.emptyOvertime')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.number')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.overtimeDate')}</TableHead>
                <TableHead className="num">{t('hr.otHours')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {overtimeRequests.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.number}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell className="num">{row.hours}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {row.status === OvertimeRequestStatus.DRAFT ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `submit-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'submit')}
                            >
                              {t('common.submit')}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `delete-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'delete')}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === OvertimeRequestStatus.SUBMITTED ? (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              disabled={busyId === `approve-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'approve')}
                            >
                              {t('hr.approve')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `reject-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'reject')}
                            >
                              {t('hr.reject')}
                            </Button>
                          </>
                        ) : null}
                        {row.status === OvertimeRequestStatus.DRAFT ||
                        row.status === OvertimeRequestStatus.SUBMITTED ||
                        row.status === OvertimeRequestStatus.APPROVED ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `cancel-ot-${row.id}`}
                            onClick={() => void runOtAction(row, 'cancel')}
                          >
                            {t('common.cancel')}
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
          page={otPage}
          totalPages={otMeta?.totalPages ?? 1}
          total={otMeta?.total ?? overtimeRequests.length}
          busy={pageBusy === 'overtime'}
          onChange={(page) => void loadOvertimePage(page)}
        />
      </div>

    </div>
  );
}
