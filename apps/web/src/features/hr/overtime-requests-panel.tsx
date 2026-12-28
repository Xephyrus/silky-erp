'use client';

import { useEffect, useState, type SubmitEvent } from 'react';
import { OvertimeRequestStatus } from '@silky/common';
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
import type { EmployeeDto, OvertimeRequestDto, PageMeta } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { TableSkeleton } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import { overtimeRequestApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { todayIsoDate } from './hr-constants';

type OvertimeRequestsPanelProps = {
  overtimeRequests: OvertimeRequestDto[];
  otPage: number;
  otMeta: PageMeta | null;
  pageBusy: boolean;
  loading: boolean;
  activeEmployees: EmployeeDto[];
  employeeMap: Map<string, EmployeeDto>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function OvertimeRequestsPanel({
  overtimeRequests,
  otPage,
  otMeta,
  pageBusy,
  loading,
  activeEmployees,
  employeeMap,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: OvertimeRequestsPanelProps) {
  const t = useT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [otEmployeeId, setOtEmployeeId] = useState('');
  const [otWorkDate, setOtWorkDate] = useState(() => todayIsoDate());
  const [otHours, setOtHours] = useState('2');
  const [otReason, setOtReason] = useState('');

  useEffect(() => {
    setOtEmployeeId((value) => value || activeEmployees[0]?.id || '');
  }, [activeEmployees]);

  async function onCreateOvertime(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    if (!otEmployeeId || !otWorkDate) {
      onError(t('hr.otEmployeeDateRequired'));
      return;
    }
    const hours = Number(otHours);
    if (!Number.isFinite(hours) || hours <= 0) {
      onError(t('hr.otHoursPositive'));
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
      onMessage(t('hr.otCreated', { number: created.number }));
      setOtReason('');
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runOtAction(
    row: OvertimeRequestDto,
    action: 'submit' | 'approve' | 'reject' | 'cancel' | 'delete',
  ) {
    setBusyId(`${action}-ot-${row.id}`);
    onError(null);
    onMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('hr.confirmDeleteOt', { number: row.number }))) {
          return;
        }
        await overtimeRequestApi.delete(row.id);
        onMessage(t('hr.otDeleted', { number: row.number }));
      } else {
        const updated = await overtimeRequestApi[action](row.id);
        onMessage(
          t('hr.statusChanged', {
            number: updated.number,
            status: updated.status,
          }),
        );
      }
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel">
      <h2>{t('hr.overtimeTitle')}</h2>
      <p className="status-msg mt-0">{t('hr.overtimeLede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreateOvertime}>
        <label>
          {t('common.employee')}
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
          <Input
            className="num"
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
        busy={pageBusy}
        onChange={onLoadPage}
      />
    </div>
  );
}
