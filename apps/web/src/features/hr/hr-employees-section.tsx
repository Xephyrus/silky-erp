'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SubmitEvent,
} from 'react';
import { EmployeeStatus } from '@silky/common';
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
  Textarea,
} from '@silky/ui';
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  EmployeeDto,
  OrganizationDto,
  PageMeta,
  UserDto,
  WorkShiftDto,
} from '@silky/contracts';
import type { MessageKey } from '@silky/i18n';
import {
  employeeApi,
  organizationApi,
  usersApi,
  workShiftApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { EMPLOYEE_STATUSES, EMPLOYEE_STATUS_KEYS } from './hr-constants';

export function HrEmployeesSection() {
  const t = useT();
  const employeeStatusLabel = useCallback(
    (status: EmployeeStatus) => t(EMPLOYEE_STATUS_KEYS[status]),
    [t],
  );

  const [employees, setEmployees] = useState<EmployeeDto[]>([]);
  const [employeePage, setEmployeePage] = useState(1);
  const [employeeMeta, setEmployeeMeta] = useState<PageMeta | null>(null);
  const [orgs, setOrgs] = useState<OrganizationDto[]>([]);
  const [users, setUsers] = useState<UserDto[]>([]);
  const [liveWorkShifts, setLiveWorkShifts] = useState<WorkShiftDto[]>([]);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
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
  const [empPieceRate, setEmpPieceRate] = useState('');
  const [empCommissionRate, setEmpCommissionRate] = useState('');
  const [empContributionBase, setEmpContributionBase] = useState('');
  const [empSiEmployeeRate, setEmpSiEmployeeRate] = useState('');
  const [empSiEmployerRate, setEmpSiEmployerRate] = useState('');
  const [empHfEmployeeRate, setEmpHfEmployeeRate] = useState('');
  const [empHfEmployerRate, setEmpHfEmployerRate] = useState('');
  const [empDefaultShiftId, setEmpDefaultShiftId] = useState('');
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);

  const orgMap = useMemo(() => new Map(orgs.map((row) => [row.id, row])), [orgs]);
  const userMap = useMemo(() => new Map(users.map((row) => [row.id, row])), [users]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [nextOrgs, nextUsers, nextEmployees, liveShiftPage] = await Promise.all([
        organizationApi.listOrganizations(),
        usersApi.listUsers({ page: 1, pageSize: 100 }).then((paged) => paged.items),
        employeeApi.list({
          page: 1,
          pageSize: 20,
          deletedOnly: showDeletedEmployees || undefined,
        }),
        workShiftApi
          .list({ page: 1, pageSize: 100 })
          .catch(() => ({
            items: [] as WorkShiftDto[],
            meta: { page: 1, pageSize: 100, total: 0, totalPages: 1 },
          })),
      ]);
      setOrgs(nextOrgs);
      setUsers(nextUsers);
      setEmployees(nextEmployees.items);
      setEmployeePage(1);
      setEmployeeMeta(nextEmployees.meta);
      setLiveWorkShifts(liveShiftPage.items);
      setEmpOrgId((value) => value || nextOrgs[0]?.id || '');
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [showDeletedEmployees, t]);

  async function loadEmployeePage(page: number) {
    setPageBusy('employees');
    setError(null);
    try {
      const paged = await employeeApi.list({
        page,
        pageSize: 20,
        deletedOnly: showDeletedEmployees || undefined,
      });
      setEmployees(paged.items);
      setEmployeePage(page);
      setEmployeeMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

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
    setEmpTerminationDate('');
    setEmpPhone('');
    setEmpEmail('');
    setEmpNotes('');
    setEmpBaseSalary('');
    setEmpPieceRate('');
    setEmpCommissionRate('');
    setEmpContributionBase('');
    setEmpSiEmployeeRate('');
    setEmpSiEmployerRate('');
    setEmpHfEmployeeRate('');
    setEmpHfEmployerRate('');
    setEmpDefaultShiftId('');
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
    setEmpBaseSalary(row.baseSalary == null ? '' : String(row.baseSalary));
    setEmpPieceRate(row.pieceRate == null ? '' : String(row.pieceRate));
    setEmpCommissionRate(row.commissionRate == null ? '' : String(row.commissionRate));
    setEmpContributionBase(row.contributionBase == null ? '' : String(row.contributionBase));
    setEmpSiEmployeeRate(row.siEmployeeRate == null ? '' : String(row.siEmployeeRate));
    setEmpSiEmployerRate(row.siEmployerRate == null ? '' : String(row.siEmployerRate));
    setEmpHfEmployeeRate(row.hfEmployeeRate == null ? '' : String(row.hfEmployeeRate));
    setEmpHfEmployerRate(row.hfEmployerRate == null ? '' : String(row.hfEmployerRate));
    setEmpDefaultShiftId(row.defaultShiftId ?? '');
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
    let pieceRate: number | null | undefined;
    if (empPieceRate.trim() === '') {
      pieceRate = null;
    } else {
      const n = Number(empPieceRate);
      if (!Number.isFinite(n) || n < 0) {
        setError(t('hr.pieceRateNonNegative'));
        return;
      }
      pieceRate = n;
    }
    let commissionRate: number | null | undefined;
    if (empCommissionRate.trim() === '') {
      commissionRate = null;
    } else {
      const n = Number(empCommissionRate);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        setError(t('hr.commissionRateRange'));
        return;
      }
      commissionRate = n;
    }
    let contributionBase: number | null | undefined;
    if (empContributionBase.trim() === '') {
      contributionBase = null;
    } else {
      const n = Number(empContributionBase);
      if (!Number.isFinite(n) || n < 0) {
        setError(t('hr.contributionBaseNonNegative'));
        return;
      }
      contributionBase = n;
    }
    const parsePercent = (raw: string, errorKey: MessageKey): number | null | undefined => {
      if (raw.trim() === '') return null;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        setError(t(errorKey));
        return undefined;
      }
      return n;
    };
    const siEmployeeRate = parsePercent(empSiEmployeeRate, 'hr.siRateRange');
    if (siEmployeeRate === undefined) return;
    const siEmployerRate = parsePercent(empSiEmployerRate, 'hr.siRateRange');
    if (siEmployerRate === undefined) return;
    const hfEmployeeRate = parsePercent(empHfEmployeeRate, 'hr.hfRateRange');
    if (hfEmployeeRate === undefined) return;
    const hfEmployerRate = parsePercent(empHfEmployerRate, 'hr.hfRateRange');
    if (hfEmployerRate === undefined) return;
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
        pieceRate,
        commissionRate,
        contributionBase,
        siEmployeeRate,
        siEmployerRate,
        hfEmployeeRate,
        hfEmployerRate,
        defaultShiftId: empDefaultShiftId || null,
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
        <div className="panel-toolbar">
          <h2>{t('hr.employeesTitle')}</h2>
          <Field orientation="horizontal" className="w-auto items-center gap-2">
            <Checkbox
              id="show-deleted-employees"
              checked={showDeletedEmployees}
              onCheckedChange={(checked) => setShowDeletedEmployees(checked === true)}
            />
            <FieldLabel
              htmlFor="show-deleted-employees"
              className="h-4 items-center leading-none"
            >
              {t('hr.showDeleted')}
            </FieldLabel>
          </Field>
        </div>

        {!showDeletedEmployees ? (
          <form className="form-grid mb-4" onSubmit={onSubmitEmployee}>
            <label>
              {t('common.code')}
              <Input
                value={empCode}
                onChange={(e) => setEmpCode(e.target.value)}
                required
              />
            </label>
            <label>
              {t('common.name')}
              <Input
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                required
              />
            </label>
            <label>
              {t('rbac.organization')}
              <NativeSelect className="w-full"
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
            <label>
              {t('hr.linkedUser')}
              <NativeSelect className="w-full"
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
            <label>
              {t('common.status')}
              <NativeSelect className="w-full"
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
            <label>
              {t('hr.hireDate')}
              <Input
                type="date"
                value={empHireDate}
                onChange={(e) => setEmpHireDate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.terminationDate')}
              <Input
                type="date"
                value={empTerminationDate}
                onChange={(e) => setEmpTerminationDate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.baseSalary')}
              <Input className="num"
                type="number"
                min="0"
                step="any"
                value={empBaseSalary}
                onChange={(e) => setEmpBaseSalary(e.target.value)}
                placeholder={t('hr.baseSalaryPlaceholder')}
              />
            </label>
            <label>
              {t('hr.pieceRate')}
              <Input className="num"
                type="number"
                min="0"
                step="any"
                value={empPieceRate}
                onChange={(e) => setEmpPieceRate(e.target.value)}
                placeholder={t('hr.pieceRatePlaceholder')}
              />
            </label>
            <label>
              {t('hr.commissionRate')}
              <Input className="num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empCommissionRate}
                onChange={(e) => setEmpCommissionRate(e.target.value)}
                placeholder={t('hr.commissionRatePlaceholder')}
              />
            </label>
            <label>
              {t('hr.contributionBase')}
              <Input className="num"
                type="number"
                min="0"
                step="any"
                value={empContributionBase}
                onChange={(e) => setEmpContributionBase(e.target.value)}
                placeholder={t('hr.contributionBasePlaceholder')}
              />
            </label>
            <label>
              {t('hr.siEmployeeRate')}
              <Input className="num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empSiEmployeeRate}
                onChange={(e) => setEmpSiEmployeeRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.siEmployerRate')}
              <Input className="num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empSiEmployerRate}
                onChange={(e) => setEmpSiEmployerRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.hfEmployeeRate')}
              <Input className="num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empHfEmployeeRate}
                onChange={(e) => setEmpHfEmployeeRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.hfEmployerRate')}
              <Input className="num"
                type="number"
                min="0"
                max="100"
                step="any"
                value={empHfEmployerRate}
                onChange={(e) => setEmpHfEmployerRate(e.target.value)}
              />
            </label>
            <label>
              {t('hr.shift.defaultShift')}
              <NativeSelect className="w-full"
                value={empDefaultShiftId}
                onChange={(e) => setEmpDefaultShiftId(e.target.value)}
              >
                <NativeSelectOption value="">{t('hr.shift.none')}</NativeSelectOption>
                {liveWorkShifts.map((row) => (
                  <NativeSelectOption key={row.id} value={row.id}>
                    {row.code} · {row.name}
                    {row.isActive ? '' : ` (${t('common.inactive')})`}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label>
              {t('common.phone')}
              <Input
                value={empPhone}
                onChange={(e) => setEmpPhone(e.target.value)}
              />
            </label>
            <label>
              {t('common.email')}
              <Input
                type="email"
                value={empEmail}
                onChange={(e) => setEmpEmail(e.target.value)}
              />
            </label>
            <label className="col-span-full">
              {t('common.notes')}
              <Input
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
                <TableHead className="num">{t('hr.pieceRate')}</TableHead>
                <TableHead className="num">{t('hr.commissionRate')}</TableHead>
                <TableHead className="num">{t('hr.siEmployeeRate')}</TableHead>
                <TableHead className="num">{t('hr.hfEmployeeRate')}</TableHead>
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
                    <TableCell>
                      {user ? user.email : row.userId ? row.userId.slice(0, 8) : '—'}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="num">
                      {row.baseSalary == null ? '—' : row.baseSalary}
                    </TableCell>
                    <TableCell className="num">
                      {row.pieceRate == null ? '—' : row.pieceRate}
                    </TableCell>
                    <TableCell className="num">
                      {row.commissionRate == null ? '—' : row.commissionRate}
                    </TableCell>
                    <TableCell className="num">
                      {row.siEmployeeRate == null ? '—' : row.siEmployeeRate}
                    </TableCell>
                    <TableCell className="num">
                      {row.hfEmployeeRate == null ? '—' : row.hfEmployeeRate}
                    </TableCell>
                    <TableCell className="mono">{row.hireDate ?? '—'}</TableCell>
                    <TableCell className="mono">{row.terminationDate ?? '—'}</TableCell>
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
                              variant="secondary"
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
        <Pager
          page={employeePage}
          totalPages={employeeMeta?.totalPages ?? 1}
          total={employeeMeta?.total ?? employees.length}
          busy={pageBusy === 'employees'}
          onChange={(page) => void loadEmployeePage(page)}
        />
      </div>
    </div>
  );
}
