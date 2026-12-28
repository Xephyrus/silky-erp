'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmployeeStatus } from '@silky/common';
import { Button } from '@silky/ui';
import type {
  EmployeeDto,
  LeavePolicyDto,
  LeaveRequestDto,
  OvertimeRequestDto,
  PageMeta,
} from '@silky/contracts';
import { PageContentLoading } from '../../components/page-loading';
import { StatusBanner } from '../../components/status-banner';
import {
  employeeApi,
  leavePolicyApi,
  leaveRequestApi,
  overtimeRequestApi,
} from '../../lib/api';
import { formatPanelError } from '../i18n/format-panel-error';
import { useT } from '../i18n/locale-provider';
import { LeaveBalancesPanel } from './leave-balances-panel';
import { LeaveRequestsPanel } from './leave-requests-panel';
import { OvertimeRequestsPanel } from './overtime-requests-panel';

export function HrLeaveSection() {
  const t = useT();

  const [liveEmployees, setLiveEmployees] = useState<EmployeeDto[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestDto[]>([]);
  const [leavePage, setLeavePage] = useState(1);
  const [leaveMeta, setLeaveMeta] = useState<PageMeta | null>(null);
  const [pageBusy, setPageBusy] = useState<string | null>(null);
  const [leavePolicies, setLeavePolicies] = useState<LeavePolicyDto[]>([]);
  const [leavePolicyPage, setLeavePolicyPage] = useState(1);
  const [leavePolicyMeta, setLeavePolicyMeta] = useState<PageMeta | null>(null);
  const [overtimeRequests, setOvertimeRequests] = useState<OvertimeRequestDto[]>([]);
  const [otPage, setOtPage] = useState(1);
  const [otMeta, setOtMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!hasLoaded) {
    return (
      <>
        <StatusBanner error={error} message={message} loading={t('hr.loading')} />
        <PageContentLoading />
      </>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button type="button" variant="secondary" onClick={() => void refresh()}>
          {t('common.refresh')}
        </Button>
      </div>
      <StatusBanner
        message={message}
        error={error}
        loading={loading ? t('hr.loading') : null}
      />

      <LeaveBalancesPanel
        leavePolicies={leavePolicies}
        leavePolicyPage={leavePolicyPage}
        leavePolicyMeta={leavePolicyMeta}
        pageBusy={pageBusy === 'leave-policies'}
        activeEmployees={activeEmployees}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPoliciesPage={(page) => void loadLeavePoliciesPage(page)}
      />

      <LeaveRequestsPanel
        leaveRequests={leaveRequests}
        leavePage={leavePage}
        leaveMeta={leaveMeta}
        pageBusy={pageBusy === 'leave'}
        loading={loading}
        activeEmployees={activeEmployees}
        employeeMap={employeeMap}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadLeavePage(page)}
      />

      <OvertimeRequestsPanel
        overtimeRequests={overtimeRequests}
        otPage={otPage}
        otMeta={otMeta}
        pageBusy={pageBusy === 'overtime'}
        loading={loading}
        activeEmployees={activeEmployees}
        employeeMap={employeeMap}
        onRefresh={refresh}
        onMessage={setMessage}
        onError={setError}
        onLoadPage={(page) => void loadOvertimePage(page)}
      />
    </div>
  );
}
