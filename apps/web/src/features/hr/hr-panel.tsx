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
  PayrollRunDto,
  UserDto,
} from '@silky/contracts';
import {
  ApiError,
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

const POLICY_LEAVE_TYPES = [
  LeaveType.ANNUAL,
  LeaveType.SICK,
  LeaveType.PERSONAL,
] as const;

const EMPLOYEE_STATUSES = Object.values(EmployeeStatus);
const ATTENDANCE_STATUSES = Object.values(AttendanceStatus);
const LEAVE_TYPES = Object.values(LeaveType);

const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  [AttendanceStatus.PRESENT]: '出勤',
  [AttendanceStatus.ABSENT]: '缺勤',
  [AttendanceStatus.HALF_DAY]: '半天',
  [AttendanceStatus.REMOTE]: '远程',
};

const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  [LeaveType.ANNUAL]: '年假',
  [LeaveType.SICK]: '病假',
  [LeaveType.PERSONAL]: '事假',
  [LeaveType.UNPAID]: '无薪假',
};

function errMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return '未登录或会话已失效，请重新登录';
    if (err.status === 403) return '权限不足（需要更高角色）';
    return err.message;
  }
  return err instanceof Error ? err.message : '操作失败';
}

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
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [records, setRecords] = useState<AttendanceRecordDto[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestDto[]>([]);
  const [leavePolicies, setLeavePolicies] = useState<LeavePolicyDto[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalanceDto[]>([]);
  const [overtimeRequests, setOvertimeRequests] = useState<OvertimeRequestDto[]>(
    [],
  );
  const [payrollRuns, setPayrollRuns] = useState<PayrollRunDto[]>([]);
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
      setLeavePolicies(nextPolicies);
      setOvertimeRequests(pagedOt.items);
      setPayrollRuns(pagedPayroll.items);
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
      const balanceEmp = balanceEmployeeId || firstActive;
      const yearNum = Number(balanceYear) || new Date().getFullYear();
      if (balanceEmp) {
        const nextBalances = await leaveBalanceApi.list({
          employeeId: balanceEmp,
          year: yearNum,
        });
        setLeaveBalances(nextBalances);
      } else {
        setLeaveBalances([]);
      }
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [
    attFilterEmployeeId,
    attFrom,
    attTo,
    balanceEmployeeId,
    balanceYear,
    showDeletedEmployees,
  ]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function resetEmployeeForm() {
    setEditingEmployeeId(null);
    setEmpCode('');
    setEmpName('');
    setEmpUserId('');
    setEmpStatus(EmployeeStatus.ACTIVE);
    setEmpHireDate('');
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
      setError('请填写编码、名称并选择组织');
      return;
    }
    let baseSalary: number | null | undefined;
    if (empBaseSalary.trim() === '') {
      baseSalary = null;
    } else {
      const n = Number(empBaseSalary);
      if (!Number.isFinite(n) || n < 0) {
        setError('月薪须为非负数');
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
        phone: empPhone.trim() || undefined,
        email: empEmail.trim() || undefined,
        notes: empNotes.trim() || undefined,
        baseSalary,
      };
      if (editingEmployeeId) {
        const updated = await employeeApi.update(editingEmployeeId, body);
        setMessage(`员工 ${updated.code} 已更新`);
      } else {
        const created = await employeeApi.create(body);
        setMessage(`员工 ${created.code} 已创建`);
      }
      resetEmployeeForm();
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteEmployee(row: EmployeeDto) {
    if (!window.confirm(`确认删除员工 ${row.code}？`)) return;
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await employeeApi.delete(row.id);
      setMessage(`员工 ${row.code} 已删除`);
      if (editingEmployeeId === row.id) resetEmployeeForm();
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setMessage(`员工 ${restored.code} 已恢复`);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateAttendance(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!attEmployeeId || !attWorkDate) {
      setError('请选择员工与工作日');
      return;
    }
    const hours =
      attHours.trim() === '' ? undefined : Number(attHours);
    if (hours !== undefined && (!Number.isFinite(hours) || hours < 0)) {
      setError('工时须为非负数');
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
      setMessage(`考勤 ${created.workDate} 已录入（${created.status}）`);
      setAttNotes('');
      setAttHours('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteAttendance(row: AttendanceRecordDto) {
    if (!window.confirm(`确认删除 ${row.workDate} 的考勤记录？`)) return;
    setBusyId(row.id);
    setError(null);
    setMessage(null);
    try {
      await attendanceApi.delete(row.id);
      setMessage('考勤记录已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateLeave(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!leaveEmployeeId || !leaveStart || !leaveEnd) {
      setError('请选择员工与请假起止日');
      return;
    }
    const days = Number(leaveDays);
    if (!Number.isFinite(days) || days <= 0) {
      setError('请假天数须为正数');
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
      setMessage(`请假单 ${created.number} 已创建（DRAFT）`);
      setLeaveReason('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('年额度须为正数');
      return;
    }
    setBusyId('create-policy');
    try {
      const created = await leavePolicyApi.create({
        leaveType: policyType,
        annualDays: days,
      });
      setMessage(
        `已配置 ${LEAVE_TYPE_LABELS[created.leaveType]} 年额度 ${created.annualDays} 天`,
      );
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeletePolicy(row: LeavePolicyDto) {
    if (
      !window.confirm(
        `确认删除 ${LEAVE_TYPE_LABELS[row.leaveType]} 年额度政策？`,
      )
    ) {
      return;
    }
    setBusyId(`del-policy-${row.id}`);
    setError(null);
    setMessage(null);
    try {
      await leavePolicyApi.delete(row.id);
      setMessage('假期政策已删除');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onLoadBalances() {
    if (!balanceEmployeeId) {
      setError('请选择员工查看余额');
      return;
    }
    const yearNum = Number(balanceYear);
    if (!Number.isInteger(yearNum) || yearNum < 2000) {
      setError('年份无效');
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
      setMessage(`已加载 ${yearNum} 年假期余额（${rows.length} 行）`);
    } catch (err) {
      setError(errMessage(err));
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
        if (!window.confirm(`确认删除请假单 ${row.number}？`)) return;
        await leaveRequestApi.delete(row.id);
        setMessage(`请假单 ${row.number} 已删除`);
      } else {
        const updated = await leaveRequestApi[action](row.id);
        setMessage(`请假单 ${updated.number} → ${updated.status}`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onCreateOvertime(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!otEmployeeId || !otWorkDate) {
      setError('请选择员工与加班日');
      return;
    }
    const hours = Number(otHours);
    if (!Number.isFinite(hours) || hours <= 0) {
      setError('加班小时须为正数');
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
      setMessage(`加班单 ${created.number} 已创建（DRAFT）`);
      setOtReason('');
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
        if (!window.confirm(`确认删除加班单 ${row.number}？`)) return;
        await overtimeRequestApi.delete(row.id);
        setMessage(`加班单 ${row.number} 已删除`);
      } else {
        const updated = await overtimeRequestApi[action](row.id);
        setMessage(`加班单 ${updated.number} → ${updated.status}`);
      }
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      setError('请填写有效年月');
      return;
    }
    setBusyId('create-payroll');
    try {
      const created = await payrollRunApi.create({ year, month });
      setMessage(`薪资运行 ${created.number} 已创建（${created.year}-${created.month}）`);
      setSelectedPayrollId(created.id);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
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
      if (action === 'cancel' && !window.confirm(`确认取消薪资运行 ${row.number}？`)) {
        return;
      }
      if (
        action === 'payout' &&
        !window.confirm(
          `确认出款薪资运行 ${row.number}？将生成 Dr 2211 / Cr 1001 凭证并置为 PAID。`,
        )
      ) {
        return;
      }
      const updated =
        action === 'payout'
          ? await payrollRunApi.payout(row.id, {})
          : await payrollRunApi[action](row.id);
      setMessage(`薪资运行 ${updated.number} → ${updated.status}`);
      setSelectedPayrollId(updated.id);
      await refresh();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (!hasLoaded && loading) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>人事</h1>
            <p className="lede">员工、考勤、请假/加班审批与简易月薪核算。</p>
          </div>
        </div>
        <StatusBanner error={error} message={message} loading="加载人事…" />
        <PageContentLoading />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>人事</h1>
          <p className="lede">
            员工月薪主档；手工考勤；请假/加班提交后进统一审批台（亦可在此批准/拒绝）；自然年假期额度（末步批准扣减）；按月简易薪资（底薪+加班−无薪假）；过账计提（Dr 6602 / Cr 2211）后可整单出款清应付（Dr 2211 / Cr 1001→PAID）。不做打卡机、社保代扣与按员工银行明细。
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          刷新
        </Button>
      </div>

      <StatusBanner
        message={message}
        error={error}
        loading={loading ? '加载人事…' : null}
      />

      <div className="panel">
        <div className="panel-toolbar">
          <h2>员工</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-employees"
              checked={showDeletedEmployees}
              onCheckedChange={(checked) => setShowDeletedEmployees(checked === true)}
            />
            <FieldLabel htmlFor="show-deleted-employees">显示已删除</FieldLabel>
          </Field>
        </div>

        {!showDeletedEmployees ? (
          <form className="form-grid mb-4" onSubmit={onSubmitEmployee}>
            <label>
              编码
              <Input
                className="field"
                value={empCode}
                onChange={(e) => setEmpCode(e.target.value)}
                required
              />
            </label>
            <label>
              姓名
              <Input
                className="field"
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                required
              />
            </label>
            <label>
              组织
              <NativeSelect
                className="w-full"
                value={empOrgId}
                onChange={(e) => setEmpOrgId(e.target.value)}
                required
              >
                <NativeSelectOption value="">选择组织</NativeSelectOption>
                {orgs.map((org) => (
                  <NativeSelectOption key={org.id} value={org.id}>
                    {org.code} · {org.name}
                    {org.type === 'DEPARTMENT' ? '（部门）' : ''}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              关联用户
              <NativeSelect
                className="w-full"
                value={empUserId}
                onChange={(e) => setEmpUserId(e.target.value)}
              >
                <NativeSelectOption value="">无</NativeSelectOption>
                {users.map((user) => (
                  <NativeSelectOption key={user.id} value={user.id}>
                    {user.email}
                    {user.isActive ? '' : '（停用）'}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              状态
              <NativeSelect
                className="w-full"
                value={empStatus}
                onChange={(e) => setEmpStatus(e.target.value as EmployeeStatus)}
              >
                {EMPLOYEE_STATUSES.map((status) => (
                  <NativeSelectOption key={status} value={status}>
                    {status}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              入职日
              <Input
                className="field"
                type="date"
                value={empHireDate}
                onChange={(e) => setEmpHireDate(e.target.value)}
              />
            </label>
            <label>
              月薪
              <Input
                className="field num"
                type="number"
                min="0"
                step="any"
                value={empBaseSalary}
                onChange={(e) => setEmpBaseSalary(e.target.value)}
                placeholder="空则不参与薪资"
              />
            </label>
            <label>
              电话
              <Input
                className="field"
                value={empPhone}
                onChange={(e) => setEmpPhone(e.target.value)}
              />
            </label>
            <label>
              邮箱
              <Input
                className="field"
                type="email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
              />
            </label>
            <label className="col-span-full">
              备注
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
                {editingEmployeeId ? '保存员工' : '新建员工'}
              </Button>
              {editingEmployeeId ? (
                <Button type="button" variant="secondary" onClick={resetEmployeeForm}>
                  取消编辑
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}

        {loading && !employees.length ? (
          <TableSkeleton />
        ) : employees.length === 0 ? (
          <p className="status-msg">
            {showDeletedEmployees ? '暂无已删除员工' : '暂无员工'}
          </p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>编码</TableHead>
                <TableHead>姓名</TableHead>
                <TableHead>组织</TableHead>
                <TableHead>用户</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="num">月薪</TableHead>
                <TableHead>入职日</TableHead>
                <TableHead>操作</TableHead>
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
                    <TableCell>
                      <div className="form-actions">
                        {showDeletedEmployees ? (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === row.id}
                            onClick={() => void onRestoreEmployee(row)}
                          >
                            恢复
                          </Button>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => startEditEmployee(row)}
                            >
                              编辑
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === row.id}
                              onClick={() => void onDeleteEmployee(row)}
                            >
                              删除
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
        <h2>考勤日记录</h2>
        <p className="status-msg mt-0">仅 ACTIVE 员工可录入；同一员工同一天不可重复。</p>
        <form className="form-grid mb-4" onSubmit={onCreateAttendance}>
          <label>
            员工
            <NativeSelect
              className="w-full"
              value={attEmployeeId}
              onChange={(e) => setAttEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择员工</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            工作日
            <Input
              className="field"
              type="date"
              value={attWorkDate}
              onChange={(e) => setAttWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            状态
            <NativeSelect
              className="w-full"
              value={attStatus}
              onChange={(e) => setAttStatus(e.target.value as AttendanceStatus)}
            >
              {ATTENDANCE_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {ATTENDANCE_STATUS_LABELS[status]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            工时
            <Input
              className="field num"
              type="number"
              min="0"
              step="any"
              value={attHours}
              onChange={(e) => setAttHours(e.target.value)}
              placeholder="可选"
            />
          </label>
          <label>
            备注
            <Input
              className="field"
              value={attNotes}
              onChange={(e) => setAttNotes(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-att'}>
              录入考勤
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
          <label>
            筛选员工
            <NativeSelect
              className="w-full"
              value={attFilterEmployeeId}
              onChange={(e) => setAttFilterEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">全部</NativeSelectOption>
              {liveEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            从
            <Input
              className="field"
              type="date"
              value={attFrom}
              onChange={(e) => setAttFrom(e.target.value)}
            />
          </label>
          <label>
            至
            <Input
              className="field"
              type="date"
              value={attTo}
              onChange={(e) => setAttTo(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" variant="secondary">
              应用筛选
            </Button>
          </div>
        </form>

        {loading && !records.length ? (
          <TableSkeleton />
        ) : records.length === 0 ? (
          <p className="status-msg">暂无考勤记录</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>工作日</TableHead>
                <TableHead>员工</TableHead>
                <TableHead>状态</TableHead>
                <TableHead className="num">工时</TableHead>
                <TableHead>备注</TableHead>
                <TableHead>操作</TableHead>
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
                        删除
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
        <h2>假期额度</h2>
        <p className="status-msg mt-0">
          按自然年授予；租户政策可被员工覆盖；批准有额度类型时扣减余额，取消已批准则退回；无薪假不走额度。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePolicy}>
          <label>
            类型
            <NativeSelect
              className="w-full"
              value={policyType}
              onChange={(e) => setPolicyType(e.target.value as LeaveType)}
            >
              {POLICY_LEAVE_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {LEAVE_TYPE_LABELS[type]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            年额度（天）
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
              保存政策
            </Button>
          </div>
        </form>
        {leavePolicies.length === 0 ? (
          <p className="status-msg">暂无假期政策（seed 默认可含年假）</p>
        ) : (
          <Table className="table mb-4">
            <TableHeader>
              <TableRow>
                <TableHead>类型</TableHead>
                <TableHead className="num">年额度</TableHead>
                <TableHead>操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leavePolicies.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{LEAVE_TYPE_LABELS[row.leaveType]}</TableCell>
                  <TableCell className="num">{row.annualDays}</TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busyId === `del-policy-${row.id}`}
                      onClick={() => void onDeletePolicy(row)}
                    >
                      删除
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
          <label>
            员工
            <NativeSelect
              className="w-full"
              value={balanceEmployeeId}
              onChange={(e) => setBalanceEmployeeId(e.target.value)}
            >
              <NativeSelectOption value="">选择员工</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            年份
            <Input
              className="field num"
              type="number"
              min="2000"
              step="1"
              value={balanceYear}
              onChange={(e) => setBalanceYear(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <Button
              type="submit"
              variant="secondary"
              disabled={busyId === 'load-balances'}
            >
              查询余额
            </Button>
          </div>
        </form>
        {leaveBalances.length === 0 ? (
          <p className="status-msg">尚未加载余额（或该年无额度行）</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>类型</TableHead>
                <TableHead>年</TableHead>
                <TableHead className="num">授予</TableHead>
                <TableHead className="num">已用</TableHead>
                <TableHead className="num">剩余</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaveBalances.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{LEAVE_TYPE_LABELS[row.leaveType]}</TableCell>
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
        <h2>请假单</h2>
        <p className="status-msg mt-0">
          DRAFT→SUBMITTED（挂 PENDING 审批）→APPROVED；拒绝/取消待审回 DRAFT；起止须同自然月；末步批准有额度类型时扣减余额；UNPAID
          计入薪资扣款。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateLeave}>
          <label>
            员工
            <NativeSelect
              className="w-full"
              value={leaveEmployeeId}
              onChange={(e) => setLeaveEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择员工</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            类型
            <NativeSelect
              className="w-full"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
            >
              {LEAVE_TYPES.map((type) => (
                <NativeSelectOption key={type} value={type}>
                  {LEAVE_TYPE_LABELS[type]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            开始
            <Input
              className="field"
              type="date"
              value={leaveStart}
              onChange={(e) => setLeaveStart(e.target.value)}
              required
            />
          </label>
          <label>
            结束
            <Input
              className="field"
              type="date"
              value={leaveEnd}
              onChange={(e) => setLeaveEnd(e.target.value)}
              required
            />
          </label>
          <label>
            天数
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
          <label>
            事由
            <Input
              className="field"
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-leave'}>
              新建请假
            </Button>
          </div>
        </form>

        {loading && !leaveRequests.length ? (
          <TableSkeleton />
        ) : leaveRequests.length === 0 ? (
          <p className="status-msg">暂无请假单</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>员工</TableHead>
                <TableHead>类型</TableHead>
                <TableHead>区间</TableHead>
                <TableHead className="num">天数</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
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
                    <TableCell>{LEAVE_TYPE_LABELS[row.leaveType] ?? row.leaveType}</TableCell>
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
                              提交
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `delete-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'delete')}
                            >
                              删除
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
                              批准
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `reject-leave-${row.id}`}
                              onClick={() => void runLeaveAction(row, 'reject')}
                            >
                              驳回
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
                            取消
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
      </div>

      <div className="panel">
        <h2>加班单</h2>
        <p className="status-msg mt-0">
          提交后进统一审批；已批准小时按 1.5× 时薪计入当月薪资（日薪=月薪/21.75，时薪=日薪/8）。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreateOvertime}>
          <label>
            员工
            <NativeSelect
              className="w-full"
              value={otEmployeeId}
              onChange={(e) => setOtEmployeeId(e.target.value)}
              required
            >
              <NativeSelectOption value="">选择员工</NativeSelectOption>
              {activeEmployees.map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {row.code} · {row.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label>
            加班日
            <Input
              className="field"
              type="date"
              value={otWorkDate}
              onChange={(e) => setOtWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            小时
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
          <label>
            事由
            <Input
              className="field"
              value={otReason}
              onChange={(e) => setOtReason(e.target.value)}
              placeholder="可选"
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'create-ot'}>
              新建加班
            </Button>
          </div>
        </form>

        {loading && !overtimeRequests.length ? (
          <TableSkeleton />
        ) : overtimeRequests.length === 0 ? (
          <p className="status-msg">暂无加班单</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>员工</TableHead>
                <TableHead>加班日</TableHead>
                <TableHead className="num">小时</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>操作</TableHead>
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
                              提交
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `delete-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'delete')}
                            >
                              删除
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
                              批准
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={busyId === `reject-ot-${row.id}`}
                              onClick={() => void runOtAction(row, 'reject')}
                            >
                              驳回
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
                            取消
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
      </div>

      <div className="panel">
        <h2>薪资运行</h2>
        <p className="status-msg mt-0">
          拉取 ACTIVE 且有月薪的员工生成行；DRAFT 可重算/过账/取消；过账写计提；POSTED 可整单出款→PAID；POSTED/PAID 后该月已批准请假/加班不可取消。
        </p>
        <form className="form-grid mb-4" onSubmit={onCreatePayroll}>
          <label>
            年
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
          <label>
            月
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
              创建薪资运行
            </Button>
          </div>
        </form>

        {loading && !payrollRuns.length ? (
          <TableSkeleton />
        ) : payrollRuns.length === 0 ? (
          <p className="status-msg">暂无薪资运行</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>单号</TableHead>
                <TableHead>年月</TableHead>
                <TableHead>状态</TableHead>
                <TableHead>过账/出款</TableHead>
                <TableHead>操作</TableHead>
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
                    {row.paidAt
                      ? `出款 ${row.paidAt}`
                      : row.postedAt
                        ? `过账 ${row.postedAt}`
                        : '—'}
                  </TableCell>
                  <TableCell>
                    <div className="form-actions">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setSelectedPayrollId(row.id)}
                      >
                        明细
                      </Button>
                      {row.status === PayrollRunStatus.DRAFT ? (
                        <>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busyId === `recalculate-pay-${row.id}`}
                            onClick={() => void runPayrollAction(row, 'recalculate')}
                          >
                            重算
                          </Button>
                          <Button
                            type="button"
                            disabled={busyId === `post-pay-${row.id}`}
                            onClick={() => void runPayrollAction(row, 'post')}
                          >
                            过账
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busyId === `cancel-pay-${row.id}`}
                            onClick={() => void runPayrollAction(row, 'cancel')}
                          >
                            取消
                          </Button>
                        </>
                      ) : null}
                      {row.status === PayrollRunStatus.POSTED ? (
                        <Button
                          type="button"
                          disabled={busyId === `payout-pay-${row.id}`}
                          onClick={() => void runPayrollAction(row, 'payout')}
                        >
                          出款
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {selectedPayroll ? (
          <div className="mt-4">
            <h3 className="mt-0">
              {selectedPayroll.number} 明细（{selectedPayroll.year}-
              {String(selectedPayroll.month).padStart(2, '0')}）
            </h3>
            {selectedPayroll.lines.length === 0 ? (
              <p className="status-msg">无薪资行（无 ACTIVE 有月薪员工）</p>
            ) : (
              <Table className="table">
                <TableHeader>
                  <TableRow>
                    <TableHead>员工</TableHead>
                    <TableHead className="num">底薪</TableHead>
                    <TableHead className="num">加班时</TableHead>
                    <TableHead className="num">加班费</TableHead>
                    <TableHead className="num">无薪假天</TableHead>
                    <TableHead className="num">无薪扣款</TableHead>
                    <TableHead className="num">应发</TableHead>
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
