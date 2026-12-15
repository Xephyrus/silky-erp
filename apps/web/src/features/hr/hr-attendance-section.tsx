'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type SubmitEvent,
} from 'react';
import { AttendanceStatus, EmployeeStatus, PunchVendorFormat } from '@silky/common';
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
import { PageContentLoading, TableSkeleton } from '../../components/page-loading';
import { Pager } from '../../components/pager';
import { StatusBanner } from '../../components/status-banner';
import { StatusBadge } from '../../components/status-badge';
import type {
  AttendanceRecordDto,
  EmployeeDto,
  PageMeta,
  PunchDeviceDto,
  PunchEventDto,
} from '@silky/contracts';
import {
  attendanceApi,
  employeeApi,
  punchApi,
  punchDeviceApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  ATTENDANCE_STATUSES,
  ATTENDANCE_STATUS_KEYS,
  VENDOR_FORMAT_KEYS,
  VENDOR_FORMATS,
  todayIsoDate,
} from './hr-constants';

export function HrAttendanceSection() {
  const t = useT();
  const attendanceStatusLabel = useCallback(
    (status: AttendanceStatus) => t(ATTENDANCE_STATUS_KEYS[status]),
    [t],
  );

  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [records, setRecords] = useState<AttendanceRecordDto[]>([]);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [attEmployeeId, setAttEmployeeId] = useState('');
  const [attWorkDate, setAttWorkDate] = useState(() => todayIsoDate());
  const [attStatus, setAttStatus] = useState<AttendanceStatus>(AttendanceStatus.PRESENT);
  const [attHours, setAttHours] = useState('');
  const [attNotes, setAttNotes] = useState('');
  const [attFrom, setAttFrom] = useState('');
  const [attTo, setAttTo] = useState('');
  const [attFilterEmployeeId, setAttFilterEmployeeId] = useState('');
  const [punchCsv, setPunchCsv] = useState('employeeCode,punchedAt,externalKey\n');
  const [punches, setPunches] = useState<PunchEventDto[]>([]);
  const [punchDevices, setPunchDevices] = useState<PunchDeviceDto[]>([]);
  const [punchDevicePage, setPunchDevicePage] = useState(1);
  const [punchDeviceMeta, setPunchDeviceMeta] = useState<PageMeta | null>(null);
  const [editingDeviceId, setEditingDeviceId] = useState<string | null>(null);
  const [deviceCode, setDeviceCode] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [deviceFormat, setDeviceFormat] = useState<PunchVendorFormat>(PunchVendorFormat.GENERIC);
  const [deviceActive, setDeviceActive] = useState(true);
  const [lastDeviceToken, setLastDeviceToken] = useState<string | null>(null);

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
      const [nextLiveEmployees, pagedAttendance, pagedPunches, pagedDevices] = await Promise.all([
        employeeApi.list({ page: 1, pageSize: 100 }),
        attendanceApi.list({
          page: 1,
          pageSize: 20,
          employeeId: attFilterEmployeeId || undefined,
          from: attFrom || undefined,
          to: attTo || undefined,
        }),
        punchApi.list({ page: 1, pageSize: 20 }),
        punchDeviceApi
          .list({ page: 1, pageSize: 20 })
          .catch(() => ({
            items: [] as PunchDeviceDto[],
            meta: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
          })),
      ]);
      setLiveEmployees(nextLiveEmployees.items);
      setRecords(pagedAttendance.items);
      setPunches(pagedPunches.items);
      setPunchDevices(pagedDevices.items);
      setPunchDevicePage(1);
      setPunchDeviceMeta(pagedDevices.meta);
      const firstActive =
        nextLiveEmployees.items.find((row) => row.status === EmployeeStatus.ACTIVE)?.id || '';
      setAttEmployeeId((value) => value || firstActive);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [attFilterEmployeeId, attFrom, attTo, t]);

  async function loadPunchDevicesPage(page: number) {
    setPageBusy('punch-devices');
    setError(null);
    try {
      const paged = await punchDeviceApi.list({ page, pageSize: 20 });
      setPunchDevices(paged.items);
      setPunchDevicePage(page);
      setPunchDeviceMeta(paged.meta);
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setPageBusy(null);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onCreateAttendance(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!attEmployeeId || !attWorkDate) {
      setError(t('hr.attendanceEmployeeDateRequired'));
      return;
    }
    const hours = attHours.trim() === '' ? undefined : Number(attHours);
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

  async function onImportPunches(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!punchCsv.trim()) {
      setError(t('hr.punch.csvRequired'));
      return;
    }
    setBusyId('import-punches');
    try {
      const result = await punchApi.import({ csv: punchCsv });
      setMessage(
        t('hr.punch.imported', {
          imported: result.imported,
          skipped: result.skipped,
          attendance: result.attendanceUpserted,
          errors: result.errors.length,
        }),
      );
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  function resetDeviceForm() {
    setEditingDeviceId(null);
    setDeviceCode('');
    setDeviceName('');
    setDeviceFormat(PunchVendorFormat.GENERIC);
    setDeviceActive(true);
  }

  function startEditDevice(row: PunchDeviceDto) {
    setEditingDeviceId(row.id);
    setDeviceCode(row.code);
    setDeviceName(row.name);
    setDeviceFormat(row.vendorFormat as PunchVendorFormat);
    setDeviceActive(row.isActive);
    setLastDeviceToken(null);
  }

  async function onSubmitDevice(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!deviceCode.trim() || !deviceName.trim()) {
      setError(t('hr.punch.device.codeNameRequired'));
      return;
    }
    setBusyId('save-device');
    try {
      const body = {
        code: deviceCode.trim(),
        name: deviceName.trim(),
        vendorFormat: deviceFormat,
        isActive: deviceActive,
      };
      if (editingDeviceId) {
        const updated = await punchDeviceApi.update(editingDeviceId, body);
        setMessage(t('hr.punch.device.updated', { code: updated.code }));
        setLastDeviceToken(null);
      } else {
        const created = await punchDeviceApi.create(body);
        setMessage(t('hr.punch.device.created', { code: created.code }));
        setLastDeviceToken(created.plainToken);
      }
      resetDeviceForm();
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onRotateDeviceToken(row: PunchDeviceDto) {
    setError(null);
    setMessage(null);
    setBusyId(`rotate-${row.id}`);
    try {
      const rotated = await punchDeviceApi.rotateToken(row.id);
      setLastDeviceToken(rotated.plainToken);
      setMessage(t('hr.punch.device.tokenRotated', { code: rotated.code }));
      await refresh();
    } catch (err) {
      setError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function onDeleteDevice(row: PunchDeviceDto) {
    if (!window.confirm(t('hr.punch.device.confirmDelete', { code: row.code }))) {
      return;
    }
    setError(null);
    setMessage(null);
    setBusyId(row.id);
    try {
      await punchDeviceApi.delete(row.id);
      setMessage(t('hr.punch.device.deleted'));
      if (editingDeviceId === row.id) resetDeviceForm();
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
        <h2>{t('hr.attendanceTitle')}</h2>
        <p className="status-msg mt-0">{t('hr.attendanceLede')}</p>
        <form className="form-grid mb-4" onSubmit={onCreateAttendance}>
          <label>
            {t('common.employee')}
            <NativeSelect className="w-full"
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
          <label>
            {t('hr.workDate')}
            <Input
              type="date"
              value={attWorkDate}
              onChange={(e) => setAttWorkDate(e.target.value)}
              required
            />
          </label>
          <label>
            {t('common.status')}
            <NativeSelect className="w-full"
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
          <label>
            {t('hr.hours')}
            <Input className="num"
              type="number"
              min="0"
              step="any"
              value={attHours}
              onChange={(e) => setAttHours(e.target.value)}
              placeholder={t('common.optional')}
            />
          </label>
          <label>
            {t('common.notes')}
            <Input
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
          <label>
            {t('hr.filterEmployee')}
            <NativeSelect className="w-full"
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
          <label>
            {t('common.from')}
            <Input
              type="date"
              value={attFrom}
              onChange={(e) => setAttFrom(e.target.value)}
            />
          </label>
          <label>
            {t('common.to')}
            <Input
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
                        variant="secondary"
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
        <h2>{t('hr.punch.device.title')}</h2>
        <p className="status-msg mt-0">{t('hr.punch.device.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onSubmitDevice(e)}>
          <label>
            {t('hr.punch.device.code')}
            <Input
              value={deviceCode}
              onChange={(e) => setDeviceCode(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.punch.device.name')}
            <Input
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              required
            />
          </label>
          <label>
            {t('hr.punch.device.format')}
            <NativeSelect className="w-full"
              value={deviceFormat}
              onChange={(e) => setDeviceFormat(e.target.value as PunchVendorFormat)}
            >
              {VENDOR_FORMATS.map((fmt) => (
                <NativeSelectOption key={fmt} value={fmt}>
                  {t(VENDOR_FORMAT_KEYS[fmt])}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={deviceActive}
              onCheckedChange={(checked) => setDeviceActive(checked === true)}
            />
            {t('hr.punch.device.active')}
          </label>
          <div className="form-actions col-span-full">
            <Button type="submit" disabled={busyId === 'save-device'}>
              {editingDeviceId ? t('hr.punch.device.save') : t('hr.punch.device.create')}
            </Button>
            {editingDeviceId ? (
              <Button type="button" variant="secondary" onClick={resetDeviceForm}>
                {t('common.cancel')}
              </Button>
            ) : null}
          </div>
        </form>
        {lastDeviceToken ? (
          <p className="status-msg mono">
            {t('hr.punch.device.tokenOnce', { token: lastDeviceToken })}
          </p>
        ) : null}
        <p className="status-msg mt-0">{t('hr.punch.device.ingestHint')}</p>
        {punchDevices.length === 0 ? (
          <p className="status-msg">{t('hr.punch.device.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.punch.device.code')}</TableHead>
                <TableHead>{t('hr.punch.device.name')}</TableHead>
                <TableHead>{t('hr.punch.device.format')}</TableHead>
                <TableHead>{t('hr.punch.device.active')}</TableHead>
                <TableHead>{t('common.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {punchDevices.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="mono">{row.code}</TableCell>
                  <TableCell>{row.name}</TableCell>
                  <TableCell>
                    {t(VENDOR_FORMAT_KEYS[row.vendorFormat as PunchVendorFormat])}
                  </TableCell>
                  <TableCell>{row.isActive ? t('common.yes') : t('common.no')}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === row.id}
                        onClick={() => startEditDevice(row)}
                      >
                        {t('common.edit')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === `rotate-${row.id}`}
                        onClick={() => void onRotateDeviceToken(row)}
                      >
                        {t('hr.punch.device.rotateToken')}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busyId === row.id}
                        onClick={() => void onDeleteDevice(row)}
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
          page={punchDevicePage}
          totalPages={punchDeviceMeta?.totalPages ?? 1}
          total={punchDeviceMeta?.total ?? punchDevices.length}
          busy={pageBusy === 'punch-devices'}
          onChange={(page) => void loadPunchDevicesPage(page)}
        />
      </div>

      <div className="panel">
        <h2>{t('hr.punch.title')}</h2>
        <p className="status-msg mt-0">{t('hr.punch.lede')}</p>
        <form className="form-grid mb-4" onSubmit={(e) => void onImportPunches(e)}>
          <label className="col-span-full">
            {t('hr.punch.csv')}
            <Textarea className="font-mono"
              rows={6}
              value={punchCsv}
              onChange={(e) => setPunchCsv(e.target.value)}
              placeholder={t('hr.punch.csvPlaceholder')}
            />
          </label>
          <div className="form-actions">
            <Button type="submit" disabled={busyId === 'import-punches'}>
              {t('hr.punch.import')}
            </Button>
          </div>
        </form>
        {punches.length === 0 ? (
          <p className="status-msg">{t('hr.punch.empty')}</p>
        ) : (
          <Table className="table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('hr.punch.punchedAt')}</TableHead>
                <TableHead>{t('hr.workDate')}</TableHead>
                <TableHead>{t('common.employee')}</TableHead>
                <TableHead>{t('hr.punch.source')}</TableHead>
                <TableHead>{t('hr.punch.externalKey')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {punches.map((row) => {
                const emp = employeeMap.get(row.employeeId);
                return (
                  <TableRow key={row.id}>
                    <TableCell className="mono">{row.punchedAt}</TableCell>
                    <TableCell className="mono">{row.workDate}</TableCell>
                    <TableCell>
                      {emp ? `${emp.code} · ${emp.name}` : row.employeeId.slice(0, 8)}
                    </TableCell>
                    <TableCell className="mono">{row.source}</TableCell>
                    <TableCell className="mono">{row.externalKey ?? '—'}</TableCell>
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
