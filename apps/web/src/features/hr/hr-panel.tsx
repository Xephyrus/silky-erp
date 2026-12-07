'use client';

import { useCallback, useEffect, useMemo, useState, type SubmitEvent } from 'react';
import {
  AttendanceStatus,
  EmployeeStatus,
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
  OrganizationDto,
  UserDto,
} from '@silky/contracts';
import {
  ApiError,
  attendanceApi,
  employeeApi,
  organizationApi,
  usersApi,
} from '../../lib/api';

const EMPLOYEE_STATUSES = Object.values(EmployeeStatus);
const ATTENDANCE_STATUSES = Object.values(AttendanceStatus);

const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  [AttendanceStatus.PRESENT]: '出勤',
  [AttendanceStatus.ABSENT]: '缺勤',
  [AttendanceStatus.HALF_DAY]: '半天',
  [AttendanceStatus.REMOTE]: '远程',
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

export function HrPanel() {
  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [records, setRecords] = useState<AttendanceRecordDto[]>([]);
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
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);

  const [attEmployeeId, setAttEmployeeId] = useState('');
  const [attWorkDate, setAttWorkDate] = useState(() => todayIsoDate());
  const [attStatus, setAttStatus] = useState<AttendanceStatus>(AttendanceStatus.PRESENT);
  const [attHours, setAttHours] = useState('');
  const [attNotes, setAttNotes] = useState('');
  const [attFrom, setAttFrom] = useState('');
  const [attTo, setAttTo] = useState('');
  const [attFilterEmployeeId, setAttFilterEmployeeId] = useState('');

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

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextOrgs, nextUsers, nextLiveEmployees, nextEmployees, pagedAttendance] =
        await Promise.all([
          organizationApi.listOrganizations(),
          usersApi.listUsers(),
          employeeApi.list(),
          showDeletedEmployees
            ? employeeApi.list({ deletedOnly: true })
            : Promise.resolve(null),
          attendanceApi.list({
            page: 1,
            pageSize: 50,
            employeeId: attFilterEmployeeId || undefined,
            from: attFrom || undefined,
            to: attTo || undefined,
          }),
        ]);
      setOrgs(nextOrgs);
      setUsers(nextUsers);
      setLiveEmployees(nextLiveEmployees);
      setEmployees(showDeletedEmployees ? (nextEmployees ?? []) : nextLiveEmployees);
      setRecords(pagedAttendance.items);
      setEmpOrgId((value) => value || nextOrgs[0]?.id || '');
      setAttEmployeeId(
        (value) =>
          value ||
          nextLiveEmployees.find((row) => row.status === EmployeeStatus.ACTIVE)?.id ||
          '',
      );
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [attFilterEmployeeId, attFrom, attTo, showDeletedEmployees]);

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
  }

  async function onSubmitEmployee(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!empCode.trim() || !empName.trim() || !empOrgId) {
      setError('请填写编码、名称并选择组织');
      return;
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

  if (!hasLoaded && loading) {
    return (
      <div className="page">
        <div className="page-header">
          <div>
            <h1>人事</h1>
            <p className="lede">员工主档与手工考勤日记录（Phase-lite）。</p>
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
            员工挂组织、可选关联登录用户；考勤按人按日手工录入（出勤/缺勤/半天/远程）。不做请假、打卡机与薪资。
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
    </div>
  );
}
