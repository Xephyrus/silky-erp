'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import {
  AttendanceStatus,
  EmployeeStatus,
  LeaveRequestStatus,
  LeaveType,
  OvertimeRequestStatus,
  PayrollRunStatus,
} from '@silky/common';
import {
  Button,
  Checkbox,
  Field,
  FieldLabel,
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
  AttendanceRecordDto,
  EmployeeDto,
  LeaveBalanceDto,
  LeavePolicyDto,
  LeaveRequestDto,
  OrganizationDto,
  OvertimeRequestDto,
  PageMeta,
  PayrollRunDto,
  UserDto,
} from '@silky/contracts';
import type { MessageKey } from '@silky/i18n';
import {
  attendanceApi,
  employeeApi,
  leaveBalanceApi,
  leavePolicyApi,
  leaveRequestApi,
  organizationApi,
  overtimeRequestApi,
  payrollRunApi,
  usersApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';

const POLICY_LEAVE_TYPES = [
  LeaveType.ANNUAL,
  LeaveType.SICK,
  LeaveType.PERSONAL,
] as const;

const EMPLOYEE_STATUSES = Object.values(EmployeeStatus);
const ATTENDANCE_STATUSES = Object.values(AttendanceStatus);
const LEAVE_TYPES = Object.values(LeaveType);

const ATTENDANCE_STATUS_KEYS: Record<AttendanceStatus, MessageKey> = {
  [AttendanceStatus.PRESENT]: 'hr.attendance.PRESENT',
  [AttendanceStatus.ABSENT]: 'hr.attendance.ABSENT',
  [AttendanceStatus.HALF_DAY]: 'hr.attendance.HALF_DAY',
  [AttendanceStatus.REMOTE]: 'hr.attendance.REMOTE',
};

const LEAVE_TYPE_KEYS: Record<LeaveType, MessageKey> = {
  [LeaveType.ANNUAL]: 'hr.leaveType.ANNUAL',
  [LeaveType.SICK]: 'hr.leaveType.SICK',
  [LeaveType.PERSONAL]: 'hr.leaveType.PERSONAL',
  [LeaveType.UNPAID]: 'hr.leaveType.UNPAID',
};

const EMPLOYEE_STATUS_KEYS: Record<EmployeeStatus, MessageKey> = {
  [EmployeeStatus.ACTIVE]: 'hr.employee.status.ACTIVE',
  [EmployeeStatus.INACTIVE]: 'hr.employee.status.INACTIVE',
};

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function currentYearMonth(): { year: number; month: number } {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

export function HrPanel() {
  const t = useT();
  const leaveTypeLabel = useCallback(
    (type: LeaveType) => t(LEAVE_TYPE_KEYS[type]),
    [t],
  );
  const attendanceStatusLabel = useCallback(
    (status: AttendanceStatus) => t(ATTENDANCE_STATUS_KEYS[status]),
    [t],
  );
  const employeeStatusLabel = useCallback(
    (status: EmployeeStatus) => t(EMPLOYEE_STATUS_KEYS[status]),
    [t],
  );

  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [records, setRecords] = useState<AttendanceRecordDto[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestDto[]>([]);
  const [leavePage, setLeavePage] = useState(1);
  const [leaveMeta, setLeaveMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [leavePolicies, setLeavePolicies] = useState<LeavePolicyDto[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceDto[]>([]);
  const [overtimeRequests, setOvertimeRequests] = useState<OvertimeRequestDto[]>(
    [],
  );
  const [otPage, setOtPage] = useState(1);
  const [otMeta, setOtMeta] = useState<PageMeta | null>(null);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRunDto[]>([]);
  const [payrollPage, setPayrollPage] = useState(1);
  const [payrollMeta, setPayrollMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showDeletedEmployees, setShowDeletedEmployees] = useState(false);

  const [empCode, setEmpCode] = useState('');
  const [empName, setEmpName] = useState('');
  const [empOrgId, setEmpOrgId] = useState('');
  const [empUserId, setEmpUserId] = useState('');
  const [empStatus, setEmpStatus] = useState<EmployeeStatus>(EmployeeStatus.ACTIVE);
  const [empHireDate, setEmpHireDate] = useState('');
  const [empTerminationDate, setEmpTerminationDate] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empNotes, setEmpNotes] = useState('');
  const [empBaseSalary, setEmpBaseSalary] = useState('');
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);

  const [attEmployeeId, setAttEmployeeId] = useState('');
  const [attWorkDate, setAttWorkDate] = useState(() => todayIsoDate());
  const [attStatus, setAttStatus] = useState<AttendanceStatus>(AttendanceStatus.PRESENT);
  const [attHours, setAttHours] = useState('');
  const [attNotes, setAttNotes] = useState('');
  const [attFrom, setAttFrom] = useState('');
  const [attTo, setAttTo] = useState('');
  const [attFilterEmployeeId, setAttFilterEmployeeId] = useState('');

  const [leaveEmployeeId, setLeaveEmployeeId] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>(LeaveType.ANNUAL);
  const [leaveStart, setLeaveStart] = useState(() => todayIsoDate());
  const [leaveEnd, setLeaveEnd] = useState(() => todayIsoDate());
  const [leaveDays, setLeaveDays] = useState('1');
  const [leaveReason, setLeaveReason] = useState('');

  const [policyType, setPolicyType] = useState<LeaveType>(LeaveType.ANNUAL);
  const [policyDays, setPolicyDays] = useState('10');
  const [balanceEmployeeId, setBalanceEmployeeId] = useState('');
  const [balanceYear, setBalanceYear] = useState(String(new Date().getFullYear()));
  const [balanceYearDraft, setBalanceYearDraft] = useState(
    String(new Date().getFullYear()),
  );

  const [otEmployeeId, setOtEmployeeId] = useState('');
  const [otWorkDate, setOtWorkDate] = useState(() => todayIsoDate());
  const [otHours, setOtHours] = useState('2');
  const [otReason, setOtReason] = useState('');

  const nowYm = currentYearMonth();
  const [payYear, setPayYear] = useState(String(nowYm.year));
  const [payMonth, setPayMonth] = useState(String(nowYm.month));
  const [selectedPayrollId, setSelectedPayrollId] = useState<string | null>(null);

  const orgMap = useMemo(() => new Map(orgs.map((row) => [row.id, row])), [orgs]);
  const userMap = useMemo(() => new Map(users.map((row) => [row.id, row])), [users]);
  const employeeMap = useMemo(() => {
    const map = new Map(liveEmployees.map((row) => [row.id, row]));
    for (const row of employees) map.set(row.id, row);
    return map;
  }, [employees, liveEmployees]);
  const activeEmployees = useMemo(
    () => liveEmployees.filter((row) => row.status === EmployeeStatus.ACTIVE),
    [liveEmployees],
  );
  const selectedPayroll = useMemo(
    () => payrollRuns.find((row) => row.id === selectedPayrollId) ?? null,
    [payrollRuns, selectedPayrollId],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [
        nextOrgs,
        nextUsers,
        nextLiveEmployees,
        nextEmployees,
        pagedAttendance,
        pagedLeave,
        nextPolicies,
        pagedOt,
        pagedPayroll,
      ] = await Promise.all([
        organizationApi.listOrganizations(),
        usersApi.listUsers(),
        employeeApi.list(),
        showDeletedEmployees
          ? employeeApi.list({ deletedOnly: true })
          : Promise.resolve(null),
        attendanceApi.list({
          page: 1,
          pageSize: 20,
          employeeId: attFilterEmployeeId || undefined,
          from: attFrom || undefined,
          to: attTo || undefined,
        }),
        leaveRequestApi.list({ page: 1, pageSize: 30 }),
        leavePolicyApi.list(),
        overtimeRequestApi.list({ page: 1, pageSize: 30 }),
        payrollRunApi.list({ page: 1, pageSize: 20 }),
      ]);
      setOrgs(nextOrgs);
      setUsers(nextUsers);
      setLiveEmployees(nextLiveEmployees);
      setEmployees(showDeletedEmployees ? (nextEmployees ?? []) : nextLiveEmployees);
      setRecords(pagedAttendance.items);
      setLeaveRequests(pagedLeave.items);
      setLeavePage(1);
      setLeaveMeta(pagedLeave.meta);
      setLeavePolicies(nextPolicies);
      setOvertimeRequests(pagedOt.items);
      setOtPage(1);
      setOtMeta(pagedOt.meta);
      setPayrollRuns(pagedPayroll.items);
      setPayrollPage(1);
      setPayrollMeta(pagedPayroll.meta);
      setEmpOrgId((value) => value || nextOrgs[0]?.id || '');
      const firstActive =
        nextLiveEmployees.find((row) => row.status === EmployeeStatus.ACTIVE)?.id ||
        '';
      setAttEmployeeId((value) => value || firstActive);
      setLeaveEmployeeId((value) => value || firstActive);
      setBalanceEmployeeId((value) => value || firstActive);
      setOtEmployeeId((value) => value || firstActive);
      setSelectedPayrollId((value) => {
        if (value && pagedPayroll.items.some((row) => row.id === value)) return value;
        return pagedPayroll.items[0]?.id ?? null;
      });
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [
    attFilterEmployeeId,
    attFrom,
    attTo,
    showDeletedEmployees,
    t,
  ]);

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

  async function loadPayrollPage(page: number) {
    setPageBusy('payroll');
    setError(null);
    try {
      const paged = await payrollRunApi.list({ page, pageSize: 20 });
      setPayrollRuns(paged.items);
      setPayrollPage(page);
      setPayrollMeta(paged.meta);
      setSelectedPayrollId(paged.items[0]?.id ?? null);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  const refreshBalances = useCallback(async () => {
    const emp =
      balanceEmployeeId ||
      employees.find((row) => row.status === EmployeeStatus.ACTIVE)?.id ||
      '';
    if (!emp) {
      setLeaveBalances([]);
      return;
    }
    const yearNum = Number(balanceYear) || new Date().getFullYear();
    try {
      const nextBalances = await leaveBalanceApi.list({
        employeeId: emp,
        year: yearNum,
      });
      setLeaveBalances(nextBalances);
    } catch (err) {
      setError(formatPanelError(err, t));
    }
  }, [balanceEmployeeId, balanceYear, employees, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refreshBalances();
  }, [refreshBalances]);

  function resetEmployeeForm() {
    setEditingEmployeeId(null);
    setEmpCode('');
    setEmpName('');
    setEmpUserId('');
    setEmpStatus(EmployeeStatus.ACTIVE);
    setEmpHireDate('');
    setEmpTerminationDate('');
    setEmpPhone('');
    setEmpEmail('');
    setEmpNotes('');
    setEmpBaseSalary('');
    setEmpOrgId(orgs[0]?.id || '');
  }

  function startEditEmployee(row: EmployeeDto) {
    setEditingEmployeeId(row.id);
    setEmpCode(row.code);
    setEmpName(row.name);
    setEmpOrgId(row.organizationId);
    setEmpUserId(row.userId ?? '');
    setEmpStatus(row.status);
    setEmpHireDate(row.hireDate ?? '');
    setEmpTerminationDate(row.terminationDate ?? '');
    setEmpPhone(row.phone ?? '');
    setEmpEmail(row.email ?? '');
    setEmpNotes(row.notes ?? '');
    setEmpBaseSalary(
      row.baseSalary == null ? '' : String(row.baseSalary),
    );
  }

  async function onSubmitEmployee(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!empCode.trim() || !empName.trim() || !empOrgId) {
      setError(t('hr.employeeCodeNameOrgRequired'));
      return;
    }
    let baseSalary: number | null | undefined;
    if (empBaseSalary.trim() === '') {
      baseSalary = null;
    } else {
      const n = Number(empBaseSalary);
      if (!Number.isFinite(n) || n < 0) {
        setError(t('hr.baseSalaryNonNegative'));
        return;
      }
      baseSalary = n;
    }
    setBusyId(editingEmployeeId ? `emp-edit-${editingEmployeeId}` : 'create-emp');
    try {
      const body = {
        code: empCode.trim(),
        name: empName.trim(),
        organizationId: empOrgId,
        userId: empUserId || null,
        status: empStatus,
        hireDate: empHireDate || null,
        terminationDate: empTerminationDate || null,
        phone: empPhone.trim() || undefined,
        email: empEmail.trim() || undefined,
        notes: empNotes.trim() || undefined,
        baseSalary,
      };
      if (editingEmployeeId) {
        const updated = await employeeApi.update(editingEmployeeId, body);
        setMessage(t('hr.employeeUpdated', { code: updated.code }));
      } else {
        const created = await employeeApi.create(body);
        setMessage(t('hr.employeeCreated', { code: created.code }));
      }
      resetEmployeeForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteEmployee(row: EmployeeDto) {
    if (!window.confirm(t('hr.confirmDeleteEmployee', { code: row.code }))) return;
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await employeeApi.delete(row.id);
      setMessage(t('hr.employeeDeleted', { code: row.code }));
      if (editingEmployeeId === row.id) resetEmployeeForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRestoreEmployee(row: EmployeeDto) {
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      const restored = await employeeApi.restore(row.id);
      setMessage(t('hr.employeeRestored', { code: restored.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateAttendance(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!attEmployeeId || !attWorkDate) {
      setError(t('hr.attendanceEmployeeDateRequired'));
      return;
    }
    const hours =
      attHours.trim() === '' ? undefined : Number(attHours);
    if (hours !== undefined && (!Number.isFinite(hours) || hours < 0)) {
      setError(t('hr.hoursNonNegative'));
      return;
    }
    setBusyId('create-att');
    try {
      const created = await attendanceApi.create({
        employeeId: attEmployeeId,
        workDate: attWorkDate,
        status: attStatus,
        hours: hours ?? null,
        notes: attNotes.trim() || undefined,
      });
      setMessage(
        t('hr.attendanceCreated', {
          workDate: created.workDate,
          status: attendanceStatusLabel(created.status),
        }),
      );
      setAttNotes('');
      setAttHours('');
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteAttendance(row: AttendanceRecordDto) {
    if (!window.confirm(t('hr.confirmDeleteAttendance', { workDate: row.workDate }))) {
      return;
    }
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await attendanceApi.delete(row.id);
      setMessage(t('hr.attendanceDeleted'));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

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
    setBusyId('create-policy');
    try {
      const created = await leavePolicyApi.create({
        leaveType: policyType,
        annualDays: days,
      });
      setMessage(
        t('hr.policySaved', {
          type: leaveTypeLabel(created.leaveType),
          days: created.annualDays,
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
    if (
      !window.confirm(
        t('hr.confirmDeletePolicy', { type: leaveTypeLabel(row.leaveType) }),
      )
    ) {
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
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError(t('hr.invalidYear'));
      return;
    }
    setBusyId('load-balances');
    setError(null);
    setMessage(null);
    try {
      const rows = await leaveBalanceApi.list({
        employeeId: balanceEmployeeId,
        year: yearNum,
      });
      setLeaveBalances(rows);
      setMessage(
        t('hr.balancesLoaded', { year: yearNum, count: rows.length }),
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

  async function onCreatePayroll(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    const year = Number(payYear);
    const month = Number(payMonth);
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      month < 1 ||
      month > 12
    ) {
      setError(t('hr.validYearMonthRequired'));
      return;
    }
    setBusyId('create-payroll');
    try {
      const created = await payrollRunApi.create({ year, month });
      setMessage(
        t('hr.payrollCreated', {
          number: created.number,
          year: created.year,
          month: String(created.month).padStart(2, '0'),
        }),
      );
      setSelectedPayrollId(created.id);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runPayrollAction(
    row: PayrollRunDto,
    action: 'recalculate' | 'post' | 'payout' | 'cancel',
  ) {
    setBusyId(`${action}-pay-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      if (
        action === 'cancel' &&
        !window.confirm(t('hr.confirmCancelPayroll', { number: row.number }))
      ) {
        return;
      }
      if (
        action === 'payout' &&
        !window.confirm(t('hr.confirmPayoutPayroll', { number: row.number }))
      ) {
        return;
      }
      const updated =
        action === 'payout'
          ? await payrollRunApi.payout(row.id, {})
          : await payrollRunApi[action](row.id);
      setMessage(
        t('hr.statusChanged', {
          number: updated.number,
          status: updated.status,
        }),
      );
      setSelectedPayrollId(updated.id);
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>{t('hr.pageTitle')}</h1>
            <p className="lede">{t('hr.pageLedeShort')}</p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading={t('hr.loading')} />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{t('hr.pageTitle')}</h1>
          <p className="lede">
            {t('hr.pageLede')}
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>

      <StatusBanner
        message={message}
        error={error}
        loading={loading ? t('hr.loading') : null}
      />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>{t('hr.employeesTitle')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-employees"
              checked={showDeletedEmployees}
              onCheckedChange={(checked) => setShowDeletedEmployees(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-employees">{t('hr.showDeleted')}</FieldLabel>
          </Field>
        </div>

        {!showDeletedEmployees ? (
          <form className="form-grid mb-4" onSubmit={onSubmitEmployee}>
            <label>{t('common.code')}
              <Input
                className="field"
                value={empCode}
                onChange={(e) => setEmpCode(e.target.value)}
                required
              />
            </label>
            <label>{t('common.name')}
              <Input
                className="field"
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                required
              />
            </label>
            <label>{t('rbac.organization')}
              <NativeSelect
                className="w-full"
                value={empOrgId}
                onChange={(e) => setEmpOrgId(e.target.value)}
                required
              >
                <NativeSelectOption value="">{t('hr.selectOrganization')}</NativeSelectOption>
                {orgs.map((org) => (
                  <NativeSelectOption key={org.id} value={org.id}>
                    {org.code} · {org.name}
                    {org.type === 'DEPARTMENT' ? t('hr.departmentParen') : ''}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>{t('hr.linkedUser')}
              <NativeSelect
                className="w-full"
                value={empUserId}
                onChange={(e) => setEmpUserId(e.target.value)}
              >
                <NativeSelectOption value="">{t('common.none')}</NativeSelectOption>
                {users.map((user) => (
                  <NativeSelectOption key={user.id} value={user.id}>
                    {user.email}
                    {user.isActive ? '' : t('common.inactiveParen')}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>{t('common.status')}
              <NativeSelect
                className="w-full"
                value={empStatus}
                onChange={(e) => setEmpStatus(e.target.value as EmployeeStatus)}
              >
                {EMPLOYEE_STATUSES.map((status) => (
                  <NativeSelectOption key={status} value={status}>
                    {employeeStatusLabel(status)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>{t('hr.hireDate')}
              <Input
                className="field"
                type="date"
                value={empHireDate}
                onChange={(e) => setEmpHireDate(e.target.value)}
              />
            </label>
            <label>{t('hr.terminationDate')}
              <Input
                className="field"
                type="date"
                value={empTerminationDate}
                onChange={(e) => setEmpTerminationDate(e.target.value)}
              />
            </label>
            <label>{t('hr.baseSalary')}
              <Input
                className="field num"
                type="number"
                min="0"
                step="any"
                value={empBaseSalary}
                onChange={(e) => setEmpBaseSalary(e.target.value)}
                placeholder={t('hr.baseSalaryPlaceholder')}
              />
            </label>
            <label>{t('common.phone')}
              <Input
                className="field"
                value={empPhone}
                onChange={(e) => setEmpPhone(e.target.value)}
              />
            </label>
            <label>{t('common.email')}
              <Input
                className="field"
                type="email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
              />
            </label>
            <label className="col-span-full">{t('common.notes')}
              <Input
                className="field"
                value={empNotes}
                onChange={(e) => setEmpNotes(e.target.value)}
              />
            </label>
            <div className="form-actions col-span-full">
              <Button
                type="submit"
                disabled={
                  busyId === 'create-emp' ||
                  (editingEmployeeId != null && busyId === `emp-edit-${editingEmployeeId}`)
                }
              >
                {editingEmployeeId ? t('hr.saveEmployee') : t('hr.createEmployee')}
              </Button>
              {editingEmployeeId ? (
                <Button type="button" variant="secondary" onClick={resetEmployeeForm}>
                  {t('hr.cancelEdit')}
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}

        {loading && !employees.length ? (
          <TableSkeleton />
        ) : employees.length === 0 ? (
          <p className="status-msg">
            {showDeletedEmployees ? t('hr.emptyDeletedEmployees') : t('hr.emptyEmployees')}
          </p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('common.code')}</TableHead>
                <TableHead>{t('common.name')}</TableHead>
                <TableHead>{t('rbac.organization')}</TableHead>
                <TableHead>{t('hr.linkedUser')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">{t('hr.baseSalary')}</TableHead>
                <TableHead>{t('hr.hireDate')}</TableHead>
                <TableHead>{t('hr.terminationDate')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((row) => {
                const org = orgMap.get(row.organizationId);
                const user = row.userId ? userMap.get(row.userId) : null;
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.code}</TableCell>
                    <TableCell>{row.name}</TableCell>
                    <TableCell>
                      {org ? `${org.code} · ${org.name}` : row.organizationId.slice(0, 8)}
                    </TableCell>
                    <TableCell>{user ? user.email : row.userId ? row.userId.slice(0, 8) : '—'}</TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="num">
                      {row.baseSalary == null ? '—' : row.baseSalary}
                    </TableCell>
                    <TableCell className="mono">{row.hireDate ?? '—'}</TableCell>
                    <TableCell className="mono">
                      {row.terminationDate ?? '—'}
                    </TableCell>
                    <TableCell>
                      <div className="form-actions">
                        {showDeletedEmployees ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === row.id}
                            onClick={() => void onRestoreEmployee(row)}
                          >
                            {t('common.restore')}
                          </Button>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => startEditEmployee(row)}
                            >
                              {t('common.edit')}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === row.id}
                              onClick={() => void onDeleteEmployee(row)}
                            >
                              {t('common.delete')}
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.attendanceTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.attendanceLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateAttendance}>
          <label>{t('common.employee')}
            <NativeSelect
              className="w-full"
              value={attEmployeeId}
              onChange={(e) => setAttEmployeeId(e.target.value)}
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
          <label>{t('hr.workDate')}
            <Input
              className="field"
              type="date"
              value={attWorkDate}
              onChange={(e) => setAttWorkDate(e.target.value)}
              required
            />
          </label>
          <label>{t('common.status')}
            <NativeSelect
              className="w-full"
              value={attStatus}
              onChange={(e) => setAttStatus(e.target.value as AttendanceStatus)}
            >
              {ATTENDANCE_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {attendanceStatusLabel(status)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>{t('hr.hours')}
            <Input
              className="field num"
              type="number"
              min="0"
              step="any"
              value={attHours}
              onChange={(e) => setAttHours(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>{t('common.notes')}
            <Input
              className="field"
              value={attNotes}
              onChange={(e) => setAttNotes(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-att'}>
              {t('hr.recordAttendance')}
            </Button>
          </div>
        </form>

        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void refresh();
          }}
        >
          <label>{t('hr.filterEmployee')}
            <NativeSelect
              className="w-full"
              value={attFilterEmployeeId}
              onChange={(e) => setAttFilterEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">{t('common.all')}</NativeSelectOption>
              {liveEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>{t('common.from')}
            <Input
              className="field"
              type="date"
              value={attFrom}
              onChange={(e) => setAttFrom(e.target.value)}
            />
          </label>
          <label>{t('common.to')}
            <Input
              className="field"
              type="date"
              value={attTo}
              onChange={(e) => setAttTo(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" variant="secondary">
              {t('common.applyFilter')}
            </Button>
          </div>
        </form>

        {loading && !records.length ? (
          <TableSkeleton />
        ) : records.length === 0 ? (
          <p className="status-msg">{t('hr.emptyAttendance')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="num">{t('hr.hours')}</TableHead>
                <TableHead>{t('common.notes')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="num">{row.hours ?? '—'}</TableCell>
                    <TableCell>{row.notes ?? '—'}</TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busyId === row.id}
                        onClick={() => void onDeleteAttendance(row)}
                      >
                        {t('common.delete')}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.balanceTitle')}</h2>
        <p className="status-msg mt-0">
          {t('hr.balanceLede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePolicy}>
          <label>{t('common.type')}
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
          <label>{t('hr.annualDays')}
            <Input
              className="field num"
              type="number"
              min="0.5"
              step="0.5"
              value={policyDays}
              onChange={(e) => setPolicyDays(e.target.value)}
              required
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
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leavePolicies.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                  <TableCell className="num">{row.annualDays}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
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
        <form
          className="form-grid mb-4"
          onSubmit={(event) => {
            event.preventDefault();
            void onLoadBalances();
          }}
        >
          <label>{t('common.employee')}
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
          <label>{t('common.year')}
            <Input
              className="field num"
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
          <div className="form-actions">
            <Button
              type="submit"
              variant="secondary"
              disabled={busyId === 'load-balances'}
            >
              {t('hr.queryBalance')}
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
                <TableHead className="num">{t('hr.used')}</TableHead>
                <TableHead className="num">{t('hr.remaining')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaveBalances.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{leaveTypeLabel(row.leaveType)}</TableCell>
                  <TableCell className="mono">{row.year}</TableCell>
                  <TableCell className="num">{row.grantedDays}</TableCell>
                  <TableCell className="num">{row.usedDays}</TableCell>
                  <TableCell className="num">{row.remainingDays}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="panel">
        <h2>{t('hr.leaveTitle')}</h2>
        <p className="status-msg mt-0">
          {t('hr.leaveLede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateLeave}>
          <label>{t('common.employee')}
            <NativeSelect
              className="w-full"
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
          <label>{t('common.type')}
            <NativeSelect
              className="w-full"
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
          <label>{t('common.start')}
            <Input
              className="field"
              type="date"
              value={leaveStart}
              onChange={(e) => setLeaveStart(e.target.value)}
              required
            />
          </label>
          <label>{t('common.end')}
            <Input
              className="field"
              type="date"
              value={leaveEnd}
              onChange={(e) => setLeaveEnd(e.target.value)}
              required
            />
          </label>
          <label>{t('hr.days')}
            <Input
              className="field num"
              type="number"
              min="0.5"
              step="0.5"
              value={leaveDays}
              onChange={(e) => setLeaveDays(e.target.value)}
              required
            />
          </label>
          <label>{t('common.reason')}
            <Input
              className="field"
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
                              variant="ghost"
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
                            variant="ghost"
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
        <p className="status-msg mt-0">
          {t('hr.overtimeLede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateOvertime}>
          <label>{t('common.employee')}
            <NativeSelect
              className="w-full"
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
          <label>{t('hr.overtimeDate')}
            <Input
              className="field"
              type="date"
              value={otWorkDate}
              onChange={(e) => setOtWorkDate(e.target.value)}
              required
            />
          </label>
          <label>{t('hr.otHours')}
            <Input
              className="field num"
              type="number"
              min="0.5"
              step="0.5"
              value={otHours}
              onChange={(e) => setOtHours(e.target.value)}
              required
            />
          </label>
          <label>{t('common.reason')}
            <Input
              className="field"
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
                              variant="ghost"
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
                            variant="ghost"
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

      <div className="panel">
        <h2>{t('hr.payrollTitle')}</h2>
        <p className="status-msg mt-0">
          {t('hr.payrollLede')}
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePayroll}>
          <label>{t('common.year')}
            <Input
              className="field num"
              type="number"
              min="2000"
              step="1"
              value={payYear}
              onChange={(e) => setPayYear(e.target.value)}
              required
            />
          </label>
          <label>{t('common.month')}
            <Input
              className="field num"
              type="number"
              min="1"
              max="12"
              step="1"
              value={payMonth}
              onChange={(e) => setPayMonth(e.target.value)}
              required
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-payroll'}>
              {t('hr.createPayroll')}
            </Button>
          </div>
        </form>

        {loading && !payrollRuns.length ? (
          <TableSkeleton />
        ) : payrollRuns.length === 0 ? (
          <p className="status-msg">{t('hr.emptyPayroll')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.number')}</TableHead>
                <TableHead>{t('hr.yearMonth')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead>{t('hr.postedPaid')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payrollRuns.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.number}</TableCell>
                  <TableCell className="mono">
                    {row.year}-{String(row.month).padStart(2, '0')}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={row.status} />
                  </TableCell>
                  <TableCell className="mono">
                    {row.paidAt ? t('hr.paidAt', { at: row.paidAt }) : row.postedAt ? t('hr.postedAt', { at: row.postedAt }) : '—'}
                  </TableCell>
                  <TableCell>
                    <div className="form-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setSelectedPayrollId(row.id)}
                      >
                        {t('common.details')}
                      </Button>
                      {row.status === PayrollRunStatus.DRAFT ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `recalculate-pay-${row.id}`}
                            onClick={() => void runPayrollAction(row, 'recalculate')}
                          >
                            {t('hr.recalculate')}
                          </Button>
                          <Button
                            type="button"
                            disabled={busyId === `post-pay-${row.id}`}
                            onClick={() => void runPayrollAction(row, 'post')}
                          >
                            {t('hr.post')}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busyId === `cancel-pay-${row.id}`}
                            onClick={() => void runPayrollAction(row, 'cancel')}
                          >
                            {t('common.cancel')}
                          </Button>
                        </>
                      ) : null}
                      {row.status === PayrollRunStatus.POSTED ? (
                        <Button
                          type="button"
                          disabled={busyId === `payout-pay-${row.id}`}
                          onClick={() => void runPayrollAction(row, 'payout')}
                        >
                          {t('hr.payout')}
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager
          page={payrollPage}
          totalPages={payrollMeta?.totalPages ?? 1}
          total={payrollMeta?.total ?? payrollRuns.length}
          busy={pageBusy === 'payroll'}
          onChange={(page) => void loadPayrollPage(page)}
        />

        {selectedPayroll ? (
          <div className="mt-4">
            <h3 className="mt-0">
              {t('hr.payrollLinesTitle', { number: selectedPayroll.number, year: selectedPayroll.year, month: String(selectedPayroll.month).padStart(2, '0') })}
            </h3>
            {selectedPayroll.lines.length === 0 ? (
              <p className="status-msg">{t('hr.emptyPayrollLines')}</p>
            ) : (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('common.employee')}</TableHead>
                    <TableHead className="num">{t('hr.lineBase')}</TableHead>
                    <TableHead className="num">{t('hr.lineOtHours')}</TableHead>
                    <TableHead className="num">{t('hr.lineOtPay')}</TableHead>
                    <TableHead className="num">{t('hr.lineUnpaidDays')}</TableHead>
                    <TableHead className="num">{t('hr.lineUnpaidDeduction')}</TableHead>
                    <TableHead className="num">{t('hr.lineGross')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {selectedPayroll.lines.map((line) => {
                    const emp = employeeMap.get(line.employeeId);
                    return (
                      <TableRow key={line.id}>
                        <TableCell>
                          {emp
                            ? `${emp.code} · ${emp.name}`
                            : line.employeeId.slice(0, 8)}
                        </TableCell>
                        <TableCell className="num">{line.baseSalary}</TableCell>
                        <TableCell className="num">{line.overtimeHours}</TableCell>
                        <TableCell className="num">{line.overtimePay}</TableCell>
                        <TableCell className="num">{line.unpaidLeaveDays}</TableCell>
                        <TableCell className="num">{line.unpaidLeaveDeduction}</TableCell>
                        <TableCell className="num">{line.grossPay}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
