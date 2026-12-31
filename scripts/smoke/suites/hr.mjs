export async function runHrSuite({
  req,
  reqPaged,
  results,
  token,
  bom,
  warehouse,
  bankAccount,
  glAccounts,
  findPendingApproval,
  approveDocument,
  submitAndApproveWorkOrder,
}) {
  const hrOrgs = await req('/organizations', { token });
  const hrOrg =
    (Array.isArray(hrOrgs) ? hrOrgs : []).find((row) => row.code === 'HQ') ??
    (Array.isArray(hrOrgs) ? hrOrgs : [])[0];
  const meForHr = await req('/auth/me', { token });
  const smokeEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-${Date.now().toString(36)}`,
      name: 'Smoke Employee',
      organizationId: hrOrg.id,
      userId: meForHr.id,
      status: 'ACTIVE',
      hireDate: '2026-01-15',
      baseSalary: 2175,
      pieceRate: 10,
      commissionRate: 10,
      siEmployeeRate: 8,
      siEmployerRate: 16,
      hfEmployeeRate: 7,
      hfEmployerRate: 7,
    },
  });
  results.push({
    step: 'create-employee',
    ok:
      Boolean(smokeEmployee?.id) &&
      smokeEmployee.organizationId === hrOrg.id &&
      smokeEmployee.userId === meForHr.id &&
      smokeEmployee.status === 'ACTIVE' &&
      Number(smokeEmployee.baseSalary) === 2175 &&
      Number(smokeEmployee.pieceRate) === 10 &&
      Number(smokeEmployee.commissionRate) === 10 &&
      Number(smokeEmployee.siEmployeeRate) === 8 &&
      Number(smokeEmployee.siEmployerRate) === 16 &&
      Number(smokeEmployee.hfEmployeeRate) === 7 &&
      Number(smokeEmployee.hfEmployerRate) === 7,
    id: smokeEmployee?.id,
    code: smokeEmployee?.code,
    baseSalary: smokeEmployee?.baseSalary,
    pieceRate: smokeEmployee?.pieceRate,
    commissionRate: smokeEmployee?.commissionRate,
    siEmployeeRate: smokeEmployee?.siEmployeeRate,
    hfEmployeeRate: smokeEmployee?.hfEmployeeRate,
  });

  const workDate = '2026-12-01';
  const attendance = await req('/attendance-records', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      workDate,
      status: 'PRESENT',
      hours: 8,
      notes: 'smoke day',
    },
  });
  results.push({
    step: 'create-attendance-record',
    ok:
      attendance.employeeId === smokeEmployee.id &&
      attendance.workDate === workDate &&
      attendance.status === 'PRESENT' &&
      Number(attendance.hours) === 8,
    id: attendance?.id,
  });

  let duplicateAttendanceBlocked = false;
  try {
    await req('/attendance-records', {
      method: 'POST',
      token,
      body: {
        employeeId: smokeEmployee.id,
        workDate,
        status: 'ABSENT',
      },
    });
  } catch (error) {
    duplicateAttendanceBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-attendance-same-day-blocked',
    ok: duplicateAttendanceBlocked,
  });

  const punchWorkDate = '2026-12-02';
  const punchImport = await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${punchWorkDate}T01:00:00.000Z`,
          externalKey: `smoke-punch-${smokeEmployee.id}-in`,
        },
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${punchWorkDate}T10:00:00.000Z`,
          externalKey: `smoke-punch-${smokeEmployee.id}-out`,
        },
      ],
    },
  });
  results.push({
    step: 'punch-import-create-attendance',
    ok:
      Number(punchImport.imported) === 2 &&
      Number(punchImport.attendanceUpserted) === 1 &&
      Number(punchImport.skipped) === 0,
    imported: punchImport?.imported,
    attendanceUpserted: punchImport?.attendanceUpserted,
  });

  const punchImportDup = await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${punchWorkDate}T01:05:00.000Z`,
          externalKey: `smoke-punch-${smokeEmployee.id}-in`,
        },
      ],
    },
  });
  results.push({
    step: 'punch-import-external-key-skip',
    ok:
      Number(punchImportDup.imported) === 0 &&
      Number(punchImportDup.skipped) === 1 &&
      Number(punchImportDup.attendanceUpserted) === 0,
    skipped: punchImportDup?.skipped,
  });

  const punchesListed = await reqPaged(
    `/attendance/punches?employeeId=${encodeURIComponent(smokeEmployee.id)}&from=${punchWorkDate}&to=${punchWorkDate}`,
    { token },
  );
  const punchDayAttendance = await reqPaged(
    `/attendance-records?employeeId=${encodeURIComponent(smokeEmployee.id)}&from=${punchWorkDate}&to=${punchWorkDate}`,
    { token },
  );
  results.push({
    step: 'punch-list-and-day-present',
    ok:
      (punchesListed.items?.length ?? 0) >= 2 &&
      punchDayAttendance.items?.some(
        (row) =>
          row.workDate === punchWorkDate &&
          row.status === 'PRESENT' &&
          row.notes === 'punch_import',
      ),
    punchCount: punchesListed.items?.length,
  });

  const dayShift = await req('/work-shifts', {
    method: 'POST',
    token,
    body: {
      code: `SH-DAY-${Date.now().toString(36)}`,
      name: 'Smoke Day Shift',
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 60,
      lateGraceMinutes: 0,
      earlyLeaveGraceMinutes: 0,
      workWeekdays: 31,
      isActive: true,
      // This fixture focuses on payroll's existing base/OT/leave/production
      // amounts; shift-anomaly payroll has its own suite below.
      payrollDeductAnomalies: false,
    },
  });
  results.push({
    step: 'create-work-shift',
    ok:
      Boolean(dayShift?.id) &&
      dayShift.startTime === '09:00' &&
      dayShift.endTime === '18:00' &&
      Number(dayShift.workWeekdays) === 31,
    id: dayShift?.id,
    code: dayShift?.code,
  });

  const employeeWithShift = await req(`/employees/${smokeEmployee.id}`, {
    method: 'PUT',
    token,
    body: { defaultShiftId: dayShift.id },
  });
  results.push({
    step: 'employee-default-shift',
    ok: employeeWithShift.defaultShiftId === dayShift.id,
    defaultShiftId: employeeWithShift?.defaultShiftId,
  });

  // Thursday 2026-12-03: late in at 09:30 UTC, on-time out at 18:00 UTC.
  const lateShiftDate = '2026-12-03';
  const latePunchImport = await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${lateShiftDate}T09:30:00.000Z`,
          externalKey: `smoke-shift-late-${smokeEmployee.id}-in`,
        },
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${lateShiftDate}T18:00:00.000Z`,
          externalKey: `smoke-shift-late-${smokeEmployee.id}-out`,
        },
      ],
    },
  });
  results.push({
    step: 'punch-import-late-for-shift-report',
    ok: Number(latePunchImport.imported) === 2 && Number(latePunchImport.skipped) === 0,
    imported: latePunchImport?.imported,
  });

  const shiftReport = await req(
    `/attendance/shift-report?from=${lateShiftDate}&to=${lateShiftDate}&employeeId=${encodeURIComponent(smokeEmployee.id)}`,
    { token },
  );
  const lateRow = (Array.isArray(shiftReport) ? shiftReport : []).find(
    (row) => row.employeeId === smokeEmployee.id && row.workDate === lateShiftDate,
  );
  results.push({
    step: 'shift-report-late',
    ok:
      lateRow?.kind === 'LATE' &&
      lateRow?.shiftId === dayShift.id &&
      lateRow?.source === 'DEFAULT' &&
      Number(lateRow?.lateMinutes) === 30 &&
      Number(lateRow?.earlyLeaveMinutes) === 0,
    kind: lateRow?.kind,
    lateMinutes: lateRow?.lateMinutes,
    shiftCode: lateRow?.shiftCode,
    source: lateRow?.source,
  });

  const rosterOverrideDate = '2026-12-05'; // Saturday — default Mon–Fri mask alone → OFF
  await req('/shift-roster', {
    method: 'PUT',
    token,
    body: {
      entries: [
        {
          employeeId: smokeEmployee.id,
          workDate: rosterOverrideDate,
          shiftId: dayShift.id,
        },
      ],
    },
  });
  await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${rosterOverrideDate}T09:00:00.000Z`,
          externalKey: `smoke-roster-wknd-${smokeEmployee.id}-in`,
        },
        {
          employeeCode: smokeEmployee.code,
          punchedAt: `${rosterOverrideDate}T18:00:00.000Z`,
          externalKey: `smoke-roster-wknd-${smokeEmployee.id}-out`,
        },
      ],
    },
  });
  const rosterReport = await req(
    `/attendance/shift-report?from=${rosterOverrideDate}&to=${rosterOverrideDate}&employeeId=${encodeURIComponent(smokeEmployee.id)}`,
    { token },
  );
  const rosterRow = (Array.isArray(rosterReport) ? rosterReport : []).find(
    (row) => row.employeeId === smokeEmployee.id && row.workDate === rosterOverrideDate,
  );
  results.push({
    step: 'shift-roster-override-weekend',
    ok:
      rosterRow?.source === 'ROSTER' &&
      rosterRow?.shiftId === dayShift.id &&
      rosterRow?.kind === 'OK',
    source: rosterRow?.source,
    kind: rosterRow?.kind,
    shiftCode: rosterRow?.shiftCode,
  });

  const rosterOffDate = '2026-12-07'; // Monday — default would be workday
  await req('/shift-roster', {
    method: 'PUT',
    token,
    body: {
      entries: [
        {
          employeeId: smokeEmployee.id,
          workDate: rosterOffDate,
          shiftId: null,
        },
      ],
    },
  });
  const offReport = await req(
    `/attendance/shift-report?from=${rosterOffDate}&to=${rosterOffDate}&employeeId=${encodeURIComponent(smokeEmployee.id)}`,
    { token },
  );
  const offRow = (Array.isArray(offReport) ? offReport : []).find(
    (row) => row.employeeId === smokeEmployee.id && row.workDate === rosterOffDate,
  );
  results.push({
    step: 'shift-roster-explicit-off',
    ok: offRow?.source === 'OFF' && offRow?.kind === 'OFF',
    source: offRow?.source,
    kind: offRow?.kind,
  });

  const cleared = await req('/shift-roster/clear', {
    method: 'POST',
    token,
    body: {
      from: rosterOffDate,
      to: rosterOffDate,
      employeeId: smokeEmployee.id,
    },
  });
  const afterClear = await req(
    `/attendance/shift-report?from=${rosterOffDate}&to=${rosterOffDate}&employeeId=${encodeURIComponent(smokeEmployee.id)}`,
    { token },
  );
  const clearedRow = (Array.isArray(afterClear) ? afterClear : []).find(
    (row) => row.employeeId === smokeEmployee.id && row.workDate === rosterOffDate,
  );
  results.push({
    step: 'shift-roster-clear-fallback-default',
    ok:
      Number(cleared?.deleted) >= 1 &&
      clearedRow?.source === 'DEFAULT' &&
      clearedRow?.shiftId === dayShift.id,
    deleted: cleared?.deleted,
    source: clearedRow?.source,
  });

  const punchDevice = await req('/punch-devices', {
    method: 'POST',
    token,
    body: {
      code: `DEV-ATT-${Date.now().toString(36)}`,
      name: 'Smoke ATTLOG Gate',
      vendorFormat: 'ATTLOG',
      isActive: true,
    },
  });
  results.push({
    step: 'punch-device-create',
    ok:
      Boolean(punchDevice?.id) &&
      punchDevice?.vendorFormat === 'ATTLOG' &&
      typeof punchDevice?.plainToken === 'string' &&
      punchDevice.plainToken.length > 10,
    code: punchDevice?.code,
  });

  let deviceTokenRejected = false;
  try {
    await req('/attendance/punches/device-ingest', {
      method: 'POST',
      headers: { 'x-punch-device-token': 'not-a-real-token' },
      body: { text: `${smokeEmployee.code} 2026-12-04 09:30:00` },
    });
  } catch (error) {
    deviceTokenRejected = error.status === 401;
  }
  results.push({
    step: 'punch-device-ingest-bad-token',
    ok: deviceTokenRejected,
  });

  // Friday 2026-12-04: ATTLOG device push late in / on-time out.
  const deviceLateDate = '2026-12-04';
  const deviceIngest = await req('/attendance/punches/device-ingest', {
    method: 'POST',
    headers: { 'x-punch-device-token': punchDevice.plainToken },
    body: {
      text: [
        `${smokeEmployee.code} ${deviceLateDate} 09:30:00 1 0 0 0`,
        `${smokeEmployee.code} ${deviceLateDate} 18:00:00 1 0 0 0`,
      ].join('\n'),
    },
  });
  results.push({
    step: 'punch-device-ingest-attlog',
    ok:
      Number(deviceIngest.imported) === 2 &&
      Number(deviceIngest.skipped) === 0 &&
      Number(deviceIngest.attendanceUpserted) === 1,
    imported: deviceIngest?.imported,
    attendanceUpserted: deviceIngest?.attendanceUpserted,
  });

  const deviceShiftReport = await req(
    `/attendance/shift-report?from=${deviceLateDate}&to=${deviceLateDate}&employeeId=${encodeURIComponent(smokeEmployee.id)}`,
    { token },
  );
  const deviceLateRow = (Array.isArray(deviceShiftReport) ? deviceShiftReport : []).find(
    (row) => row.employeeId === smokeEmployee.id && row.workDate === deviceLateDate,
  );
  results.push({
    step: 'punch-device-shift-report-late',
    ok: deviceLateRow?.kind === 'LATE' && Number(deviceLateRow?.lateMinutes) === 30,
    kind: deviceLateRow?.kind,
    lateMinutes: deviceLateRow?.lateMinutes,
  });

  const leavePolicies = await req('/leave-policies', { token });
  const annualPolicy = (Array.isArray(leavePolicies) ? leavePolicies : []).find(
    (row) => row.leaveType === 'ANNUAL',
  );
  results.push({
    step: 'leave-policy-annual-seeded',
    ok: Boolean(annualPolicy) && Number(annualPolicy.annualDays) === 10,
    annualDays: annualPolicy?.annualDays,
  });

  await req('/leave-balances/accrue', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 12,
      employeeId: smokeEmployee.id,
    },
  });
  const leaveBalancesBefore = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026`,
    { token },
  );
  const annualBalanceBefore = (Array.isArray(leaveBalancesBefore) ? leaveBalancesBefore : []).find(
    (row) => row.leaveType === 'ANNUAL' && row.year === 2026,
  );
  results.push({
    step: 'leave-balance-ensure-annual',
    ok:
      Boolean(annualBalanceBefore) &&
      Number(annualBalanceBefore.grantedDays) === 10 &&
      Number(annualBalanceBefore.usedDays) === 0 &&
      Number(annualBalanceBefore.remainingDays) === 10,
    grantedDays: annualBalanceBefore?.grantedDays,
    remainingDays: annualBalanceBefore?.remainingDays,
  });

  let leaveDaysOverSpanBlocked = false;
  try {
    await req('/leave-requests', {
      method: 'POST',
      token,
      body: {
        employeeId: smokeEmployee.id,
        leaveType: 'ANNUAL',
        startDate: '2026-12-08',
        endDate: '2026-12-09',
        days: 3,
        reason: 'smoke leave days over span',
      },
    });
  } catch (error) {
    leaveDaysOverSpanBlocked = error.status === 400;
  }
  results.push({
    step: 'leave-days-over-calendar-span-blocked',
    ok: leaveDaysOverSpanBlocked,
  });

  const annualLeaveDraft = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'ANNUAL',
      startDate: '2026-12-08',
      endDate: '2026-12-09',
      days: 2,
      reason: 'smoke annual leave',
    },
  });
  const annualLeaveSubmitted = await req(`/leave-requests/${annualLeaveDraft.id}/submit`, {
    method: 'POST',
    token,
  });
  const annualLeavePending = await findPendingApproval(token, 'LEAVE_REQUEST', annualLeaveDraft.id);
  results.push({
    step: 'leave-submit-creates-pending-approval',
    ok:
      annualLeaveSubmitted.status === 'SUBMITTED' &&
      annualLeavePending.status === 'PENDING' &&
      annualLeavePending.documentType === 'LEAVE_REQUEST',
    leaveStatus: annualLeaveSubmitted?.status,
    approvalStatus: annualLeavePending?.status,
  });
  await approveDocument(token, 'LEAVE_REQUEST', annualLeaveDraft.id);
  const annualLeaveApproved = await req(`/leave-requests/${annualLeaveDraft.id}`, { token });
  const leaveBalancesAfterApprove = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026&leaveType=ANNUAL`,
    { token },
  );
  const annualBalanceAfterApprove = (
    Array.isArray(leaveBalancesAfterApprove) ? leaveBalancesAfterApprove : []
  ).find((row) => row.leaveType === 'ANNUAL');
  results.push({
    step: 'leave-balance-consume-on-approve',
    ok:
      annualLeaveApproved.status === 'APPROVED' &&
      Number(annualBalanceAfterApprove?.usedDays) === 2 &&
      Number(annualBalanceAfterApprove?.remainingDays) === 8,
    usedDays: annualBalanceAfterApprove?.usedDays,
    remainingDays: annualBalanceAfterApprove?.remainingDays,
  });

  const overLimitLeave = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'ANNUAL',
      startDate: '2026-12-15',
      endDate: '2026-12-23',
      days: 9,
      reason: 'smoke over limit',
    },
  });
  await req(`/leave-requests/${overLimitLeave.id}/submit`, {
    method: 'POST',
    token,
  });
  let overLimitApproveBlocked = false;
  try {
    await req(`/leave-requests/${overLimitLeave.id}/approve`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    overLimitApproveBlocked = error.status === 400;
  }
  results.push({
    step: 'leave-balance-over-limit-approve-blocked',
    ok: overLimitApproveBlocked,
  });
  await req(`/leave-requests/${overLimitLeave.id}/cancel`, {
    method: 'POST',
    token,
  });

  await req(`/leave-requests/${annualLeaveDraft.id}/cancel`, {
    method: 'POST',
    token,
  });
  const leaveBalancesAfterCancel = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026&leaveType=ANNUAL`,
    { token },
  );
  const annualBalanceAfterCancel = (
    Array.isArray(leaveBalancesAfterCancel) ? leaveBalancesAfterCancel : []
  ).find((row) => row.leaveType === 'ANNUAL');
  results.push({
    step: 'leave-balance-release-on-cancel',
    ok:
      Number(annualBalanceAfterCancel?.usedDays) === 0 &&
      Number(annualBalanceAfterCancel?.remainingDays) === 10,
    usedDays: annualBalanceAfterCancel?.usedDays,
    remainingDays: annualBalanceAfterCancel?.remainingDays,
  });

  const sickPolicy = await req('/leave-policies', {
    method: 'POST',
    token,
    body: {
      leaveType: 'SICK',
      annualDays: 12,
      accrualMode: 'MONTHLY',
      carryoverMaxDays: 5,
    },
  });
  results.push({
    step: 'leave-policy-monthly-sick',
    ok:
      sickPolicy.leaveType === 'SICK' &&
      sickPolicy.accrualMode === 'MONTHLY' &&
      Number(sickPolicy.annualDays) === 12 &&
      Number(sickPolicy.carryoverMaxDays) === 5,
    accrualMode: sickPolicy?.accrualMode,
    carryoverMaxDays: sickPolicy?.carryoverMaxDays,
  });

  // Use a fresh employee so no earlier default FULL balance can mask the
  // MONTHLY accrual behavior.
  const monthlyEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-MON-${Date.now().toString(36)}`,
      name: 'Smoke Monthly Accrual',
      organizationId: hrOrg.id,
      status: 'ACTIVE',
      hireDate: '2026-01-01',
      baseSalary: 1200,
    },
  });
  const sickAccrue3 = await req('/leave-balances/accrue', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 3,
      employeeId: monthlyEmployee.id,
    },
  });
  const sickBalancesAfter3 = await req(
    `/leave-balances?employeeId=${encodeURIComponent(monthlyEmployee.id)}&year=2026&leaveType=SICK`,
    { token },
  );
  const sickBalance3 = (Array.isArray(sickBalancesAfter3) ? sickBalancesAfter3 : []).find(
    (row) => row.leaveType === 'SICK',
  );
  results.push({
    step: 'leave-balance-monthly-accrue-m3',
    ok:
      sickAccrue3.updated >= 1 &&
      Number(sickBalance3?.grantedDays) === 12 &&
      Number(sickBalance3?.accruedThroughMonth) === 12,
    updated: sickAccrue3?.updated,
    grantedDays: sickBalance3?.grantedDays,
    accruedThroughMonth: sickBalance3?.accruedThroughMonth,
  });

  const sickAccrue3Again = await req('/leave-balances/accrue', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 3,
      employeeId: monthlyEmployee.id,
    },
  });
  results.push({
    step: 'leave-balance-monthly-accrue-idempotent',
    ok: Number(sickAccrue3Again.updated) === 0,
    updated: sickAccrue3Again?.updated,
  });
  await req(`/employees/${monthlyEmployee.id}`, {
    method: 'DELETE',
    token,
  });

  await req('/leave-balances/accrue', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 12,
      employeeId: smokeEmployee.id,
    },
  });
  const sickLeaveDraft = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'SICK',
      startDate: '2026-11-02',
      endDate: '2026-11-09',
      days: 8,
      reason: 'smoke sick for carryover',
    },
  });
  await req(`/leave-requests/${sickLeaveDraft.id}/submit`, {
    method: 'POST',
    token,
  });
  await approveDocument(token, 'LEAVE_REQUEST', sickLeaveDraft.id);
  const sickBalancesUsed = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2026&leaveType=SICK`,
    { token },
  );
  const sickBalanceUsed = (Array.isArray(sickBalancesUsed) ? sickBalancesUsed : []).find(
    (row) => row.leaveType === 'SICK',
  );
  results.push({
    step: 'leave-balance-sick-used-for-carryover',
    ok:
      Number(sickBalanceUsed?.grantedDays) === 12 &&
      Number(sickBalanceUsed?.usedDays) === 8 &&
      Number(sickBalanceUsed?.remainingDays) === 4,
    grantedDays: sickBalanceUsed?.grantedDays,
    usedDays: sickBalanceUsed?.usedDays,
    remainingDays: sickBalanceUsed?.remainingDays,
  });

  const sickCarryover = await req('/leave-balances/carryover', {
    method: 'POST',
    token,
    body: {
      fromYear: 2026,
      employeeId: smokeEmployee.id,
    },
  });
  const sickBalances2027 = await req(
    `/leave-balances?employeeId=${encodeURIComponent(smokeEmployee.id)}&year=2027&leaveType=SICK`,
    { token },
  );
  const sickBalance2027 = (Array.isArray(sickBalances2027) ? sickBalances2027 : []).find(
    (row) => row.leaveType === 'SICK' && row.year === 2027,
  );
  results.push({
    step: 'leave-balance-year-end-carryover',
    ok:
      sickCarryover.fromYear === 2026 &&
      sickCarryover.toYear === 2027 &&
      sickCarryover.updated >= 1 &&
      Number(sickBalance2027?.carriedInDays) === 4 &&
      Number(sickBalance2027?.grantedDays) >= 4,
    updated: sickCarryover?.updated,
    carriedInDays: sickBalance2027?.carriedInDays,
    grantedDays: sickBalance2027?.grantedDays,
  });

  const leaveDraft = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      leaveType: 'UNPAID',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      days: 2,
      reason: 'smoke unpaid leave',
    },
  });
  await req(`/leave-requests/${leaveDraft.id}/submit`, { method: 'POST', token });
  await approveDocument(token, 'LEAVE_REQUEST', leaveDraft.id);
  const leaveApproved = await req(`/leave-requests/${leaveDraft.id}`, {
    token,
  });
  results.push({
    step: 'approve-unpaid-leave',
    ok:
      leaveApproved.status === 'APPROVED' &&
      leaveApproved.leaveType === 'UNPAID' &&
      Number(leaveApproved.days) === 2,
    status: leaveApproved?.status,
    days: leaveApproved?.days,
  });

  const otDraft = await req('/overtime-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: smokeEmployee.id,
      workDate: '2026-12-05',
      hours: 8,
      reason: 'smoke overtime',
    },
  });
  const otSubmitted = await req(`/overtime-requests/${otDraft.id}/submit`, {
    method: 'POST',
    token,
  });
  const otPending = await findPendingApproval(token, 'OVERTIME_REQUEST', otDraft.id);
  results.push({
    step: 'overtime-submit-creates-pending-approval',
    ok:
      otSubmitted.status === 'SUBMITTED' &&
      otPending.status === 'PENDING' &&
      otPending.documentType === 'OVERTIME_REQUEST',
    otStatus: otSubmitted?.status,
    approvalStatus: otPending?.status,
  });
  await approveDocument(token, 'OVERTIME_REQUEST', otDraft.id);
  const otApproved = await req(`/overtime-requests/${otDraft.id}`, { token });
  results.push({
    step: 'approve-overtime',
    ok: otApproved.status === 'APPROVED' && Number(otApproved.hours) === 8,
    status: otApproved?.status,
    hours: otApproved?.hours,
  });

  // Report 60 actual minutes on a firm WO op for smokeEmployee → 1 production hour.
  const prodHoursWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke production hours',
    },
  });
  await submitAndApproveWorkOrder(token, prodHoursWo.id);
  const prodOp =
    (prodHoursWo.operations ?? []).find((op) => op.sequence === 10) ??
    (prodHoursWo.operations ?? [])[0];
  const afterProdOp = await req(`/work-orders/${prodHoursWo.id}/operations/${prodOp.id}/complete`, {
    method: 'POST',
    token,
    body: {
      actualMinutes: 60,
      employeeId: smokeEmployee.id,
    },
  });
  const prodDoneOp = (afterProdOp.operations ?? []).find((op) => op.id === prodOp.id);
  results.push({
    step: 'work-order-operation-with-employee',
    ok:
      prodDoneOp?.status === 'DONE' &&
      Number(prodDoneOp?.actualMinutes) === 60 &&
      prodDoneOp?.employeeId === smokeEmployee.id,
    actualMinutes: prodDoneOp?.actualMinutes,
    employeeId: prodDoneOp?.employeeId,
  });

  const payrollGlMapping = await req('/payroll-gl-mapping', { token });
  results.push({
    step: 'payroll-gl-mapping-defaults',
    ok:
      payrollGlMapping.expenseAccountCode === '6602' &&
      payrollGlMapping.wagesPayableAccountCode === '2211' &&
      payrollGlMapping.socialPayableAccountCode === '2241',
    expense: payrollGlMapping?.expenseAccountCode,
    wages: payrollGlMapping?.wagesPayableAccountCode,
    social: payrollGlMapping?.socialPayableAccountCode,
  });
  const savedPayrollGlMapping = await req('/payroll-gl-mapping', {
    method: 'PUT',
    token,
    body: {
      expenseAccountId: payrollGlMapping.expenseAccountId,
      wagesPayableAccountId: payrollGlMapping.wagesPayableAccountId,
      socialPayableAccountId: payrollGlMapping.socialPayableAccountId,
    },
  });
  results.push({
    step: 'payroll-gl-mapping-save-idempotent',
    ok:
      savedPayrollGlMapping.expenseAccountId === payrollGlMapping.expenseAccountId &&
      savedPayrollGlMapping.wagesPayableAccountId === payrollGlMapping.wagesPayableAccountId &&
      savedPayrollGlMapping.socialPayableAccountId === payrollGlMapping.socialPayableAccountId,
  });

  // December has 31 calendar days, so 2 unpaid days deduct 2175/31*2.
  const expectedUnpaidDeduction = Math.round((2175 / 31) * 2 * 10000) / 10000;
  const expectedPayrollGross =
    Math.round((2175 + 150 + 12.5 + 10 + 1.25 - expectedUnpaidDeduction) * 10000) / 10000;
  // SI/HF on base 2175: emp 8%/7% = 174/152.25; er 16%/7% = 348/152.25
  const expectedProductionHours = 1;
  const expectedProductionPay = 12.5;
  const expectedPieceQuantity = 1;
  const expectedPiecePay = 10;
  const expectedCommissionPay = 1.25;
  const expectedEmployeeSi = 174;
  const expectedEmployeeHf = 152.25;
  const expectedEmployerSi = 348;
  const expectedEmployerHf = 152.25;
  const expectedPayrollNet = Math.round((expectedPayrollGross - 174 - 152.25) * 10000) / 10000;
  const expectedEmployerContribution = expectedEmployerSi + expectedEmployerHf;
  const expectedPayrollExpense = expectedPayrollGross + expectedEmployerContribution;
  const expectedSocialPayable =
    expectedEmployeeSi + expectedEmployeeHf + expectedEmployerContribution;
  const payrollRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2026, month: 12 },
  });
  const payrollLine = (payrollRun.lines ?? []).find((line) => line.employeeId === smokeEmployee.id);
  results.push({
    step: 'create-payroll-run',
    ok:
      payrollRun.status === 'DRAFT' &&
      payrollRun.year === 2026 &&
      payrollRun.month === 12 &&
      Boolean(payrollLine) &&
      Number(payrollLine.baseSalary) === 2175 &&
      Number(payrollLine.overtimeHours) === 8 &&
      Number(payrollLine.overtimePay) === 150 &&
      Number(payrollLine.unpaidLeaveDays) === 2 &&
      Math.abs(Number(payrollLine.unpaidLeaveDeduction) - expectedUnpaidDeduction) < 0.0001 &&
      Number(payrollLine.productionHours) === expectedProductionHours &&
      Math.abs(Number(payrollLine.productionPay) - expectedProductionPay) < 0.0001 &&
      Number(payrollLine.pieceQuantity) === expectedPieceQuantity &&
      Math.abs(Number(payrollLine.piecePay) - expectedPiecePay) < 0.0001 &&
      Math.abs(Number(payrollLine.commissionPay) - expectedCommissionPay) < 0.0001 &&
      Math.abs(Number(payrollLine.grossPay) - expectedPayrollGross) < 0.0001 &&
      Math.abs(Number(payrollLine.employeeSi) - expectedEmployeeSi) < 0.0001 &&
      Math.abs(Number(payrollLine.employeeHf) - expectedEmployeeHf) < 0.0001 &&
      Math.abs(Number(payrollLine.employerSi) - expectedEmployerSi) < 0.0001 &&
      Math.abs(Number(payrollLine.employerHf) - expectedEmployerHf) < 0.0001 &&
      Math.abs(Number(payrollLine.netPay) - expectedPayrollNet) < 0.0001 &&
      Math.abs(Number(payrollRun.netPay) - expectedPayrollNet) < 0.0001 &&
      Math.abs(Number(payrollRun.employerContribution) - expectedEmployerContribution) < 0.0001,
    status: payrollRun?.status,
    overtimePay: payrollLine?.overtimePay,
    unpaidLeaveDeduction: payrollLine?.unpaidLeaveDeduction,
    productionHours: payrollLine?.productionHours,
    productionPay: payrollLine?.productionPay,
    pieceQuantity: payrollLine?.pieceQuantity,
    piecePay: payrollLine?.piecePay,
    commissionPay: payrollLine?.commissionPay,
    grossPay: payrollLine?.grossPay,
    employeeSi: payrollLine?.employeeSi,
    employeeHf: payrollLine?.employeeHf,
    netPay: payrollLine?.netPay,
  });

  let draftPayrollAttendanceBlocked = false;
  try {
    await req('/attendance-records', {
      method: 'POST',
      token,
      body: {
        employeeId: smokeEmployee.id,
        workDate: '2026-12-20',
        status: 'PRESENT',
        hours: 8,
      },
    });
  } catch (error) {
    draftPayrollAttendanceBlocked = error.status === 400;
  }
  const draftPayrollPunch = await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: smokeEmployee.code,
          punchedAt: '2026-12-20T01:00:00.000Z',
          externalKey: `smoke-payroll-lock-${smokeEmployee.id}`,
        },
      ],
    },
  });
  results.push({
    step: 'payroll-draft-freezes-attendance-punch',
    ok:
      draftPayrollAttendanceBlocked &&
      Number(draftPayrollPunch.imported) === 0 &&
      (draftPayrollPunch.errors ?? []).some((row) =>
        String(row.message ?? '').includes('payrollMonthLock'),
      ),
    attendanceBlocked: draftPayrollAttendanceBlocked,
    punchImported: draftPayrollPunch?.imported,
    punchErrors: draftPayrollPunch?.errors,
  });

  const postedPayroll = await req(`/payroll-runs/${payrollRun.id}/post`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'post-payroll-run',
    ok: postedPayroll.status === 'POSTED' && Boolean(postedPayroll.postedAt),
    status: postedPayroll?.status,
  });

  const payrollJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run&sourceId=${encodeURIComponent(payrollRun.id)}`,
    { token },
  );
  const payrollJournal = payrollJournals.items.find(
    (row) => row.sourceType === 'payroll_run' && row.sourceId === payrollRun.id,
  );
  const payrollJournalDebit = (payrollJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const payrollJournalCredit = (payrollJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.credit),
    0,
  );
  const payrollAccounts = await req('/gl/accounts?pageSize=100', { token });
  const wageExpense = (Array.isArray(payrollAccounts) ? payrollAccounts : []).find(
    (row) => row.code === '6602',
  );
  const wagesPayable = (Array.isArray(payrollAccounts) ? payrollAccounts : []).find(
    (row) => row.code === '2211',
  );
  const socialPayable = (Array.isArray(payrollAccounts) ? payrollAccounts : []).find(
    (row) => row.code === '2241',
  );
  const hasExpenseDebit = (payrollJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wageExpense?.id &&
      Math.abs(Number(line.debit) - expectedPayrollExpense) < 0.0001,
  );
  const hasPayableCredit = (payrollJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wagesPayable?.id &&
      Math.abs(Number(line.credit) - expectedPayrollNet) < 0.0001,
  );
  const hasSocialCredit = (payrollJournal?.lines ?? []).some(
    (line) =>
      line.accountId === socialPayable?.id &&
      Math.abs(Number(line.credit) - expectedSocialPayable) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-payroll-post',
    ok:
      Boolean(payrollJournal) &&
      payrollJournal.status === 'POSTED' &&
      payrollJournal.entryDate === '2026-12-31' &&
      Math.abs(payrollJournalDebit - payrollJournalCredit) < 0.0001 &&
      Math.abs(payrollJournalDebit - expectedPayrollExpense) < 0.0001 &&
      hasExpenseDebit &&
      hasPayableCredit &&
      hasSocialCredit,
    number: payrollJournal?.number,
    entryDate: payrollJournal?.entryDate,
    debit: payrollJournalDebit,
    credit: payrollJournalCredit,
  });

  const partialPayoutAmount = Math.round((expectedPayrollNet / 2) * 10000) / 10000;
  const remainderPayoutAmount =
    Math.round((expectedPayrollNet - partialPayoutAmount) * 10000) / 10000;
  const partialPayroll = await req(`/payroll-runs/${payrollRun.id}/payout`, {
    method: 'POST',
    token,
    body: {
      amount: partialPayoutAmount,
      bankAccountId: bankAccount.id,
      entryDate: '2026-12-31',
    },
  });
  results.push({
    step: 'payout-payroll-run-partial',
    ok:
      partialPayroll.status === 'PARTIALLY_PAID' &&
      Math.abs(Number(partialPayroll.paidAmount) - partialPayoutAmount) < 0.0001 &&
      Math.abs(Number(partialPayroll.openAmount) - remainderPayoutAmount) < 0.0001 &&
      partialPayroll.bankAccountId === bankAccount.id &&
      Boolean(partialPayroll.paidAt),
    status: partialPayroll?.status,
    paidAmount: partialPayroll?.paidAmount,
    openAmount: partialPayroll?.openAmount,
    bankAccountId: partialPayroll?.bankAccountId,
  });

  const partialPayoutSourceId = `${payrollRun.id}#1`;
  const partialPayoutJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run_payout&sourceId=${encodeURIComponent(partialPayoutSourceId)}`,
    { token },
  );
  const partialPayoutJournal = partialPayoutJournals.items.find(
    (row) => row.sourceType === 'payroll_run_payout' && row.sourceId === partialPayoutSourceId,
  );
  const cashBank = (Array.isArray(payrollAccounts) ? payrollAccounts : []).find(
    (row) => row.code === '1001',
  );
  const bankGlId = bankAccount.glAccountId || cashBank?.id;
  const partialPayoutDebit = (partialPayoutJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const hasPartialPayableDebit = (partialPayoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wagesPayable?.id &&
      Math.abs(Number(line.debit) - partialPayoutAmount) < 0.0001,
  );
  const hasPartialBankCredit = (partialPayoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === bankGlId && Math.abs(Number(line.credit) - partialPayoutAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-payroll-partial-payout',
    ok:
      Boolean(partialPayoutJournal) &&
      partialPayoutJournal.status === 'POSTED' &&
      partialPayoutJournal.entryDate === '2026-12-31' &&
      Math.abs(partialPayoutDebit - partialPayoutAmount) < 0.0001 &&
      hasPartialPayableDebit &&
      hasPartialBankCredit,
    number: partialPayoutJournal?.number,
    sourceId: partialPayoutJournal?.sourceId,
    debit: partialPayoutDebit,
  });

  const paidPayroll = await req(`/payroll-runs/${payrollRun.id}/payout`, {
    method: 'POST',
    token,
    body: { entryDate: '2026-12-31' },
  });
  results.push({
    step: 'payout-payroll-run-remainder',
    ok:
      paidPayroll.status === 'PAID' &&
      Math.abs(Number(paidPayroll.paidAmount) - expectedPayrollNet) < 0.0001 &&
      Math.abs(Number(paidPayroll.openAmount)) < 0.0001 &&
      Boolean(paidPayroll.paidAt),
    status: paidPayroll?.status,
    paidAmount: paidPayroll?.paidAmount,
    openAmount: paidPayroll?.openAmount,
  });

  const finalPayoutSourceId = `${payrollRun.id}#2`;
  const payoutJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run_payout&sourceId=${encodeURIComponent(finalPayoutSourceId)}`,
    { token },
  );
  const payoutJournal = payoutJournals.items.find(
    (row) => row.sourceType === 'payroll_run_payout' && row.sourceId === finalPayoutSourceId,
  );
  const payoutDebit = (payoutJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const payoutCredit = (payoutJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.credit),
    0,
  );
  const hasPayableDebit = (payoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wagesPayable?.id &&
      Math.abs(Number(line.debit) - remainderPayoutAmount) < 0.0001,
  );
  const hasCashCredit = (payoutJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cashBank?.id &&
      Math.abs(Number(line.credit) - remainderPayoutAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-payroll-payout',
    ok:
      Boolean(payoutJournal) &&
      payoutJournal.status === 'POSTED' &&
      payoutJournal.entryDate === '2026-12-31' &&
      Math.abs(payoutDebit - payoutCredit) < 0.0001 &&
      Math.abs(payoutDebit - remainderPayoutAmount) < 0.0001 &&
      hasPayableDebit &&
      hasCashCredit,
    number: payoutJournal?.number,
    entryDate: payoutJournal?.entryDate,
    debit: payoutDebit,
    credit: payoutCredit,
  });

  let duplicatePayoutBlocked = false;
  try {
    await req(`/payroll-runs/${payrollRun.id}/payout`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    duplicatePayoutBlocked = error.status === 400;
  }
  results.push({
    step: 'payout-payroll-run-twice-blocked',
    ok: duplicatePayoutBlocked,
  });

  let cancelApprovedLeaveAfterPayrollBlocked = false;
  try {
    await req(`/leave-requests/${leaveDraft.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelApprovedLeaveAfterPayrollBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-approved-leave-after-payroll-blocked',
    ok: cancelApprovedLeaveAfterPayrollBlocked,
  });

  let cancelApprovedOtAfterPayrollBlocked = false;
  try {
    await req(`/overtime-requests/${otDraft.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelApprovedOtAfterPayrollBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-approved-overtime-after-payroll-blocked',
    ok: cancelApprovedOtAfterPayrollBlocked,
  });

  let lifoReverseBlocked = false;
  try {
    await req(`/payroll-runs/${payrollRun.id}/payouts/1/reverse`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    lifoReverseBlocked = error.status === 400;
  }
  results.push({
    step: 'payroll-payout-reverse-lifo-blocked',
    ok: lifoReverseBlocked,
  });

  const reverseSecond = await req(`/payroll-runs/${payrollRun.id}/payouts/2/reverse`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'payroll-payout-reverse-seq2',
    ok:
      reverseSecond.status === 'PARTIALLY_PAID' &&
      Math.abs(Number(reverseSecond.paidAmount) - partialPayoutAmount) < 0.0001 &&
      Math.abs(Number(reverseSecond.openAmount) - remainderPayoutAmount) < 0.0001 &&
      (reverseSecond.payouts ?? []).some((p) => p.seq === 2 && p.reversed === true) &&
      (reverseSecond.payouts ?? []).some((p) => p.seq === 1 && p.reversed === false),
    status: reverseSecond?.status,
    paidAmount: reverseSecond?.paidAmount,
  });

  const reverseFirst = await req(`/payroll-runs/${payrollRun.id}/payouts/1/reverse`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'payroll-payout-reverse-seq1-clears-paid',
    ok:
      reverseFirst.status === 'POSTED' &&
      Math.abs(Number(reverseFirst.paidAmount)) < 0.0001 &&
      reverseFirst.paidAt == null &&
      (reverseFirst.payouts ?? []).filter((p) => !p.reversed).length === 0,
    status: reverseFirst?.status,
    paidAmount: reverseFirst?.paidAmount,
    paidAt: reverseFirst?.paidAt,
  });

  const reverseJournals = await reqPaged(
    `/gl/journals?sourceType=journal_reverse&pageSize=100`,
    { token },
  );
  const payoutOriginalIds = [partialPayoutJournal?.id, payoutJournal?.id].filter(Boolean);
  const hasPayoutReversal = (reverseJournals.items ?? []).some(
    (row) =>
      row.status === 'POSTED' &&
      payoutOriginalIds.includes(row.reversesJournalId),
  );
  results.push({
    step: 'gl-journal-after-payroll-payout-reverse',
    ok: hasPayoutReversal,
    reverseCount: (reverseJournals.items ?? []).length,
  });

  const unpostedPayroll = await req(`/payroll-runs/${payrollRun.id}/unpost`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'payroll-unpost-to-draft',
    ok: unpostedPayroll.status === 'DRAFT' && unpostedPayroll.postedAt == null,
    status: unpostedPayroll?.status,
    postedAt: unpostedPayroll?.postedAt,
  });

  const leaveCancelAfterUnpost = await req(`/leave-requests/${leaveDraft.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-approved-leave-after-payroll-unpost',
    ok: leaveCancelAfterUnpost?.status === 'CANCELLED' || leaveCancelAfterUnpost?.id === leaveDraft.id,
    status: leaveCancelAfterUnpost?.status,
  });

  const repostedPayroll = await req(`/payroll-runs/${payrollRun.id}/post`, {
    method: 'POST',
    token,
  });
  const repostSourceId = `${payrollRun.id}#1`;
  const repostJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run&sourceId=${encodeURIComponent(repostSourceId)}`,
    { token },
  );
  const repostAccrual = (repostJournals.items ?? []).find(
    (row) => row.sourceType === 'payroll_run' && row.sourceId === repostSourceId,
  );
  const repostDebit = (repostAccrual?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const repostCredit = (repostAccrual?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.credit),
    0,
  );
  const repostReversalsBefore = repostAccrual
    ? await reqPaged(
        `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(repostAccrual.id)}`,
        { token },
      )
    : { items: [] };
  const reUnpostedPayroll = await req(`/payroll-runs/${payrollRun.id}/unpost`, {
    method: 'POST',
    token,
  });
  const repostReversalsAfter = repostAccrual
    ? await reqPaged(
        `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(repostAccrual.id)}`,
        { token },
      )
    : { items: [] };
  results.push({
    step: 'payroll-repost-after-unpost-posts-new-accrual',
    ok:
      repostedPayroll.status === 'POSTED' &&
      Boolean(repostedPayroll.postedAt) &&
      repostAccrual?.status === 'POSTED' &&
      Math.abs(repostDebit - expectedPayrollExpense) < 0.0001 &&
      Math.abs(repostDebit - repostCredit) < 0.0001 &&
      (repostReversalsBefore.items ?? []).length === 0 &&
      reUnpostedPayroll.status === 'DRAFT' &&
      reUnpostedPayroll.postedAt == null &&
      (repostReversalsAfter.items ?? []).length === 1,
    status: repostedPayroll?.status,
    repostSourceId,
    newAccrual: Boolean(repostAccrual),
    newAccrualDebit: repostDebit,
    reversalsBeforeSecondUnpost: (repostReversalsBefore.items ?? []).length,
    statusAfterSecondUnpost: reUnpostedPayroll?.status,
    reversalsAfterSecondUnpost: (repostReversalsAfter.items ?? []).length,
  });

  return { smokeEmployee, hrOrg, meForHr };
}
