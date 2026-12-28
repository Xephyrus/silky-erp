'use client';

import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { LeaveAccrualMode, LeaveType } from '@silky/common';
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
import type { EmployeeDto, LeaveBalanceDto, LeavePolicyDto, PageMeta } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { leaveBalanceApi, leavePolicyApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  ACCRUAL_MODE_KEYS,
  LEAVE_TYPE_KEYS,
  POLICY_LEAVE_TYPES,
  currentYearMonth,
} from './hr-constants';

type LeaveBalancesPanelProps = {
  leavePolicies: LeavePolicyDto[];
  leavePolicyPage: number;
  leavePolicyMeta: PageMeta | null;
  pageBusy: boolean;
  activeEmployees: EmployeeDto[];
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPoliciesPage: (page: number) => void;
};

export function LeaveBalancesPanel({
  leavePolicies,
  leavePolicyPage,
  leavePolicyMeta,
  pageBusy,
  activeEmployees,
  onRefresh,
  onMessage,
  onError,
  onLoadPoliciesPage,
}: LeaveBalancesPanelProps) {
  const t = useT();
  const leaveTypeLabel = useCallback((type: LeaveType) => t(LEAVE_TYPE_KEYS[type]), [t]);
  const accrualModeLabel = useCallback((mode: LeaveAccrualMode) => t(ACCRUAL_MODE_KEYS[mode]), [t]);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceDto[]>([]);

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

  useEffect(() => {
    setBalanceEmployeeId((value) => value || activeEmployees[0]?.id || '');
  }, [activeEmployees]);

  const refreshBalances = useCallback(async () => {
    const emp = balanceEmployeeId || activeEmployees[0]?.id || '';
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
      onError(formatPanelError(err, t));
    }
  }, [activeEmployees, balanceEmployeeId, balanceYear, onError, t]);

  useEffect(() => {
    void refreshBalances();
  }, [refreshBalances]);

  async function onCreatePolicy(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    const days = Number(policyDays);
    if (!Number.isFinite(days) || days <= 0) {
      onError(t('hr.annualDaysPositive'));
      return;
    }
    const carry = Number(policyCarryoverMax);
    if (!Number.isFinite(carry) || carry < 0) {
      onError(t('hr.annualDaysPositive'));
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
      onMessage(
        t('hr.policySaved', {
          type: leaveTypeLabel(created.leaveType),
          days: created.annualDays,
          mode: accrualModeLabel(created.accrualMode),
          carry: created.carryoverMaxDays,
        }),
      );
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeletePolicy(row: LeavePolicyDto) {
    if (!window.confirm(t('hr.confirmDeletePolicy', { type: leaveTypeLabel(row.leaveType) }))) {
      return;
    }
    setBusyId(`del-policy-${row.id}`);
    onError(null);
    onMessage(null);
    try {
      await leavePolicyApi.delete(row.id);
      onMessage(t('hr.policyDeleted'));
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadBalances() {
    if (!balanceEmployeeId) {
      onError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    const monthNum = Number(accrueMonth) || new Date().getMonth() + 1;
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      onError(t('hr.invalidYear'));
      return;
    }
    setBusyId('load-balances');
    onError(null);
    onMessage(null);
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
      onMessage(t('hr.balancesLoaded', { year: yearNum, count: paged.items.length }));
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onAccrueBalances() {
    if (!balanceEmployeeId) {
      onError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    const monthNum = Number(accrueMonth);
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      onError(t('hr.invalidYear'));
      return;
    }
    if (!Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
      onError(t('hr.invalidYear'));
      return;
    }
    setBusyId('accrue-balances');
    onError(null);
    onMessage(null);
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
      onMessage(
        t('hr.accrueDone', {
          year: result.year,
          month: result.month,
          updated: result.updated,
        }),
      );
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCarryoverBalances() {
    if (!balanceEmployeeId) {
      onError(t('hr.selectEmployeeForBalance'));
      return;
    }
    const yearNum = Number(balanceYear);
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      onError(t('hr.invalidYear'));
      return;
    }
    setBusyId('carryover-balances');
    onError(null);
    onMessage(null);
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
      onMessage(
        t('hr.carryoverDone', {
          fromYear: result.fromYear,
          toYear: result.toYear,
          updated: result.updated,
        }),
      );
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('hr.balanceTitle')}</h2>
      <p className="status-msg mt-0">{t('hr.balanceLede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreatePolicy}>
        <label>
          {t('common.type')}
          <NativeSelect
            className="w-full"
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
          <Input
            className="num"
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
          <NativeSelect
            className="w-full"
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
          <Input
            className="num"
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
        busy={pageBusy}
        onChange={onLoadPoliciesPage}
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
          <NativeSelect
            className="w-full"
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
          <Input
            className="num"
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
          <Input
            className="num"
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
  );
}
