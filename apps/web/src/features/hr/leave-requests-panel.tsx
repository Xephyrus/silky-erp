'use client';

import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { LeaveDaySession, LeaveRequestStatus, LeaveType } from '@silky/common';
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
import type { EmployeeDto, LeaveRequestDto, PageMeta } from '@silky/contracts';
import { Pager } from '../../components/pager';
import { TableSkeleton } from '../../components/page-loading';
import { StatusBadge } from '../../components/status-badge';
import { leaveRequestApi } from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import {
  LEAVE_DAY_SESSION_KEYS,
  LEAVE_DAY_SESSIONS,
  LEAVE_TYPE_KEYS,
  LEAVE_TYPES,
  todayIsoDate,
} from './hr-constants';

type LeaveRequestsPanelProps = {
  leaveRequests: LeaveRequestDto[];
  leavePage: number;
  leaveMeta: PageMeta | null;
  pageBusy: boolean;
  loading: boolean;
  activeEmployees: EmployeeDto[];
  employeeMap: Map<string, EmployeeDto>;
  onRefresh: () => Promise<void>;
  onMessage: (message: string | null) => void;
  onError: (error: string | null) => void;
  onLoadPage: (page: number) => void;
};

export function LeaveRequestsPanel({
  leaveRequests,
  leavePage,
  leaveMeta,
  pageBusy,
  loading,
  activeEmployees,
  employeeMap,
  onRefresh,
  onMessage,
  onError,
  onLoadPage,
}: LeaveRequestsPanelProps) {
  const t = useT();
  const leaveTypeLabel = useCallback((type: LeaveType) => t(LEAVE_TYPE_KEYS[type]), [t]);
  const daySessionLabel = useCallback(
    (session: LeaveDaySession) => t(LEAVE_DAY_SESSION_KEYS[session]),
    [t],
  );

  const [busyId, setBusyId] = useState<string | null>(null);
  const [leaveEmployeeId, setLeaveEmployeeId] = useState('');
  const [leaveType, setLeaveType] = useState<LeaveType>(LeaveType.ANNUAL);
  const [leaveStart, setLeaveStart] = useState(() => todayIsoDate());
  const [leaveEnd, setLeaveEnd] = useState(() => todayIsoDate());
  const [leaveDays, setLeaveDays] = useState('1');
  const [leaveDaySession, setLeaveDaySession] = useState<LeaveDaySession>(LeaveDaySession.FULL);
  const [leaveReason, setLeaveReason] = useState('');
  const halfDaySession =
    leaveDaySession === LeaveDaySession.AM || leaveDaySession === LeaveDaySession.PM;

  useEffect(() => {
    setLeaveEmployeeId((value) => value || activeEmployees[0]?.id || '');
  }, [activeEmployees]);

  useEffect(() => {
    if (!halfDaySession) return;
    setLeaveEnd(leaveStart);
    setLeaveDays('0.5');
  }, [halfDaySession, leaveStart]);

  async function onCreateLeave(event: SubmitEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    if (!leaveEmployeeId || !leaveStart || !leaveEnd) {
      onError(t('hr.leaveEmployeeDatesRequired'));
      return;
    }
    const endDate = halfDaySession ? leaveStart : leaveEnd;
    const days = halfDaySession ? 0.5 : Number(leaveDays);
    if (!Number.isFinite(days) || days <= 0) {
      onError(t('hr.leaveDaysPositive'));
      return;
    }
    setBusyId('create-leave');
    try {
      const created = await leaveRequestApi.create({
        employeeId: leaveEmployeeId,
        leaveType,
        startDate: leaveStart,
        endDate,
        days,
        daySession: leaveDaySession,
        reason: leaveReason.trim() || undefined,
      });
      onMessage(t('hr.leaveCreated', { number: created.number }));
      setLeaveReason('');
      await onRefresh();
    } catch (err) {
      onError(formatPanelError(err, t));
    } finally {
      setBusyId(null);
    }
  }

  async function runLeaveAction(
    row: LeaveRequestDto,
    action: 'submit' | 'approve' | 'reject' | 'cancel' | 'delete',
  ) {
    setBusyId(`${action}-leave-${row.id}`);
    onError(null);
    onMessage(null);
    try {
      if (action === 'delete') {
        if (!window.confirm(t('hr.confirmDeleteLeave', { number: row.number }))) {
          return;
        }
        await leaveRequestApi.delete(row.id);
        onMessage(t('hr.leaveDeleted', { number: row.number }));
      } else {
        const updated = await leaveRequestApi[action](row.id);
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
      <h2>{t('hr.leaveTitle')}</h2>
      <p className="status-msg mt-0">{t('hr.leaveLede')}</p>
      <form className="form-grid mb-4" onSubmit={onCreateLeave}>
        <label>
          {t('common.employee')}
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
        <label>
          {t('common.type')}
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
            value={halfDaySession ? leaveStart : leaveEnd}
            onChange={(e) => setLeaveEnd(e.target.value)}
            required
            disabled={halfDaySession}
          />
        </label>
        <label>
          {t('hr.daySession')}
          <NativeSelect
            className="w-full"
            value={leaveDaySession}
            onChange={(e) => setLeaveDaySession(e.target.value as LeaveDaySession)}
          >
            {LEAVE_DAY_SESSIONS.map((session) => (
              <NativeSelectOption key={session} value={session}>
                {daySessionLabel(session)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <label>
          {t('hr.days')}
          <Input
            className="num"
            type="number"
            min="0.5"
            step="0.5"
            value={halfDaySession ? '0.5' : leaveDays}
            onChange={(e) => setLeaveDays(e.target.value)}
            required
            disabled={halfDaySession}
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
              <TableHead>{t('hr.daySession')}</TableHead>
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
                  <TableCell>{daySessionLabel(row.daySession ?? LeaveDaySession.FULL)}</TableCell>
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
        busy={pageBusy}
        onChange={onLoadPage}
      />
    </div>
  );
}
