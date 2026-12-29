export async function runShiftAnomalyPayrollSuite({
  req,
  reqPaged,
  results,
  token,
  organizationId,
  approveDocument,
}) {
  const stamp = Date.now().toString(36);
  const shift = await req('/work-shifts', {
    method: 'POST',
    token,
    body: {
      code: `SH-ANOM-${stamp}`,
      name: 'Smoke Shift Anomaly Payroll',
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 60,
      lateGraceMinutes: 0,
      earlyLeaveGraceMinutes: 0,
      // Mondays only keeps the expected anomaly list small and deterministic.
      workWeekdays: 1,
      isActive: true,
      payrollDeductAnomalies: true,
    },
  });
  const employee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-ANOM-${stamp}`,
      name: 'Smoke Shift Anomaly Employee',
      organizationId,
      status: 'ACTIVE',
      hireDate: '2024-01-15',
      baseSalary: 2175,
      defaultShiftId: shift.id,
    },
  });
  const lineFor = (run, employeeId) =>
    (run.lines ?? []).find((line) => line.employeeId === employeeId);

  // New shifts must default to non-deducting; enabling is an explicit choice.
  const defaultShift = await req('/work-shifts', {
    method: 'POST',
    token,
    body: {
      code: `SH-ANOM-OFF-${stamp}`,
      name: 'Smoke Shift Anomaly Default Off',
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 60,
      lateGraceMinutes: 0,
      earlyLeaveGraceMinutes: 0,
      workWeekdays: 1,
      isActive: true,
    },
  });
  results.push({
    step: 'shift-deduct-default-off',
    ok:
      defaultShift?.payrollDeductAnomalies === false &&
      Array.isArray(defaultShift?.ruleHistory) &&
      defaultShift.ruleHistory.length === 1 &&
      defaultShift.ruleHistory[0]?.payrollDeductAnomalies === false,
    enabled: defaultShift?.payrollDeductAnomalies,
    ruleHistory: defaultShift?.ruleHistory?.length,
  });
  await req(`/work-shifts/${defaultShift.id}`, { method: 'DELETE', token });

  const pastRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2024, month: 1 },
  });
  const pastLine = lineFor(pastRun, employee.id);
  results.push({
    step: 'shift-anomaly-payroll-clips-prehire',
    ok:
      Boolean(pastLine) &&
      // 2024-01-15/22/29 are the three Mondays on/after hire; Jan 1/8 are pre-hire.
      Number(pastLine.shiftAnomalyMinutes) === 1440 &&
      Number(pastLine.shiftAnomalyDeduction) > 0,
    minutes: pastLine?.shiftAnomalyMinutes,
    deduction: pastLine?.shiftAnomalyDeduction,
  });

  const futureRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2099, month: 1 },
  });
  const futureLine = lineFor(futureRun, employee.id);
  results.push({
    step: 'shift-anomaly-payroll-skips-incomplete-future-month',
    ok:
      Boolean(futureLine) &&
      Number(futureLine.shiftAnomalyMinutes) === 0 &&
      Number(futureLine.shiftAnomalyDeduction) === 0,
    minutes: futureLine?.shiftAnomalyMinutes,
    deduction: futureLine?.shiftAnomalyDeduction,
  });
  await req(`/payroll-runs/${pastRun.id}/cancel`, { method: 'POST', token });
  await req(`/payroll-runs/${futureRun.id}/cancel`, { method: 'POST', token });

  // Tenant holiday: the report shows HOLIDAY and payroll excludes the date.
  const holiday = await req('/hr-holidays', {
    method: 'POST',
    token,
    body: { holidayDate: '2024-01-22', name: 'Smoke Anomaly Holiday' },
  });
  const holidayReport = await req(
    `/attendance/shift-report?from=2024-01-22&to=2024-01-22&employeeId=${encodeURIComponent(employee.id)}`,
    { token },
  );
  results.push({
    step: 'shift-anomaly-holiday-report-kind',
    ok:
      Array.isArray(holidayReport) &&
      holidayReport.some(
        (row) =>
          row.workDate === '2024-01-22' &&
          row.kind === 'HOLIDAY' &&
          row.source === 'HOLIDAY' &&
          row.payrollDeductAnomalies === false,
      ),
  });
  const holidayRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2024, month: 1 },
  });
  const holidayLine = lineFor(holidayRun, employee.id);
  results.push({
    step: 'shift-anomaly-payroll-holiday-excluded',
    ok:
      Boolean(holidayLine) &&
      // Jan 15 and Jan 29 remain missing; Jan 22 is a registered holiday.
      Number(holidayLine.shiftAnomalyMinutes) === 960 &&
      Number(holidayLine.shiftAnomalyDeduction) > 0,
    minutes: holidayLine?.shiftAnomalyMinutes,
    deduction: holidayLine?.shiftAnomalyDeduction,
  });
  await req(`/payroll-runs/${holidayRun.id}/cancel`, { method: 'POST', token });
  await req(`/hr-holidays/${holiday.id}`, { method: 'DELETE', token });

  // Effective-dated penalty rule: disabling from 2024-02 keeps Jan unchanged.
  const updatedShift = await req(`/work-shifts/${shift.id}`, {
    method: 'PUT',
    token,
    body: { payrollDeductAnomalies: false, ruleEffectiveFrom: '2024-02-01' },
  });
  results.push({
    step: 'shift-rule-history-effective-date',
    ok:
      Array.isArray(updatedShift.ruleHistory) &&
      updatedShift.ruleHistory.length === 2 &&
      updatedShift.ruleHistory[0]?.effectiveFrom === '1970-01-01' &&
      updatedShift.ruleHistory[0]?.payrollDeductAnomalies === true &&
      updatedShift.ruleHistory[1]?.effectiveFrom === '2024-02-01' &&
      updatedShift.ruleHistory[1]?.payrollDeductAnomalies === false,
    history: updatedShift?.ruleHistory,
  });

  const historyRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2024, month: 1 },
  });
  const historyLine = lineFor(historyRun, employee.id);
  results.push({
    step: 'shift-rule-history-preserves-earlier-month',
    ok:
      Boolean(historyLine) &&
      Number(historyLine.shiftAnomalyMinutes) === 1440 &&
      Number(historyLine.shiftAnomalyDeduction) > 0,
    minutes: historyLine?.shiftAnomalyMinutes,
    deduction: historyLine?.shiftAnomalyDeduction,
  });
  await req(`/payroll-runs/${historyRun.id}/cancel`, { method: 'POST', token });

  const disabledRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2024, month: 2 },
  });
  const disabledLine = lineFor(disabledRun, employee.id);
  results.push({
    step: 'shift-anomaly-payroll-per-shift-disable',
    ok:
      Boolean(disabledLine) &&
      Number(disabledLine.shiftAnomalyMinutes) === 0 &&
      Number(disabledLine.shiftAnomalyDeduction) === 0,
    minutes: disabledLine?.shiftAnomalyMinutes,
    deduction: disabledLine?.shiftAnomalyDeduction,
  });
  await req(`/payroll-runs/${disabledRun.id}/cancel`, { method: 'POST', token });

  // Punch → anomaly → payroll line → GL posting closed loop.
  const punchShift = await req('/work-shifts', {
    method: 'POST',
    token,
    body: {
      code: `SH-ANOM-PUNCH-${stamp}`,
      name: 'Smoke Shift Anomaly Punch Loop',
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 60,
      lateGraceMinutes: 0,
      earlyLeaveGraceMinutes: 0,
      workWeekdays: 1,
      isActive: true,
      payrollDeductAnomalies: true,
    },
  });
  const punchEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-ANOM-PUNCH-${stamp}`,
      name: 'Smoke Shift Anomaly Punch Employee',
      organizationId,
      status: 'ACTIVE',
      hireDate: '2024-01-01',
      baseSalary: 2175,
      defaultShiftId: punchShift.id,
    },
  });
  const punchRows = [
    // Mar 4: OK (09:00–18:00 Shanghai = 01:00–10:00 UTC).
    { date: '2024-03-04', inAt: '01:00:00.000Z', outAt: '10:00:00.000Z' },
    // Mar 11: late 30 minutes.
    { date: '2024-03-11', inAt: '01:30:00.000Z', outAt: '10:00:00.000Z' },
    // Mar 18: single punch → MISSING_OUT (480).
    { date: '2024-03-18', inAt: '01:00:00.000Z', outAt: null },
    // Mar 25: no punches → NO_PUNCH (480).
  ];
  const punchImport = await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: punchRows.flatMap((row) => {
        const out = [
          {
            employeeCode: punchEmployee.code,
            punchedAt: `${row.date}T${row.inAt}`,
            externalKey: `smoke-anom-${stamp}-${row.date}-in`,
          },
        ];
        if (row.outAt) {
          out.push({
            employeeCode: punchEmployee.code,
            punchedAt: `${row.date}T${row.outAt}`,
            externalKey: `smoke-anom-${stamp}-${row.date}-out`,
          });
        }
        return out;
      }),
    },
  });
  results.push({
    step: 'shift-anomaly-punch-import',
    ok: Number(punchImport.imported) === 5 && Number(punchImport.skipped) === 0,
    imported: punchImport?.imported,
    skipped: punchImport?.skipped,
  });

  await req('/accounting-periods/ensure-year', {
    method: 'POST',
    token,
    body: { year: 2024 },
  });
  const closedLoopRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2024, month: 3 },
  });
  const closedLoopLine = lineFor(closedLoopRun, punchEmployee.id);
  results.push({
    step: 'shift-anomaly-punch-payroll-minutes',
    ok:
      Boolean(closedLoopLine) &&
      // 30 late + 480 missing-out + 480 no-punch.
      Number(closedLoopLine.shiftAnomalyMinutes) === 990 &&
      Number(closedLoopLine.shiftAnomalyDeduction) > 0,
    minutes: closedLoopLine?.shiftAnomalyMinutes,
    deduction: closedLoopLine?.shiftAnomalyDeduction,
  });

  const postedClosedLoop = await req(`/payroll-runs/${closedLoopRun.id}/post`, {
    method: 'POST',
    token,
  });
  const closedLoopJournals = await reqPaged(
    `/gl/journals?sourceType=payroll_run&sourceId=${encodeURIComponent(closedLoopRun.id)}`,
    { token },
  );
  const closedLoopJournal = closedLoopJournals.items.find(
    (row) => row.sourceType === 'payroll_run' && row.sourceId === closedLoopRun.id,
  );
  const closedLoopDebit = (closedLoopJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const expectedExpense =
    Number(closedLoopRun.grossPay) + Number(closedLoopRun.employerContribution);
  results.push({
    step: 'shift-anomaly-payroll-post-gl',
    ok:
      postedClosedLoop.status === 'POSTED' &&
      Boolean(closedLoopJournal) &&
      closedLoopJournal.status === 'POSTED' &&
      Math.abs(closedLoopDebit - expectedExpense) < 0.0001,
    runStatus: postedClosedLoop?.status,
    journalId: closedLoopJournal?.id,
    debit: closedLoopDebit,
    expectedExpense,
  });

  // Half-day AM leave waives late minutes on that work date.
  const amShift = await req('/work-shifts', {
    method: 'POST',
    token,
    body: {
      code: `SH-ANOM-AM-${stamp}`,
      name: 'Smoke Shift Anomaly AM Leave',
      startTime: '09:00',
      endTime: '18:00',
      breakMinutes: 60,
      lateGraceMinutes: 0,
      earlyLeaveGraceMinutes: 0,
      workWeekdays: 1,
      isActive: true,
      payrollDeductAnomalies: true,
    },
  });
  const amEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-ANOM-AM-${stamp}`,
      name: 'Smoke Shift Anomaly AM Leave Employee',
      organizationId,
      status: 'ACTIVE',
      hireDate: '2024-04-01',
      baseSalary: 2175,
      defaultShiftId: amShift.id,
    },
  });
  // April 2024 Mondays: 1, 8, 15, 22, 29. Leave AM on Apr 8; punch late that day.
  const amLeaveDraft = await req('/leave-requests', {
    method: 'POST',
    token,
    body: {
      employeeId: amEmployee.id,
      leaveType: 'UNPAID',
      startDate: '2024-04-08',
      endDate: '2024-04-08',
      days: 0.5,
      daySession: 'AM',
      reason: 'smoke half-day AM leave',
    },
  });
  results.push({
    step: 'leave-half-day-am-create',
    ok:
      amLeaveDraft?.daySession === 'AM' &&
      Number(amLeaveDraft?.days) === 0.5 &&
      amLeaveDraft?.startDate === '2024-04-08',
    daySession: amLeaveDraft?.daySession,
    days: amLeaveDraft?.days,
  });
  await req(`/leave-requests/${amLeaveDraft.id}/submit`, { method: 'POST', token });
  await approveDocument(token, 'LEAVE_REQUEST', amLeaveDraft.id);

  await req('/attendance/punches/import', {
    method: 'POST',
    token,
    body: {
      rows: [
        {
          employeeCode: amEmployee.code,
          punchedAt: '2024-04-08T01:30:00.000Z',
          externalKey: `smoke-anom-am-${stamp}-in`,
        },
        {
          employeeCode: amEmployee.code,
          punchedAt: '2024-04-08T10:00:00.000Z',
          externalKey: `smoke-anom-am-${stamp}-out`,
        },
      ],
    },
  });

  const amRun = await req('/payroll-runs', {
    method: 'POST',
    token,
    body: { year: 2024, month: 4 },
  });
  const amLine = lineFor(amRun, amEmployee.id);
  results.push({
    step: 'shift-anomaly-half-day-am-waives-late',
    ok:
      Boolean(amLine) &&
      // Apr 1/15/22/29 NO_PUNCH = 1920; Apr 8 LATE waived by AM leave = 0.
      Number(amLine.shiftAnomalyMinutes) === 1920 &&
      Number(amLine.shiftAnomalyDeduction) > 0,
    minutes: amLine?.shiftAnomalyMinutes,
    deduction: amLine?.shiftAnomalyDeduction,
  });
  await req(`/payroll-runs/${amRun.id}/cancel`, { method: 'POST', token });
}
