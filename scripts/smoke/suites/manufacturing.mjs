export async function runManufacturingSuite({
  req,
  reqPaged,
  results,
  token,
  warehouse,
  vendor,
  customer,
  submitAndApprovePurchaseOrder,
  submitAndApproveSalesOrder,
  submitAndApproveWorkOrder,
  submitAndApproveSubcontractOrder,
  submitAndApprovePurchaseInvoice,
  completeAllWorkOrderOperations,
  sumStockQty,
}) {
  const stamp = Date.now().toString(36);
  const fgItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `FG-WO-${stamp}`,
      name: 'Smoke Finished Good',
      unit: 'pcs',
    },
  });
  const componentItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `CMP-WO-${stamp}`,
      name: 'Smoke Component',
      unit: 'pcs',
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: componentItem.id,
      warehouseId: warehouse.id,
      quantity: 20,
      reason: 'smoke manufacturing component stock',
    },
  });
  // A firm PO supplies the last unit price for WIP GL (issue qty × 2.5).
  const wipPricePoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: componentItem.id, quantity: 1, unitPrice: 2.5 }],
    },
  });
  const wipPricePo = await submitAndApprovePurchaseOrder(token, wipPricePoDraft.id);
  results.push({
    step: 'work-order-wip-price-po',
    ok: wipPricePo.status === 'SUBMITTED' && Number(wipPricePo.lines?.[0]?.unitPrice) === 2.5,
    status: wipPricePo?.status,
    unitPrice: wipPricePo?.lines?.[0]?.unitPrice,
  });
  const levelsBeforeMfg = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const componentQtyBefore = sumStockQty(levelsBeforeMfg, componentItem.id, warehouse.id);
  const fgQtyBefore = sumStockQty(levelsBeforeMfg, fgItem.id, warehouse.id);

  const bom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-${stamp}`,
      name: 'Smoke BOM',
      itemId: fgItem.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: componentItem.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'create-bom',
    ok:
      bom.isActive === true &&
      bom.itemId === fgItem.id &&
      Number(bom.outputQuantity) === 1 &&
      Number(bom.lines?.[0]?.quantity) === 2,
    id: bom?.id,
  });

  const workCenter = await req('/work-centers', {
    method: 'POST',
    token,
    body: {
      code: `WC-${stamp}`,
      name: 'Smoke Work Center',
      isActive: true,
      laborRatePerHour: 60,
      capacityMinutesPerDay: 480,
      changeoverMinutes: 0,
    },
  });
  results.push({
    step: 'create-work-center',
    ok:
      workCenter.code === `WC-${stamp}` &&
      workCenter.isActive === true &&
      Number(workCenter.laborRatePerHour) === 60 &&
      Number(workCenter.capacityMinutesPerDay) === 480 &&
      Number(workCenter.changeoverMinutes ?? 0) === 0,
    id: workCenter?.id,
    laborRatePerHour: workCenter?.laborRatePerHour,
    capacityMinutesPerDay: workCenter?.capacityMinutesPerDay,
    changeoverMinutes: workCenter?.changeoverMinutes,
  });

  const routing = await req('/routings', {
    method: 'POST',
    token,
    body: {
      code: `RT-${stamp}`,
      name: 'Smoke Routing',
      itemId: fgItem.id,
      isActive: true,
      operations: [
        {
          sequence: 10,
          workCenterId: workCenter.id,
          name: 'Cut',
          setupMinutes: 5,
          runMinutesPerUnit: 2,
        },
        {
          sequence: 20,
          workCenterId: workCenter.id,
          name: 'Assemble',
          setupMinutes: 0,
          runMinutesPerUnit: 3,
        },
      ],
    },
  });
  results.push({
    step: 'create-routing',
    ok:
      routing.isActive === true &&
      routing.itemId === fgItem.id &&
      (routing.operations?.length ?? 0) === 2 &&
      Number(routing.operations?.[0]?.sequence) === 10,
    id: routing?.id,
    opCount: routing?.operations?.length,
  });

  const workOrder = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 5,
      notes: 'smoke wo',
    },
  });
  const woOp0 = (workOrder.operations ?? []).find((op) => op.sequence === 10);
  results.push({
    step: 'create-work-order',
    ok:
      workOrder.status === 'DRAFT' &&
      workOrder.itemId === fgItem.id &&
      Number(workOrder.plannedQuantity) === 5 &&
      Number(workOrder.lines?.[0]?.requiredQuantity) === 10 &&
      Number(workOrder.lines?.[0]?.issuedQuantity) === 0 &&
      (workOrder.operations?.length ?? 0) === 2 &&
      Number(woOp0?.plannedMinutes) === 15 &&
      Number(woOp0?.laborAmount) === 15 &&
      Number(woOp0?.laborRatePerHour) === 60 &&
      woOp0?.status === 'PENDING',
    id: workOrder?.id,
    status: workOrder?.status,
    requiredQuantity: workOrder?.lines?.[0]?.requiredQuantity,
    opCount: workOrder?.operations?.length,
    plannedMinutes: woOp0?.plannedMinutes,
    laborAmount: woOp0?.laborAmount,
  });

  const releasedWo = await submitAndApproveWorkOrder(token, workOrder.id);
  results.push({
    step: 'release-work-order',
    ok: releasedWo.status === 'RELEASED',
    status: releasedWo?.status,
  });

  // Op10: 5+2×5=15; Op20: 0+3×5=15 → load 30 vs 480×7=3360
  const capacityLoad = await req(
    `/capacity/load?horizonDays=7&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const capacityRow = (capacityLoad.rows ?? []).find((row) => row.workCenterId === workCenter.id);
  results.push({
    step: 'capacity-load-after-release',
    ok:
      capacityLoad.horizonDays === 7 &&
      Number(capacityRow?.loadMinutes) === 30 &&
      Number(capacityRow?.capacityMinutes) === 3360 &&
      Math.abs(Number(capacityRow?.utilization) - 30 / 3360) < 0.0001 &&
      (capacityRow?.operations?.length ?? 0) === 2,
    loadMinutes: capacityRow?.loadMinutes,
    capacityMinutes: capacityRow?.capacityMinutes,
    utilization: capacityRow?.utilization,
    opCount: capacityRow?.operations?.length,
  });

  const capacitySchedule = await req('/capacity/schedule', {
    method: 'POST',
    token,
    body: {
      startDate: '2026-12-11',
      horizonDays: 7,
      warehouseId: warehouse.id,
    },
  });
  const scheduledOps = capacitySchedule.operations ?? [];
  const allScheduledOnStart =
    scheduledOps.length === 2 && scheduledOps.every((op) => op.scheduledDate === '2026-12-11');
  results.push({
    step: 'capacity-schedule-after-release',
    ok:
      capacitySchedule.startDate === '2026-12-11' &&
      capacitySchedule.horizonDays === 7 &&
      Number(capacitySchedule.scheduledCount) === 2 &&
      Number(capacitySchedule.unscheduledCount) === 0 &&
      allScheduledOnStart,
    scheduledCount: capacitySchedule.scheduledCount,
    unscheduledCount: capacitySchedule.unscheduledCount,
    dates: scheduledOps.map((op) => op.scheduledDate),
  });

  // APS lite: tiny daily capacity + dueDate → BACKWARD split across days.
  const apsWc = await req('/work-centers', {
    method: 'POST',
    token,
    body: {
      code: `WC-APS-${stamp}`,
      name: 'Smoke APS WC',
      isActive: true,
      laborRatePerHour: 0,
      capacityMinutesPerDay: 100,
    },
  });
  const apsRouting = await req('/routings', {
    method: 'POST',
    token,
    body: {
      code: `RT-APS-${stamp}`,
      name: 'Smoke APS Routing',
      itemId: fgItem.id,
      isActive: true,
      operations: [
        {
          sequence: 10,
          workCenterId: apsWc.id,
          name: 'APS Cut',
          setupMinutes: 0,
          runMinutesPerUnit: 20,
        },
        {
          sequence: 20,
          workCenterId: apsWc.id,
          name: 'APS Finish',
          setupMinutes: 0,
          runMinutesPerUnit: 15,
        },
      ],
    },
  });
  const apsWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 10,
      dueDate: '2026-12-14',
      notes: 'smoke aps',
    },
  });
  // Op10: 200m, Op20: 150m with 100/day → must span days.
  const apsReleased = await submitAndApproveWorkOrder(token, apsWo.id);
  const apsSchedule = await req('/capacity/schedule', {
    method: 'POST',
    token,
    body: {
      startDate: '2026-12-11',
      horizonDays: 5,
      warehouseId: warehouse.id,
      mode: 'BACKWARD',
      allowSplit: true,
    },
  });
  const apsOps = (apsSchedule.operations ?? []).filter((op) => op.workOrderId === apsReleased.id);
  const apsOp10 = apsOps.find((op) => op.sequence === 10);
  const apsOp20 = apsOps.find((op) => op.sequence === 20);
  const apsCalendar = await req(
    `/capacity/calendar?startDate=2026-12-11&horizonDays=5&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const daysWithApsLoad = (apsCalendar.days ?? []).filter((day) =>
    (day.centers ?? []).some(
      (c) =>
        c.workCenterId === apsWc.id &&
        Number(c.loadMinutes) > 0 &&
        (c.operations ?? []).some((op) => op.workOrderId === apsReleased.id),
    ),
  );
  results.push({
    step: 'capacity-aps-backward-split',
    ok:
      apsRouting?.isActive === true &&
      apsReleased.status === 'RELEASED' &&
      apsReleased.dueDate === '2026-12-14' &&
      apsSchedule.mode === 'BACKWARD' &&
      apsSchedule.allowSplit === true &&
      (apsSchedule.objective == null || apsSchedule.objective === 'SEQUENCE') &&
      Number(apsSchedule.metrics?.score) >= 0 &&
      Number(apsSchedule.scheduledCount) >= 2 &&
      (apsOp10?.scheduledSegments?.length ?? 0) >= 2 &&
      (apsOp20?.scheduledSegments?.length ?? 0) >= 1 &&
      apsOp10?.scheduledEndDate <= apsOp20?.scheduledDate &&
      daysWithApsLoad.length >= 2,
    dueDate: apsReleased?.dueDate,
    op10Segments: apsOp10?.scheduledSegments?.length,
    op20Segments: apsOp20?.scheduledSegments?.length,
    daysWithLoad: daysWithApsLoad.length,
    objective: apsSchedule?.objective,
    score: apsSchedule?.metrics?.score,
  });

  const apsOptSchedule = await req('/capacity/schedule', {
    method: 'POST',
    token,
    body: {
      startDate: '2026-12-11',
      horizonDays: 5,
      warehouseId: warehouse.id,
      mode: 'FORWARD',
      allowSplit: true,
      optimizeBest: true,
    },
  });
  results.push({
    step: 'capacity-aps-optimize-best',
    ok:
      apsOptSchedule.optimizeBest === true &&
      ['SEQUENCE', 'DUE_DATE', 'MIN_CHANGEOVER'].includes(apsOptSchedule.objective) &&
      Number(apsOptSchedule.metrics?.unscheduledCount) ===
        Number(apsOptSchedule.unscheduledCount) &&
      Number(apsOptSchedule.metrics?.score) >= 0 &&
      Number(apsOptSchedule.scheduledCount) >= 1,
    objective: apsOptSchedule?.objective,
    score: apsOptSchedule?.metrics?.score,
    changeover: apsOptSchedule?.metrics?.changeoverMinutes,
  });

  // Kit readiness + WC changeover lite.
  const kitStatusReady = await req(`/work-orders/${workOrder.id}/kit-status`, { token });
  results.push({
    step: 'work-order-kit-status-ready',
    ok:
      kitStatusReady.workOrderId === workOrder.id &&
      kitStatusReady.ready === true &&
      (kitStatusReady.lines ?? []).every((line) => line.ready === true),
    ready: kitStatusReady?.ready,
    lineCount: kitStatusReady?.lines?.length,
  });

  const kitShortWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 50,
      notes: 'smoke kit short',
    },
  });
  const kitShortReleased = await submitAndApproveWorkOrder(token, kitShortWo.id);
  const kitStatusShort = await req(`/work-orders/${kitShortReleased.id}/kit-status`, { token });
  let kitIssueBlocked = false;
  try {
    await req(`/work-orders/${kitShortReleased.id}/issue`, {
      method: 'POST',
      token,
      body: {
        requireKit: true,
        lines: (kitShortReleased.lines ?? [])
          .map((line) => ({
            workOrderLineId: line.id,
            quantity: Math.max(0, Number(line.requiredQuantity) - Number(line.issuedQuantity)),
          }))
          .filter((line) => line.quantity > 0),
      },
    });
  } catch (error) {
    kitIssueBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-kit-require-gate',
    ok:
      kitShortReleased.status === 'RELEASED' &&
      kitStatusShort.ready === false &&
      kitIssueBlocked === true,
    ready: kitStatusShort?.ready,
    blocked: kitIssueBlocked,
  });

  let kitLockShortBlocked = false;
  try {
    await req(`/work-orders/${kitShortReleased.id}/kit-lock`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    kitLockShortBlocked =
      error.status === 409 || error.status === 400 || error.code === 'INSUFFICIENT_STOCK';
  }
  const kitLockWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke kit lock',
    },
  });
  const kitLockReleased = await submitAndApproveWorkOrder(token, kitLockWo.id);
  const kitLocked = await req(`/work-orders/${kitLockReleased.id}/kit-lock`, {
    method: 'POST',
    token,
    body: {},
  });
  const kitLockedStatus = await req(`/work-orders/${kitLockReleased.id}/kit-status`, { token });
  const kitLockedLine = (kitLocked.lines ?? [])[0];
  const levelsAfterKitLock = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100&itemId=${encodeURIComponent(componentItem.id)}`,
    { token },
  );
  const reservedAfterLock = (levelsAfterKitLock ?? []).reduce(
    (sum, row) => sum + Number(row.reservedQuantity ?? 0),
    0,
  );
  const kitIssued = await req(`/work-orders/${kitLockReleased.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: (kitLocked.lines ?? [])
        .map((line) => ({
          workOrderLineId: line.id,
          quantity: Math.max(0, Number(line.requiredQuantity) - Number(line.issuedQuantity)),
        }))
        .filter((line) => line.quantity > 0),
    },
  });
  const kitIssuedLine = (kitIssued.lines ?? [])[0];
  const kitIssuedStatus = await req(`/work-orders/${kitLockReleased.id}/kit-status`, { token });
  const kitUnissued = await req(`/work-orders/${kitLockReleased.id}/unissue`, {
    method: 'POST',
    token,
    body: {
      lines: (kitIssued.lines ?? [])
        .map((line) => ({
          workOrderLineId: line.id,
          quantity: Number(line.issuedQuantity),
        }))
        .filter((line) => line.quantity > 0),
    },
  });
  const kitUnissuedLine = (kitUnissued.lines ?? [])[0];
  const kitUnissuedStatus = await req(`/work-orders/${kitLockReleased.id}/kit-status`, { token });
  results.push({
    step: 'work-order-kit-lock',
    ok:
      kitLockShortBlocked === true &&
      kitLockedStatus.locked === true &&
      kitLockedStatus.ready === true &&
      Number(kitLockedLine?.reservedQuantity ?? 0) ===
        Number(kitLockedLine?.requiredQuantity ?? 0) &&
      reservedAfterLock >= Number(kitLockedLine?.requiredQuantity ?? 0) &&
      Number(kitIssuedLine?.reservedQuantity ?? 0) === 0 &&
      Number(kitIssuedLine?.issuedQuantity ?? 0) === Number(kitIssuedLine?.requiredQuantity ?? 0) &&
      kitIssued.kitLocked === true &&
      kitIssuedStatus.locked === true &&
      Number(kitUnissuedLine?.issuedQuantity ?? 0) === 0 &&
      Number(kitUnissuedLine?.reservedQuantity ?? 0) ===
        Number(kitUnissuedLine?.requiredQuantity ?? 0) &&
      kitUnissued.kitLocked === true &&
      kitUnissuedStatus.locked === true &&
      kitUnissuedStatus.ready === true,
    shortBlocked: kitLockShortBlocked,
    locked: kitLockedStatus?.locked,
    reservedBeforeIssue: kitLockedLine?.reservedQuantity,
    reservedAfterIssue: kitIssuedLine?.reservedQuantity,
    reservedAfterUnissue: kitUnissuedLine?.reservedQuantity,
    kitLockedAfterIssue: kitIssued?.kitLocked,
    stockReserved: reservedAfterLock,
  });

  const coWc = await req('/work-centers', {
    method: 'POST',
    token,
    body: {
      code: `WC-CO-${stamp}`,
      name: 'Smoke Changeover WC',
      isActive: true,
      laborRatePerHour: 0,
      capacityMinutesPerDay: 480,
      changeoverMinutes: 30,
    },
  });
  const coRouting = await req('/routings', {
    method: 'POST',
    token,
    body: {
      code: `RT-CO-${stamp}`,
      name: 'Smoke Changeover Routing',
      itemId: fgItem.id,
      isActive: true,
      operations: [
        {
          sequence: 10,
          workCenterId: coWc.id,
          name: 'CO Op',
          setupMinutes: 0,
          runMinutesPerUnit: 10,
        },
      ],
    },
  });
  const coWoA = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke changeover A',
    },
  });
  const coWoB = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke changeover B',
    },
  });
  const coReleasedA = await submitAndApproveWorkOrder(token, coWoA.id);
  const coReleasedB = await submitAndApproveWorkOrder(token, coWoB.id);
  const coSchedule = await req('/capacity/schedule', {
    method: 'POST',
    token,
    body: {
      startDate: '2026-12-11',
      horizonDays: 3,
      warehouseId: warehouse.id,
      mode: 'FORWARD',
      allowSplit: true,
    },
  });
  const coOps = (coSchedule.operations ?? []).filter(
    (op) => op.workOrderId === coReleasedA.id || op.workOrderId === coReleasedB.id,
  );
  const coApplied = coOps.some((op) => Number(op.changeoverMinutesApplied ?? 0) === 30);
  results.push({
    step: 'capacity-changeover-minutes',
    ok:
      Number(coWc.changeoverMinutes) === 30 &&
      coRouting?.isActive === true &&
      coReleasedA.status === 'RELEASED' &&
      coReleasedB.status === 'RELEASED' &&
      coApplied === true,
    changeoverMinutes: coWc?.changeoverMinutes,
    applied: coApplied,
    opCount: coOps.length,
  });

  const coMatrixRule = await req(`/work-centers/${coWc.id}/changeover-rules`, {
    method: 'POST',
    token,
    body: {
      fromItemId: '*',
      toItemId: '*',
      minutes: 45,
    },
  });
  const coMatrixList = await req(`/work-centers/${coWc.id}/changeover-rules`, {
    token,
  });
  const coMatrixSchedule = await req('/capacity/schedule', {
    method: 'POST',
    token,
    body: {
      startDate: '2026-12-11',
      horizonDays: 3,
      warehouseId: warehouse.id,
      mode: 'FORWARD',
      allowSplit: true,
    },
  });
  const coMatrixOps = (coMatrixSchedule.operations ?? []).filter(
    (op) => op.workOrderId === coReleasedA.id || op.workOrderId === coReleasedB.id,
  );
  const coMatrixApplied = coMatrixOps.some((op) => Number(op.changeoverMinutesApplied ?? 0) === 45);
  results.push({
    step: 'capacity-changeover-matrix',
    ok:
      Number(coMatrixRule.minutes) === 45 &&
      coMatrixRule.fromItemId === '*' &&
      coMatrixRule.toItemId === '*' &&
      Array.isArray(coMatrixList) &&
      coMatrixList.some((row) => row.id === coMatrixRule.id) &&
      coMatrixApplied === true,
    minutes: coMatrixRule?.minutes,
    applied: coMatrixApplied,
    listCount: coMatrixList?.length,
  });

  const capacityCalendar = await req(
    `/capacity/calendar?startDate=2026-12-11&horizonDays=7&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const day0 = (capacityCalendar.days ?? []).find((day) => day.date === '2026-12-11');
  const day0Center = (day0?.centers ?? []).find((row) => row.workCenterId === workCenter.id);
  results.push({
    step: 'capacity-calendar-after-schedule',
    ok:
      capacityCalendar.startDate === '2026-12-11' &&
      (capacityCalendar.unscheduled?.length ?? 0) === 0 &&
      Number(day0Center?.loadMinutes) === 30 &&
      (day0Center?.operations?.length ?? 0) === 2,
    loadMinutes: day0Center?.loadMinutes,
    opCount: day0Center?.operations?.length,
    unscheduled: capacityCalendar.unscheduled?.length,
  });

  const releasedOp =
    (releasedWo.operations ?? []).find((op) => op.sequence === 10) ??
    (workOrder.operations ?? []).find((op) => op.sequence === 10);
  const expectedLaborAmount = 15; // 15 min × 60/hour
  const afterOpComplete = await req(
    `/work-orders/${workOrder.id}/operations/${releasedOp.id}/complete`,
    { method: 'POST', token },
  );
  const doneOp = (afterOpComplete.operations ?? []).find((op) => op.id === releasedOp.id);
  results.push({
    step: 'work-order-operation-complete',
    ok:
      afterOpComplete.status === 'IN_PROGRESS' &&
      doneOp?.status === 'DONE' &&
      Number(doneOp?.plannedMinutes) === 15 &&
      Math.abs(Number(doneOp?.laborAmount) - expectedLaborAmount) < 0.0001 &&
      Math.abs(Number(afterOpComplete.wipAmount) - expectedLaborAmount) < 0.0001,
    status: afterOpComplete?.status,
    opStatus: doneOp?.status,
    wipAmount: afterOpComplete?.wipAmount,
  });

  const laborSourceId = `${workOrder.id}#1`;
  const laborJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_labor&sourceId=${encodeURIComponent(laborSourceId)}`,
    { token },
  );
  const laborJournal = laborJournals.items.find(
    (row) => row.sourceType === 'work_order_labor' && row.sourceId === laborSourceId,
  );
  const laborAccounts = await req('/gl/accounts?pageSize=100', { token });
  const laborWipAccount = (Array.isArray(laborAccounts) ? laborAccounts : []).find(
    (row) => row.code === '1403',
  );
  const laborExpenseAccount = (Array.isArray(laborAccounts) ? laborAccounts : []).find(
    (row) => row.code === '6602',
  );
  const hasLaborWipDebit = (laborJournal?.lines ?? []).some(
    (line) =>
      line.accountId === laborWipAccount?.id &&
      Math.abs(Number(line.debit) - expectedLaborAmount) < 0.0001,
  );
  const hasLaborExpenseCredit = (laborJournal?.lines ?? []).some(
    (line) =>
      line.accountId === laborExpenseAccount?.id &&
      Math.abs(Number(line.credit) - expectedLaborAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-work-order-labor',
    ok:
      Boolean(laborJournal) &&
      laborJournal.status === 'POSTED' &&
      hasLaborWipDebit &&
      hasLaborExpenseCredit,
    sourceId: laborJournal?.sourceId,
  });

  let overIssueBlocked = false;
  try {
    await req(`/work-orders/${workOrder.id}/issue`, {
      method: 'POST',
      token,
      body: {
        lines: [
          {
            workOrderLineId: workOrder.lines[0].id,
            quantity: 11,
          },
        ],
      },
    });
  } catch (error) {
    overIssueBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-over-issue-blocked',
    ok: overIssueBlocked,
  });

  let completeWithoutIssueBlocked = false;
  try {
    await req(`/work-orders/${workOrder.id}/complete`, {
      method: 'POST',
      token,
      body: { quantity: 1 },
    });
  } catch (error) {
    completeWithoutIssueBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-complete-without-issue-blocked',
    ok: completeWithoutIssueBlocked,
  });

  const backflushWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      notes: 'smoke backflush wo',
    },
  });
  await submitAndApproveWorkOrder(token, backflushWo.id);
  await completeAllWorkOrderOperations(token, backflushWo.id);
  const levelsBeforeBackflush = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const componentBeforeBackflush = sumStockQty(
    levelsBeforeBackflush,
    componentItem.id,
    warehouse.id,
  );
  const backflushed = await req(`/work-orders/${backflushWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 2, backflush: true },
  });
  const levelsAfterBackflush = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const componentAfterBackflush = sumStockQty(levelsAfterBackflush, componentItem.id, warehouse.id);
  results.push({
    step: 'work-order-complete-backflush',
    ok:
      backflushed.status === 'COMPLETED' &&
      Number(backflushed.completedQuantity) === 2 &&
      Number(backflushed.lines?.[0]?.issuedQuantity) === 4 &&
      componentAfterBackflush === componentBeforeBackflush - 4,
    status: backflushed?.status,
    issuedQuantity: backflushed?.lines?.[0]?.issuedQuantity,
    componentDelta: componentBeforeBackflush - componentAfterBackflush,
  });

  const issuedWo = await req(`/work-orders/${workOrder.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: workOrder.lines[0].id,
          quantity: 10,
        },
      ],
    },
  });
  const expectedWipIssueAmount = 25; // 10 × 2.5
  const expectedWipAfterIssue = expectedLaborAmount + expectedWipIssueAmount; // labor + materials
  results.push({
    step: 'issue-work-order',
    ok:
      issuedWo.status === 'IN_PROGRESS' &&
      Number(issuedWo.lines?.[0]?.issuedQuantity) === 10 &&
      Math.abs(Number(issuedWo.wipAmount) - expectedWipAfterIssue) < 0.0001,
    status: issuedWo?.status,
    issuedQuantity: issuedWo?.lines?.[0]?.issuedQuantity,
    wipAmount: issuedWo?.wipAmount,
  });

  const wipAccounts = await req('/gl/accounts?pageSize=100', { token });
  const wipAccount = (Array.isArray(wipAccounts) ? wipAccounts : []).find(
    (row) => row.code === '1403',
  );
  const purchaseExpenseAccount = (Array.isArray(wipAccounts) ? wipAccounts : []).find(
    (row) => row.code === '6401',
  );
  const fgAccount = (Array.isArray(wipAccounts) ? wipAccounts : []).find(
    (row) => row.code === '1405',
  );
  const issueSourceId = `${workOrder.id}#2`;
  const issueJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_issue&sourceId=${encodeURIComponent(issueSourceId)}`,
    { token },
  );
  const issueJournal = issueJournals.items.find(
    (row) => row.sourceType === 'work_order_issue' && row.sourceId === issueSourceId,
  );
  const hasWipDebit = (issueJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wipAccount?.id &&
      Math.abs(Number(line.debit) - expectedWipIssueAmount) < 0.0001,
  );
  const hasExpenseCredit = (issueJournal?.lines ?? []).some(
    (line) =>
      line.accountId === purchaseExpenseAccount?.id &&
      Math.abs(Number(line.credit) - expectedWipIssueAmount) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-work-order-issue',
    ok:
      Boolean(wipAccount) &&
      Boolean(purchaseExpenseAccount) &&
      Boolean(issueJournal) &&
      issueJournal.status === 'POSTED' &&
      hasWipDebit &&
      hasExpenseCredit,
    sourceId: issueJournal?.sourceId,
    wipAccountId: wipAccount?.id,
  });

  // Issued work order cancellation reverses stock and remaining WIP instead of
  // leaving 1403 permanently open.
  const cancelTestWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
    },
  });
  await submitAndApproveWorkOrder(token, cancelTestWo.id);
  const cancelTestWoFull = await req(`/work-orders/${cancelTestWo.id}`, {
    token,
  });
  const cancelTestLines = cancelTestWoFull.lines ?? [];
  const cancelIssueKey = `smoke-issue-${cancelTestWo.id}`;
  const cancelIssued = await req(`/work-orders/${cancelTestWo.id}/issue`, {
    method: 'POST',
    token,
    headers: { 'idempotency-key': cancelIssueKey },
    body: {
      lines: cancelTestLines.map((line) => ({
        workOrderLineId: line.id,
        quantity: Number(line.requiredQuantity),
      })),
    },
  });
  const cancelIssueRetry = await req(`/work-orders/${cancelTestWo.id}/issue`, {
    method: 'POST',
    token,
    headers: { 'idempotency-key': cancelIssueKey },
    body: {
      lines: cancelTestLines.map((line) => ({
        workOrderLineId: line.id,
        quantity: Number(line.requiredQuantity),
      })),
    },
  });
  results.push({
    step: 'issue-work-order-idempotent',
    ok:
      cancelIssueRetry.lines?.every(
        (line) =>
          Number(line.issuedQuantity) ===
          Number(cancelIssued.lines?.find((row) => row.id === line.id)?.issuedQuantity),
      ) === true,
    issuedQuantity: cancelIssued.lines?.[0]?.issuedQuantity,
  });
  const cancelledIssuedWo = await req(`/work-orders/${cancelTestWo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-issued-work-order-reverses-wip',
    ok:
      cancelledIssuedWo.status === 'CANCELLED' &&
      Math.abs(Number(cancelledIssuedWo.wipAmount)) < 0.0001 &&
      (cancelledIssuedWo.lines ?? []).every((line) => Number(line.issuedQuantity) === 0),
    status: cancelledIssuedWo?.status,
    wipAmount: cancelledIssuedWo?.wipAmount,
  });
  const cancelJournals = await reqPaged('/gl/journals?sourceType=work_order_cancel&pageSize=50', {
    token,
  });
  const cancelJournal = (cancelJournals.items ?? []).find(
    (row) =>
      row.sourceType === 'work_order_cancel' &&
      String(row.sourceId ?? '').startsWith(`${cancelTestWo.id}#`),
  );
  const cancelWipCredit = (cancelJournal?.lines ?? [])
    .filter((line) => line.accountId === wipAccount?.id)
    .reduce((sum, line) => sum + Number(line.credit), 0);
  results.push({
    step: 'cancel-issued-work-order-gl-reversal',
    ok:
      Boolean(cancelJournal) &&
      cancelJournal.status === 'POSTED' &&
      Math.abs(cancelWipCredit - Number(cancelIssued.wipAmount)) < 0.0001,
    sourceId: cancelJournal?.sourceId,
    creditWip: cancelWipCredit,
  });

  let completePendingOpsBlocked = false;
  try {
    await req(`/work-orders/${workOrder.id}/complete`, {
      method: 'POST',
      token,
      body: { quantity: 5 },
    });
  } catch (error) {
    completePendingOpsBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-complete-pending-ops-blocked',
    ok: completePendingOpsBlocked,
  });

  // Op20: setup 0 + run 3×5 = 15 min × 60/hour = 15
  const expectedLaborOp20 = 15;
  const afterAllOps = await completeAllWorkOrderOperations(token, workOrder.id);
  const expectedWipBeforeComplete = expectedWipAfterIssue + expectedLaborOp20;
  results.push({
    step: 'work-order-all-operations-done',
    ok:
      (afterAllOps.operations ?? []).every((op) => op.status === 'DONE') &&
      Math.abs(Number(afterAllOps.wipAmount) - expectedWipBeforeComplete) < 0.0001,
    wipAmount: afterAllOps?.wipAmount,
    pendingOps: (afterAllOps.operations ?? []).filter((op) => op.status === 'PENDING').length,
  });

  const completeRequestKey = `smoke-complete-${workOrder.id}`;
  const completedWo = await req(`/work-orders/${workOrder.id}/complete`, {
    method: 'POST',
    token,
    headers: { 'idempotency-key': completeRequestKey },
    body: { quantity: 5 },
  });
  const completedWoRetry = await req(`/work-orders/${workOrder.id}/complete`, {
    method: 'POST',
    token,
    headers: { 'idempotency-key': completeRequestKey },
    body: { quantity: 5 },
  });
  results.push({
    step: 'complete-work-order',
    ok:
      completedWo.status === 'COMPLETED' &&
      Number(completedWo.completedQuantity) === 5 &&
      Number(completedWoRetry.completedQuantity) === 5 &&
      Math.abs(Number(completedWo.wipAmount) - 0) < 0.0001 &&
      Number(completedWo.completedCostAmount) > 0,
    status: completedWo?.status,
    completedQuantity: completedWo?.completedQuantity,
    wipAmount: completedWo?.wipAmount,
    completedCostAmount: completedWo?.completedCostAmount,
  });

  // labor#1 + issue#2 + labor#3 + complete#4
  const completeSourceId = `${workOrder.id}#4`;
  const completeJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_complete&sourceId=${encodeURIComponent(completeSourceId)}`,
    { token },
  );
  const completeJournal = completeJournals.items.find(
    (row) => row.sourceType === 'work_order_complete' && row.sourceId === completeSourceId,
  );
  const hasFgDebit = (completeJournal?.lines ?? []).some(
    (line) =>
      line.accountId === fgAccount?.id &&
      Math.abs(Number(line.debit) - expectedWipBeforeComplete) < 0.0001,
  );
  const hasWipCredit = (completeJournal?.lines ?? []).some(
    (line) =>
      line.accountId === wipAccount?.id &&
      Math.abs(Number(line.credit) - expectedWipBeforeComplete) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-work-order-complete',
    ok:
      Boolean(fgAccount) &&
      Boolean(completeJournal) &&
      completeJournal.status === 'POSTED' &&
      hasFgDebit &&
      hasWipCredit,
    sourceId: completeJournal?.sourceId,
    fgAccountId: fgAccount?.id,
  });

  const levelsAfterMfg = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const componentQtyAfter = sumStockQty(levelsAfterMfg, componentItem.id, warehouse.id);
  const fgQtyAfter = sumStockQty(levelsAfterMfg, fgItem.id, warehouse.id);
  results.push({
    step: 'work-order-stock-levels',
    ok:
      // Kit-lock issued 2 then unissued 2 (net 0), backflush issued 4,
      // and the main WO issued 10.
      Math.abs(componentQtyAfter - (componentQtyBefore - 14)) < 1e-9 &&
      Math.abs(fgQtyAfter - (fgQtyBefore + 7)) < 1e-9,
    componentBefore: componentQtyBefore,
    componentAfter: componentQtyAfter,
    fgBefore: fgQtyBefore,
    fgAfter: fgQtyAfter,
  });

  // 2 FG came from the backflush run (10 WIP on the zero-labor APS work center),
  // and the main WO adds 5 @ 55/5. Weighted unit cost = (10 + 55) / 7.
  const expectedFgUnitCost = 65 / 7;
  const fgItemAfterMfg = await req(`/items/${fgItem.id}`, { token });
  results.push({
    step: 'fg-unit-cost-after-wo-complete',
    ok: Math.abs(Number(fgItemAfterMfg.unitCost) - expectedFgUnitCost) < 0.0001,
    unitCost: fgItemAfterMfg?.unitCost,
    expected: expectedFgUnitCost,
  });

  // --- WO scrap lite: issue → scrap writes off WIP (no FG inbound) ---
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: componentItem.id,
      warehouseId: warehouse.id,
      quantity: 10,
      reason: 'smoke scrap wo component stock',
    },
  });
  const scrapWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 4,
      notes: 'smoke scrap wo',
    },
  });
  await submitAndApproveWorkOrder(token, scrapWo.id);
  const scrapIssued = await req(`/work-orders/${scrapWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: scrapWo.lines[0].id,
          quantity: 8,
        },
      ],
    },
  });
  const expectedScrapIssueWip = 20; // 8 × 2.5
  results.push({
    step: 'issue-work-order-for-scrap',
    ok:
      scrapIssued.status === 'IN_PROGRESS' &&
      Number(scrapIssued.lines?.[0]?.issuedQuantity) === 8 &&
      Math.abs(Number(scrapIssued.wipAmount) - expectedScrapIssueWip) < 0.0001,
    wipAmount: scrapIssued?.wipAmount,
  });
  const levelsBeforeScrap = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const fgBeforeScrap = sumStockQty(levelsBeforeScrap, fgItem.id, warehouse.id);
  const scrapedWo = await req(`/work-orders/${scrapWo.id}/scrap`, {
    method: 'POST',
    token,
    body: { quantity: 4 },
  });
  results.push({
    step: 'scrap-work-order',
    ok:
      scrapedWo.status === 'COMPLETED' &&
      Number(scrapedWo.scrapedQuantity) === 4 &&
      Number(scrapedWo.completedQuantity) === 0 &&
      Math.abs(Number(scrapedWo.wipAmount)) < 0.0001 &&
      Number(scrapedWo.scrapedCostAmount) > 0,
    status: scrapedWo?.status,
    scrapedQuantity: scrapedWo?.scrapedQuantity,
    wipAmount: scrapedWo?.wipAmount,
    scrapedCostAmount: scrapedWo?.scrapedCostAmount,
  });
  const scrapSourceId = `${scrapWo.id}#2`;
  const scrapJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_scrap&sourceId=${encodeURIComponent(scrapSourceId)}`,
    { token },
  );
  const scrapJournal = scrapJournals.items.find(
    (row) => row.sourceType === 'work_order_scrap' && row.sourceId === scrapSourceId,
  );
  const scrapGlAccounts = await req('/gl/accounts?pageSize=100', { token });
  const scrap6401 = (Array.isArray(scrapGlAccounts) ? scrapGlAccounts : []).find(
    (row) => row.code === '6401',
  );
  const scrap1403 = (Array.isArray(scrapGlAccounts) ? scrapGlAccounts : []).find(
    (row) => row.code === '1403',
  );
  results.push({
    step: 'gl-journal-after-work-order-scrap',
    ok:
      Boolean(scrapJournal) &&
      (scrapJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scrap6401?.id &&
          Math.abs(Number(line.debit) - expectedScrapIssueWip) < 0.0001,
      ) &&
      (scrapJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scrap1403?.id &&
          Math.abs(Number(line.credit) - expectedScrapIssueWip) < 0.0001,
      ),
    journalId: scrapJournal?.id,
  });
  const levelsAfterScrap = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const fgAfterScrap = sumStockQty(levelsAfterScrap, fgItem.id, warehouse.id);
  results.push({
    step: 'scrap-work-order-no-fg-inbound',
    ok: Math.abs(fgAfterScrap - fgBeforeScrap) < 0.0001,
    fgBefore: fgBeforeScrap,
    fgAfter: fgAfterScrap,
  });

  // --- WO unscrap → unissue → cancel correction chain ---
  const unscrapedPartial = await req(`/work-orders/${scrapWo.id}/unscrap`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  results.push({
    step: 'work-order-unscrap-partial',
    ok:
      Number(unscrapedPartial.scrapedQuantity) === 2 &&
      Number(unscrapedPartial.scrapedCostAmount) > 0 &&
      unscrapedPartial.status === 'IN_PROGRESS' &&
      Math.abs(Number(unscrapedPartial.wipAmount) - expectedScrapIssueWip / 2) < 0.0001,
    status: unscrapedPartial?.status,
    scrapedQuantity: unscrapedPartial?.scrapedQuantity,
    wipAmount: unscrapedPartial?.wipAmount,
  });
  const unscrapSourceId = `${scrapWo.id}#3`;
  const unscrapJournals = await reqPaged(
    `/gl/journals?sourceType=work_order_scrap_reverse&sourceId=${encodeURIComponent(unscrapSourceId)}`,
    { token },
  );
  const unscrapJournal = unscrapJournals.items.find(
    (row) =>
      row.sourceType === 'work_order_scrap_reverse' && row.sourceId === unscrapSourceId,
  );
  results.push({
    step: 'gl-journal-after-work-order-unscrap',
    ok:
      Boolean(unscrapJournal) &&
      (unscrapJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scrap1403?.id &&
          Math.abs(Number(line.debit) - expectedScrapIssueWip / 2) < 0.0001,
      ) &&
      (unscrapJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scrap6401?.id &&
          Math.abs(Number(line.credit) - expectedScrapIssueWip / 2) < 0.0001,
      ),
    journalId: unscrapJournal?.id,
  });
  const unscrapedFull = await req(`/work-orders/${scrapWo.id}/unscrap`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const unscrapUnissued = await req(`/work-orders/${scrapWo.id}/unissue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: scrapWo.lines[0].id,
          quantity: 8,
        },
      ],
    },
  });
  const unscrapCancelled = await req(`/work-orders/${scrapWo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'work-order-unscrap-then-unissue-cancel',
    ok:
      Number(unscrapedFull.scrapedQuantity) === 0 &&
      Math.abs(Number(unscrapedFull.scrapedCostAmount)) < 0.0001 &&
      Number(unscrapUnissued.lines?.[0]?.issuedQuantity) === 0 &&
      unscrapCancelled.status === 'CANCELLED',
    scrapedQuantity: unscrapedFull?.scrapedQuantity,
    issuedQuantity: unscrapUnissued?.lines?.[0]?.issuedQuantity,
    status: unscrapCancelled?.status,
  });

  // --- WO FG uncomplete → unissue → cancel correction chain ---
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: componentItem.id,
      warehouseId: warehouse.id,
      quantity: 8,
      reason: 'smoke uncomplete wo component stock',
    },
  });
  const uncompleteWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 4,
      notes: 'smoke wo uncomplete',
    },
  });
  await submitAndApproveWorkOrder(token, uncompleteWo.id);
  const uncompleteIssued = await req(`/work-orders/${uncompleteWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: uncompleteWo.lines[0].id,
          quantity: 8,
        },
      ],
    },
  });
  await completeAllWorkOrderOperations(token, uncompleteWo.id);
  const uncompletePartial = await req(`/work-orders/${uncompleteWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  results.push({
    step: 'work-order-partial-complete-for-uncomplete',
    ok:
      uncompleteIssued.status === 'IN_PROGRESS' &&
      Number(uncompletePartial.completedQuantity) === 2 &&
      Number(uncompletePartial.completedCostAmount) > 0 &&
      Number(uncompletePartial.completedCostQuantity) === 2,
    completedQuantity: uncompletePartial?.completedQuantity,
    completedCostAmount: uncompletePartial?.completedCostAmount,
    completedCostQuantity: uncompletePartial?.completedCostQuantity,
  });
  const levelsBeforeUncomplete = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const fgBeforeUncomplete = sumStockQty(levelsBeforeUncomplete, fgItem.id, warehouse.id);
  const uncompletedWo = await req(`/work-orders/${uncompleteWo.id}/uncomplete`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const expectedUncompleteAmount = Number(uncompletePartial.completedCostAmount);
  const uncompleteJournals = await reqPaged(
    '/gl/journals?sourceType=work_order_uncomplete&pageSize=100',
    { token },
  );
  const uncompleteJournal = uncompleteJournals.items.find(
    (row) =>
      row.sourceType === 'work_order_uncomplete' &&
      String(row.sourceId ?? '').startsWith(`${uncompleteWo.id}#`),
  );
  const levelsAfterUncomplete = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const fgAfterUncomplete = sumStockQty(levelsAfterUncomplete, fgItem.id, warehouse.id);
  results.push({
    step: 'work-order-uncomplete',
    ok:
      Number(uncompletedWo.completedQuantity) === 0 &&
      Math.abs(Number(uncompletedWo.completedCostAmount)) < 0.0001 &&
      Number(uncompletedWo.completedCostQuantity) === 0 &&
      uncompletedWo.status === 'IN_PROGRESS' &&
      Math.abs(fgAfterUncomplete - (fgBeforeUncomplete - 2)) < 0.0001 &&
      Boolean(uncompleteJournal) &&
      (uncompleteJournal?.lines ?? []).some(
        (line) =>
          line.accountId === wipAccount?.id &&
          Math.abs(Number(line.debit) - expectedUncompleteAmount) < 0.0001,
      ) &&
      (uncompleteJournal?.lines ?? []).some(
        (line) =>
          line.accountId === fgAccount?.id &&
          Math.abs(Number(line.credit) - expectedUncompleteAmount) < 0.0001,
      ),
    status: uncompletedWo?.status,
    completedQuantity: uncompletedWo?.completedQuantity,
    completedCostQuantity: uncompletedWo?.completedCostQuantity,
    fgDelta: fgAfterUncomplete - fgBeforeUncomplete,
    uncompleteJournalId: uncompleteJournal?.id,
  });
  const uncompleteUnissued = await req(`/work-orders/${uncompleteWo.id}/unissue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: uncompleteWo.lines[0].id,
          quantity: 8,
        },
      ],
    },
  });
  const uncompleteCancelled = await req(`/work-orders/${uncompleteWo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'work-order-uncomplete-then-unissue-cancel',
    ok:
      Number(uncompleteUnissued.lines?.[0]?.issuedQuantity) === 0 &&
      uncompleteCancelled.status === 'CANCELLED',
    issuedQuantity: uncompleteUnissued?.lines?.[0]?.issuedQuantity,
    status: uncompleteCancelled?.status,
  });

  // --- WO uncomplete blocked while QI PENDING ---
  const qiFg = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `QI-FG-${Date.now()}`,
      name: 'Smoke QI FG',
      unit: 'pcs',
      inspectionRequired: true,
    },
  });
  const qiBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-QI-${Date.now()}`,
      name: 'Smoke QI BOM',
      itemId: qiFg.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: componentItem.id, quantity: 1 }],
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: componentItem.id,
      warehouseId: warehouse.id,
      quantity: 2,
      reason: 'smoke qi wo component',
    },
  });
  const qiWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: qiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke qi uncomplete block',
    },
  });
  await submitAndApproveWorkOrder(token, qiWo.id);
  await req(`/work-orders/${qiWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: qiWo.lines[0].id, quantity: 1 }],
    },
  });
  await req(`/work-orders/${qiWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  let qiUncompleteBlocked = false;
  try {
    await req(`/work-orders/${qiWo.id}/uncomplete`, {
      method: 'POST',
      token,
      body: { quantity: 1 },
    });
  } catch (error) {
    qiUncompleteBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-uncomplete-qi-pending-blocked',
    ok: qiUncompleteBlocked,
  });

  const cogsShipQty = 2;
  const expectedShipCogs = expectedFgUnitCost * cogsShipQty;
  const cogsSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: fgItem.id, quantity: cogsShipQty, unitPrice: 20 }],
    },
  });
  await submitAndApproveSalesOrder(token, cogsSo.id, warehouse.id);
  const cogsShipped = await req(`/sales-orders/${cogsSo.id}/ship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'ship-fg-so-for-cogs',
    ok: cogsShipped.status === 'SHIPPED',
    status: cogsShipped?.status,
  });

  const shipCogsSourceId = `${cogsSo.id}#1`;
  const shipCogsJournals = await reqPaged(
    `/gl/journals?sourceType=sales_order_ship&sourceId=${encodeURIComponent(shipCogsSourceId)}`,
    { token },
  );
  const shipCogsJournal = shipCogsJournals.items.find(
    (row) => row.sourceType === 'sales_order_ship' && row.sourceId === shipCogsSourceId,
  );
  const cogsAccounts = await req('/gl/accounts?pageSize=100', { token });
  const cogsExpenseAccount = (Array.isArray(cogsAccounts) ? cogsAccounts : []).find(
    (row) => row.code === '6402',
  );
  const cogsFgAccount = (Array.isArray(cogsAccounts) ? cogsAccounts : []).find(
    (row) => row.code === '1405',
  );
  const hasCogsDebit = (shipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsExpenseAccount?.id &&
      Math.abs(Number(line.debit) - expectedShipCogs) < 0.0001,
  );
  const hasFgCredit = (shipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsFgAccount?.id &&
      Math.abs(Number(line.credit) - expectedShipCogs) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-sales-ship-cogs',
    ok:
      Boolean(cogsExpenseAccount) &&
      Boolean(shipCogsJournal) &&
      shipCogsJournal.status === 'POSTED' &&
      hasCogsDebit &&
      hasFgCredit,
    sourceId: shipCogsJournal?.sourceId,
    expected: expectedShipCogs,
  });

  const cogsUnshipped = await req(`/sales-orders/${cogsSo.id}/unship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const unshipCogsSourceId = `${cogsSo.id}#2`;
  const unshipCogsJournals = await reqPaged(
    `/gl/journals?sourceType=sales_order_unship&sourceId=${encodeURIComponent(unshipCogsSourceId)}`,
    { token },
  );
  const unshipCogsJournal = unshipCogsJournals.items.find(
    (row) => row.sourceType === 'sales_order_unship' && row.sourceId === unshipCogsSourceId,
  );
  const hasUnshipFgDebit = (unshipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsFgAccount?.id &&
      Math.abs(Number(line.debit) - expectedShipCogs) < 0.0001,
  );
  const hasUnshipCogsCredit = (unshipCogsJournal?.lines ?? []).some(
    (line) =>
      line.accountId === cogsExpenseAccount?.id &&
      Math.abs(Number(line.credit) - expectedShipCogs) < 0.0001,
  );
  results.push({
    step: 'gl-journal-after-sales-unship-cogs',
    ok:
      cogsUnshipped.status === 'CONFIRMED' &&
      Boolean(unshipCogsJournal) &&
      unshipCogsJournal.status === 'POSTED' &&
      hasUnshipFgDebit &&
      hasUnshipCogsCredit,
    status: cogsUnshipped?.status,
    sourceId: unshipCogsJournal?.sourceId,
  });

  const cancelableWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: bom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
    },
  });
  await submitAndApproveWorkOrder(token, cancelableWo.id);
  const cancelledWo = await req(`/work-orders/${cancelableWo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-released-work-order',
    ok: cancelledWo.status === 'CANCELLED',
    status: cancelledWo?.status,
  });

  const permissionCatalogEarly = await req('/permissions', { token });
  const mfgPermissionKeys = new Set(
    (Array.isArray(permissionCatalogEarly) ? permissionCatalogEarly : []).map(
      (row) => `${row.resource}:${row.action}`,
    ),
  );
  results.push({
    step: 'manufacturing-permissions-seeded',
    ok:
      mfgPermissionKeys.has('bom:read') &&
      mfgPermissionKeys.has('bom:create') &&
      mfgPermissionKeys.has('work_order:read') &&
      mfgPermissionKeys.has('work_order:create') &&
      mfgPermissionKeys.has('work_center:read') &&
      mfgPermissionKeys.has('routing:read'),
  });
  results.push({
    step: 'approval-permissions-seeded',
    ok:
      mfgPermissionKeys.has('approval_request:read') &&
      mfgPermissionKeys.has('approval_request:update'),
  });

  // Multi-level BOM flatten + simple MRP → DRAFT PO
  const multiStamp = `${stamp}-ml`;
  const leafRaw = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `LEAF-${multiStamp}`,
      name: 'Smoke Leaf Raw',
      unit: 'pcs',
    },
  });
  const subAsm = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SUB-${multiStamp}`,
      name: 'Smoke Subassembly',
      unit: 'pcs',
    },
  });
  const multiFg = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `MFG-${multiStamp}`,
      name: 'Smoke Multi FG',
      unit: 'pcs',
    },
  });
  const subBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-SUB-${multiStamp}`,
      name: 'Smoke Sub BOM',
      itemId: subAsm.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: leafRaw.id, quantity: 3 }],
    },
  });
  const multiBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-FG-${multiStamp}`,
      name: 'Smoke Multi FG BOM',
      itemId: multiFg.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: subAsm.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'create-multi-level-boms',
    ok:
      subBom.isActive === true &&
      multiBom.isActive === true &&
      multiBom.lines?.[0]?.componentItemId === subAsm.id,
    subBomId: subBom?.id,
    multiBomId: multiBom?.id,
  });

  let bomCycleBlocked = false;
  try {
    await req(`/boms/${subBom.id}`, {
      method: 'PUT',
      token,
      body: {
        lines: [{ componentItemId: multiFg.id, quantity: 1 }],
      },
    });
  } catch (error) {
    bomCycleBlocked = error.status === 400;
  }
  results.push({
    step: 'multi-level-bom-cycle-blocked',
    ok: bomCycleBlocked,
  });

  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: leafRaw.id,
      warehouseId: warehouse.id,
      quantity: 5,
      reason: 'smoke multi-level leaf stock',
    },
  });

  const multiWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
    },
  });
  const multiWoLeafLine = (multiWo.lines ?? []).find((line) => line.componentItemId === leafRaw.id);
  results.push({
    step: 'multi-level-wo-flattens-to-leaf',
    ok:
      multiWo.status === 'DRAFT' &&
      (multiWo.lines?.length ?? 0) === 1 &&
      multiWoLeafLine?.componentItemId === leafRaw.id &&
      Number(multiWoLeafLine?.requiredQuantity) === 12,
    lines: multiWo.lines?.length,
    requiredQuantity: multiWoLeafLine?.requiredQuantity,
  });
  await req(`/work-orders/${multiWo.id}/cancel`, { method: 'POST', token });

  const mrpPreview = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpLeaf = (mrpPreview.lines ?? []).find((line) => line.itemId === leafRaw.id);
  results.push({
    step: 'mrp-net-requirements-leaf',
    ok:
      Number(mrpLeaf?.grossQuantity) === 12 &&
      Number(mrpLeaf?.availableQuantity) === 5 &&
      Number(mrpLeaf?.openPurchaseQuantity) === 0 &&
      Number(mrpLeaf?.netQuantity) === 7,
    grossQuantity: mrpLeaf?.grossQuantity,
    availableQuantity: mrpLeaf?.availableQuantity,
    netQuantity: mrpLeaf?.netQuantity,
  });

  const mrpDraftQty = Number(mrpLeaf?.netQuantity ?? 7);
  const mrpPoResult = await req('/mrp/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [
        {
          itemId: leafRaw.id,
          quantity: mrpDraftQty,
          unitPrice: 1,
        },
      ],
    },
  });
  const mrpPo = mrpPoResult.purchaseOrder ?? mrpPoResult;
  results.push({
    step: 'mrp-create-draft-po',
    ok:
      mrpPo.status === 'DRAFT' &&
      mrpPo.warehouseId === warehouse.id &&
      Array.isArray(mrpPo.lines) &&
      mrpPo.lines.some(
        (line) => line.itemId === leafRaw.id && Number(line.quantity) === mrpDraftQty,
      ) &&
      Array.isArray(mrpPoResult.skippedMakePartItemIds) &&
      mrpPoResult.skippedMakePartItemIds.length === 0,
    number: mrpPo?.number,
    status: mrpPo?.status,
    warehouseId: mrpPo?.warehouseId,
  });

  const mrpAfterDraft = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpLeafAfterDraft = (mrpAfterDraft.lines ?? []).find((line) => line.itemId === leafRaw.id);
  results.push({
    step: 'mrp-net-counts-draft-po-supply',
    ok:
      Number(mrpLeafAfterDraft?.openPurchaseQuantity) >= mrpDraftQty &&
      Number(mrpLeafAfterDraft?.netQuantity) ===
        Math.max(
          0,
          Number(mrpLeafAfterDraft?.grossQuantity ?? 0) -
            Number(mrpLeafAfterDraft?.availableQuantity ?? 0) -
            Number(mrpLeafAfterDraft?.openPurchaseQuantity ?? 0),
        ) &&
      Number(mrpLeafAfterDraft?.netQuantity) < Number(mrpLeaf?.netQuantity ?? 7),
    openPurchaseQuantity: mrpLeafAfterDraft?.openPurchaseQuantity,
    netQuantity: mrpLeafAfterDraft?.netQuantity,
  });

  await req(`/purchase-orders/${mrpPo.id}/cancel`, { method: 'POST', token });

  // LEAF MRP level-nets intermediate stock before cascading leaves:
  // FG×2 → sub gross 4; stock 1 sub → explode 3 → leaf gross 9 (was 12).
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: subAsm.id,
      warehouseId: warehouse.id,
      quantity: 1,
      reason: 'smoke MRP intermediate level-net stock',
    },
  });
  const mrpLevelNet = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpLevelNetLeaf = (mrpLevelNet.lines ?? []).find((line) => line.itemId === leafRaw.id);
  const mrpLevelNetSub = (mrpLevelNet.lines ?? []).find((line) => line.itemId === subAsm.id);
  results.push({
    step: 'mrp-leaf-level-nets-intermediate-stock',
    ok: Number(mrpLevelNetLeaf?.grossQuantity) === 9 && mrpLevelNetSub === undefined,
    grossQuantity: mrpLevelNetLeaf?.grossQuantity,
    subInLines: Boolean(mrpLevelNetSub),
  });

  const stopAtMakeBom = await req(`/boms/${multiBom.id}`, {
    method: 'PUT',
    token,
    body: { explosionMode: 'STOP_AT_MAKE' },
  });
  results.push({
    step: 'bom-explosion-mode-stop-at-make',
    ok: stopAtMakeBom.explosionMode === 'STOP_AT_MAKE',
    explosionMode: stopAtMakeBom?.explosionMode,
  });

  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: leafRaw.id,
      warehouseId: warehouse.id,
      quantity: 12,
      reason: 'smoke STOP_AT_MAKE child WO leaf stock',
    },
  });

  const childWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: subBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 4,
      notes: 'smoke child subassembly',
    },
  });
  const childLeafLine = (childWo.lines ?? []).find((line) => line.componentItemId === leafRaw.id);
  results.push({
    step: 'stop-at-make-child-wo-lines',
    ok:
      childWo.status === 'DRAFT' &&
      (childWo.lines?.length ?? 0) === 1 &&
      Number(childLeafLine?.requiredQuantity) === 12,
    requiredQuantity: childLeafLine?.requiredQuantity,
  });

  await submitAndApproveWorkOrder(token, childWo.id);
  await req(`/work-orders/${childWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: childLeafLine.id, quantity: 12 }],
    },
  });
  const childCompleted = await req(`/work-orders/${childWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 4 },
  });
  const subStockAfterChild = await req(
    `/stock-levels?itemId=${encodeURIComponent(subAsm.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const subOnHand = sumStockQty(subStockAfterChild, subAsm.id, warehouse.id);
  results.push({
    step: 'stop-at-make-child-wo-complete-stock',
    ok:
      childCompleted.status === 'COMPLETED' &&
      Number(childCompleted.completedQuantity) === 4 &&
      subOnHand === 5,
    status: childCompleted?.status,
    subOnHand,
  });

  const parentWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      notes: 'smoke parent STOP_AT_MAKE',
    },
  });
  const parentSubLine = (parentWo.lines ?? []).find((line) => line.componentItemId === subAsm.id);
  results.push({
    step: 'stop-at-make-parent-wo-stops-on-sub',
    ok:
      parentWo.status === 'DRAFT' &&
      (parentWo.lines?.length ?? 0) === 1 &&
      parentSubLine?.componentItemId === subAsm.id &&
      Number(parentSubLine?.requiredQuantity) === 4 &&
      !(parentWo.lines ?? []).some((line) => line.componentItemId === leafRaw.id),
    lines: parentWo.lines?.length,
    requiredQuantity: parentSubLine?.requiredQuantity,
  });

  await submitAndApproveWorkOrder(token, parentWo.id);
  await req(`/work-orders/${parentWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: parentSubLine.id, quantity: 4 }],
    },
  });
  const parentCompleted = await req(`/work-orders/${parentWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const subStockAfterParent = await req(
    `/stock-levels?itemId=${encodeURIComponent(subAsm.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const subOnHandAfterParent = sumStockQty(subStockAfterParent, subAsm.id, warehouse.id);
  const fgStockAfterParent = await req(
    `/stock-levels?itemId=${encodeURIComponent(multiFg.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const fgOnHand = sumStockQty(fgStockAfterParent, multiFg.id, warehouse.id);
  results.push({
    step: 'stop-at-make-parent-wo-issue-complete',
    ok:
      parentCompleted.status === 'COMPLETED' &&
      Number(parentCompleted.completedQuantity) === 2 &&
      subOnHandAfterParent === 1 &&
      fgOnHand === 2,
    status: parentCompleted?.status,
    subOnHandAfterParent,
    fgOnHand,
  });

  const mrpStopPreview = await req('/mrp/net-requirements', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      quantity: 2,
      warehouseId: warehouse.id,
    },
  });
  const mrpSub = (mrpStopPreview.lines ?? []).find((line) => line.itemId === subAsm.id);
  results.push({
    step: 'mrp-stop-at-make-nets-subassembly',
    ok:
      (mrpStopPreview.lines?.length ?? 0) === 1 &&
      Number(mrpSub?.grossQuantity) === 4 &&
      Number(mrpSub?.availableQuantity) === 1 &&
      Number(mrpSub?.netQuantity) === 3 &&
      !(mrpStopPreview.lines ?? []).some((line) => line.itemId === leafRaw.id),
    grossQuantity: mrpSub?.grossQuantity,
    netQuantity: mrpSub?.netQuantity,
  });

  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: leafRaw.id,
      warehouseId: warehouse.id,
      quantity: 10,
      reason: 'smoke demand-mrp WO leaf stock',
    },
  });
  const demandWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: subBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      notes: 'smoke demand-mrp open WO',
    },
  });
  const demandWoLeaf = (demandWo.lines ?? []).find((line) => line.componentItemId === leafRaw.id);
  await submitAndApproveWorkOrder(token, demandWo.id);
  await req(`/work-orders/${demandWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: demandWoLeaf.id, quantity: 2 }],
    },
  });
  const demandWoPreview = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: false,
    },
  });
  const demandWoLeafLine = (demandWoPreview.lines ?? []).find((line) => line.itemId === leafRaw.id);
  results.push({
    step: 'mrp-demand-open-wo-remaining',
    ok:
      // Earlier manufacturing scenarios intentionally leave other open WOs.
      demandWoPreview.workOrderCount >= 1 &&
      Number(demandWoLeafLine?.grossQuantity) === 4 &&
      demandWoLeafLine?.hasActiveBom === false &&
      Number(demandWoLeafLine?.netQuantity) ===
        Math.max(
          0,
          4 -
            Number(demandWoLeafLine?.availableQuantity ?? 0) -
            Number(demandWoLeafLine?.openPurchaseQuantity ?? 0),
        ),
    grossQuantity: demandWoLeafLine?.grossQuantity,
    netQuantity: demandWoLeafLine?.netQuantity,
    availableQuantity: demandWoLeafLine?.availableQuantity,
  });

  const demandDraftPoResult = await req('/mrp/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [
        {
          itemId: leafRaw.id,
          quantity: Number(demandWoLeafLine?.netQuantity ?? 1) || 1,
          unitPrice: 1,
        },
      ],
    },
  });
  const demandDraftPo = demandDraftPoResult.purchaseOrder ?? demandDraftPoResult;
  const demandAfterDraft = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: false,
    },
  });
  const demandAfterDraftLeaf = (demandAfterDraft.lines ?? []).find(
    (line) => line.itemId === leafRaw.id,
  );
  results.push({
    step: 'mrp-demand-draft-po-ignored-in-open',
    ok:
      demandDraftPo.status === 'DRAFT' &&
      Number(demandAfterDraftLeaf?.grossQuantity) === Number(demandWoLeafLine?.grossQuantity) &&
      Number(demandAfterDraftLeaf?.netQuantity) === Number(demandWoLeafLine?.netQuantity),
    beforeNet: demandWoLeafLine?.netQuantity,
    afterNet: demandAfterDraftLeaf?.netQuantity,
  });
  await req(`/purchase-orders/${demandDraftPo.id}/cancel`, {
    method: 'POST',
    token,
  });

  const demandSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: multiFg.id, quantity: 1, unitPrice: 10 }],
    },
  });
  await submitAndApproveSalesOrder(token, demandSo.id, warehouse.id);
  const demandSoPreview = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: false,
      includeSalesOrders: true,
    },
  });
  const demandSoSub = (demandSoPreview.lines ?? []).find((line) => line.itemId === subAsm.id);
  results.push({
    step: 'mrp-demand-open-so-stop-at-make',
    ok:
      Number(demandSoPreview.salesOrderCount) >= 1 &&
      Number(demandSoSub?.grossQuantity) === 2 &&
      demandSoSub?.hasActiveBom === true &&
      Number(demandSoSub?.netQuantity) ===
        Math.max(
          0,
          2 -
            Number(demandSoSub?.availableQuantity ?? 0) -
            Number(demandSoSub?.openPurchaseQuantity ?? 0) -
            Number(demandSoSub?.openWorkOrderQuantity ?? 0),
        ) &&
      !(demandSoPreview.lines ?? []).some((line) => line.itemId === leafRaw.id),
    salesOrderCount: demandSoPreview.salesOrderCount,
    grossQuantity: demandSoSub?.grossQuantity,
    hasActiveBom: demandSoSub?.hasActiveBom,
  });

  const mrpDraftQuantity =
    Number(demandSoSub?.netQuantity ?? 0) > 0 ? Number(demandSoSub?.netQuantity) : 2;
  const mrpWoResult = await req('/mrp/work-orders', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          itemId: subAsm.id,
          quantity: mrpDraftQuantity,
        },
      ],
    },
  });
  const mrpDraftWos = mrpWoResult.workOrders ?? [];
  const mrpDraftWo = mrpDraftWos[0];
  results.push({
    step: 'mrp-create-draft-wo-make-part',
    ok:
      Array.isArray(mrpDraftWos) &&
      mrpDraftWos.length === 1 &&
      mrpDraftWo?.status === 'DRAFT' &&
      mrpDraftWo?.itemId === subAsm.id &&
      mrpDraftWo?.warehouseId === warehouse.id &&
      Number(mrpDraftWo?.plannedQuantity) === mrpDraftQuantity &&
      Array.isArray(mrpWoResult.skippedBuyPartItemIds) &&
      mrpWoResult.skippedBuyPartItemIds.length === 0,
    number: mrpDraftWo?.number,
    status: mrpDraftWo?.status,
    plannedQuantity: mrpDraftWo?.plannedQuantity,
  });

  const demandAfterMrpWo = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: false,
      includeSalesOrders: true,
    },
  });
  const demandAfterMrpWoSub = (demandAfterMrpWo.lines ?? []).find(
    (line) => line.itemId === subAsm.id,
  );
  results.push({
    step: 'mrp-draft-wo-covers-make-supply',
    ok:
      !demandAfterMrpWoSub ||
      Number(demandAfterMrpWoSub?.grossQuantity ?? 0) < 1e-9 ||
      Number(demandAfterMrpWoSub?.netQuantity ?? 0) < 1e-9,
    grossQuantity: demandAfterMrpWoSub?.grossQuantity,
    netQuantity: demandAfterMrpWoSub?.netQuantity,
  });

  if (mrpDraftWo?.id) {
    await req(`/work-orders/${mrpDraftWo.id}`, { method: 'DELETE', token });
  }

  const firmDemandSo = await req(`/sales-orders/${demandSo.id}`, { token });
  const pegSoLine = firmDemandSo.lines?.[0];
  const pegWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      salesOrderId: demandSo.id,
      salesOrderLineId: pegSoLine?.id,
      notes: 'smoke pegged wo',
    },
  });
  results.push({
    step: 'work-order-peg-so-line',
    ok:
      Boolean(pegWo?.id) &&
      pegWo.salesOrderId === demandSo.id &&
      pegWo.salesOrderLineId === pegSoLine?.id &&
      pegWo.status === 'DRAFT',
    salesOrderId: pegWo?.salesOrderId,
    salesOrderLineId: pegWo?.salesOrderLineId,
  });
  await submitAndApproveWorkOrder(token, pegWo.id);
  const pegCovered = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: true,
    },
  });
  const pegCoveredSub = (pegCovered.lines ?? []).find((line) => line.itemId === subAsm.id);
  results.push({
    step: 'mrp-demand-pegged-wo-covers-so',
    ok: Number(pegCoveredSub?.grossQuantity) === 2 && Number(demandSoSub?.grossQuantity) === 2,
    pegBothGross: pegCoveredSub?.grossQuantity,
    soOnlyGross: demandSoSub?.grossQuantity,
  });
  let pegOverBlocked = false;
  try {
    await req('/work-orders', {
      method: 'POST',
      token,
      body: {
        bomId: multiBom.id,
        warehouseId: warehouse.id,
        plannedQuantity: 1,
        salesOrderId: demandSo.id,
        salesOrderLineId: pegSoLine?.id,
        notes: 'smoke peg over capacity',
      },
    });
  } catch (error) {
    pegOverBlocked = error.status === 400;
  }
  results.push({
    step: 'work-order-peg-capacity-blocked',
    ok: pegOverBlocked,
  });
  await req(`/work-orders/${pegWo.id}/cancel`, { method: 'POST', token });

  const coverWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: multiBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke demand-mrp SO/WO cover',
    },
  });
  await submitAndApproveWorkOrder(token, coverWo.id);
  const demandBothCovered = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: true,
    },
  });
  const coveredSub = (demandBothCovered.lines ?? []).find((line) => line.itemId === subAsm.id);
  const coverWoOnly = await req('/mrp/demand-net-requirements', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      includeWorkOrders: true,
      includeSalesOrders: false,
    },
  });
  const coverWoOnlySub = (coverWoOnly.lines ?? []).find((line) => line.itemId === subAsm.id);
  results.push({
    step: 'mrp-demand-so-wo-fg-cover-no-double-count',
    ok:
      Number(coverWoOnlySub?.grossQuantity) === 2 &&
      Number(coveredSub?.grossQuantity) === 2 &&
      Number(demandSoSub?.grossQuantity) === 2,
    coverWoOnlyGross: coverWoOnlySub?.grossQuantity,
    bothGross: coveredSub?.grossQuantity,
    soOnlyGross: demandSoSub?.grossQuantity,
  });
  await req(`/work-orders/${coverWo.id}/cancel`, { method: 'POST', token });

  let makePartPoBlocked = false;
  try {
    await req('/mrp/purchase-orders', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        warehouseId: warehouse.id,
        lines: [{ itemId: subAsm.id, quantity: 2, unitPrice: 1 }],
      },
    });
  } catch (error) {
    makePartPoBlocked = error.status === 400;
  }
  results.push({
    step: 'mrp-demand-skip-make-part-po',
    ok: makePartPoBlocked,
  });

  await req(`/sales-orders/${demandSo.id}/cancel`, { method: 'POST', token });
  await req(`/work-orders/${demandWo.id}/cancel`, { method: 'POST', token }).catch(() => null);
  // Issued WO cannot cancel; complete remaining coverage then leave COMPLETED.
  const demandWoOpen = await req(`/work-orders/${demandWo.id}`, { token });
  if (demandWoOpen.status === 'IN_PROGRESS' || demandWoOpen.status === 'RELEASED') {
    const remLine = (demandWoOpen.lines ?? []).find((line) => line.componentItemId === leafRaw.id);
    const rem = Number(remLine?.requiredQuantity ?? 0) - Number(remLine?.issuedQuantity ?? 0);
    if (rem > 1e-9) {
      await req(`/work-orders/${demandWo.id}/issue`, {
        method: 'POST',
        token,
        body: {
          lines: [{ workOrderLineId: remLine.id, quantity: rem }],
        },
      });
    }
    const remComplete =
      Number(demandWoOpen.plannedQuantity) - Number(demandWoOpen.completedQuantity);
    if (remComplete > 1e-9) {
      await req(`/work-orders/${demandWo.id}/complete`, {
        method: 'POST',
        token,
        body: { quantity: remComplete },
      });
    }
  }

  // --- Subcontract (委外) lite: issue → WIP → receive FG + fee → linked PO ---
  const scStamp = `${stamp}-sc`;
  const scFg = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `FG-SC-${scStamp}`,
      name: 'Smoke Subcontract FG',
      unit: 'pcs',
    },
  });
  const scCmp = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `CMP-SC-${scStamp}`,
      name: 'Smoke Subcontract Component',
      unit: 'pcs',
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: scCmp.id,
      warehouseId: warehouse.id,
      quantity: 20,
      reason: 'smoke subcontract component stock',
    },
  });
  const scPricePoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: scCmp.id, quantity: 1, unitPrice: 3 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, scPricePoDraft.id);
  const scBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-SC-${scStamp}`,
      name: 'Smoke Subcontract BOM',
      itemId: scFg.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: scCmp.id, quantity: 2 }],
    },
  });
  const scOrder = await req('/subcontract-orders', {
    method: 'POST',
    token,
    body: {
      bomId: scBom.id,
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      plannedQuantity: 4,
      processingUnitPrice: 5,
      notes: 'smoke subcontract',
    },
  });
  results.push({
    step: 'create-subcontract-order',
    ok:
      scOrder.status === 'DRAFT' &&
      scOrder.itemId === scFg.id &&
      Number(scOrder.plannedQuantity) === 4 &&
      Number(scOrder.processingUnitPrice) === 5 &&
      Number(scOrder.lines?.[0]?.requiredQuantity) === 8 &&
      Number(scOrder.lines?.[0]?.issuedQuantity) === 0,
    id: scOrder?.id,
    status: scOrder?.status,
    requiredQuantity: scOrder?.lines?.[0]?.requiredQuantity,
  });

  const scReleased = await submitAndApproveSubcontractOrder(token, scOrder.id);
  results.push({
    step: 'release-subcontract-order',
    ok:
      scReleased.status === 'RELEASED' &&
      Boolean(scReleased.purchaseOrderId) &&
      scReleased.purchaseOrderId.length > 10,
    status: scReleased?.status,
    purchaseOrderId: scReleased?.purchaseOrderId,
  });

  const scLinkedPo = await req(`/purchase-orders/${scReleased.purchaseOrderId}`, { token });
  results.push({
    step: 'subcontract-linked-po',
    ok:
      scLinkedPo.status === 'DRAFT' &&
      scLinkedPo.subcontractOrderId === scOrder.id &&
      Number(scLinkedPo.lines?.[0]?.quantity) === 4 &&
      Number(scLinkedPo.lines?.[0]?.unitPrice) === 5 &&
      Number(scLinkedPo.lines?.[0]?.receivedQuantity) === 0,
    status: scLinkedPo?.status,
    subcontractOrderId: scLinkedPo?.subcontractOrderId,
  });

  const scLevelsBefore = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const scCmpBefore = sumStockQty(scLevelsBefore, scCmp.id, warehouse.id);
  const scFgBefore = sumStockQty(scLevelsBefore, scFg.id, warehouse.id);

  const scIssued = await req(`/subcontract-orders/${scOrder.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          subcontractOrderLineId: scOrder.lines[0].id,
          quantity: 8,
        },
      ],
    },
  });
  const expectedScIssueWip = 24; // 8 × 3
  results.push({
    step: 'issue-subcontract-order',
    ok:
      scIssued.status === 'IN_PROGRESS' &&
      Number(scIssued.lines?.[0]?.issuedQuantity) === 8 &&
      Math.abs(Number(scIssued.wipAmount) - expectedScIssueWip) < 0.0001,
    status: scIssued?.status,
    issuedQuantity: scIssued?.lines?.[0]?.issuedQuantity,
    wipAmount: scIssued?.wipAmount,
  });

  const scAccounts = await req('/gl/accounts?pageSize=100', { token });
  const scWipAccount = (Array.isArray(scAccounts) ? scAccounts : []).find(
    (row) => row.code === '1403',
  );
  const scExpenseAccount = (Array.isArray(scAccounts) ? scAccounts : []).find(
    (row) => row.code === '6401',
  );
  const scFgAccount = (Array.isArray(scAccounts) ? scAccounts : []).find(
    (row) => row.code === '1405',
  );
  const scIssueSourceId = `${scOrder.id}#1`;
  const scIssueJournals = await reqPaged(
    `/gl/journals?sourceType=subcontract_issue&sourceId=${encodeURIComponent(scIssueSourceId)}`,
    { token },
  );
  const scIssueJournal = scIssueJournals.items.find(
    (row) => row.sourceType === 'subcontract_issue' && row.sourceId === scIssueSourceId,
  );
  results.push({
    step: 'gl-journal-after-subcontract-issue',
    ok:
      Boolean(scIssueJournal) &&
      (scIssueJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scWipAccount?.id &&
          Math.abs(Number(line.debit) - expectedScIssueWip) < 0.0001,
      ) &&
      (scIssueJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scExpenseAccount?.id &&
          Math.abs(Number(line.credit) - expectedScIssueWip) < 0.0001,
      ),
    journalId: scIssueJournal?.id,
  });

  // Dedicated cancel-after-issue SCO (main scOrder continues to receive).
  const scCancelOrder = await req('/subcontract-orders', {
    method: 'POST',
    token,
    body: {
      bomId: scBom.id,
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      processingUnitPrice: 5,
      notes: 'smoke sco cancel after issue',
    },
  });
  const scCancelReleased = await submitAndApproveSubcontractOrder(token, scCancelOrder.id);
  const scCancelIssued = await req(`/subcontract-orders/${scCancelOrder.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          subcontractOrderLineId: scCancelReleased.lines[0].id,
          quantity: 2,
        },
      ],
    },
  });
  const scCancelLinkedPoId = scCancelReleased.purchaseOrderId;
  const scCancelled = await req(`/subcontract-orders/${scCancelOrder.id}/cancel`, {
    method: 'POST',
    token,
  });
  const scCancelLinkedPo = scCancelLinkedPoId
    ? await req(`/purchase-orders/${scCancelLinkedPoId}`, { token })
    : null;
  const scCancelJournals = await reqPaged(
    '/gl/journals?sourceType=subcontract_cancel&pageSize=50',
    { token },
  );
  const scCancelJournal = (scCancelJournals.items ?? []).find(
    (row) =>
      row.sourceType === 'subcontract_cancel' &&
      String(row.sourceId ?? '').startsWith(`${scCancelOrder.id}#`),
  );
  results.push({
    step: 'cancel-issued-subcontract-reverses-wip',
    ok:
      scCancelIssued.status === 'IN_PROGRESS' &&
      scCancelled.status === 'CANCELLED' &&
      Math.abs(Number(scCancelled.wipAmount)) < 0.0001 &&
      (scCancelled.lines ?? []).every((line) => Number(line.issuedQuantity) === 0) &&
      Boolean(scCancelJournal) &&
      scCancelJournal.status === 'POSTED' &&
      (!scCancelLinkedPoId || scCancelLinkedPo?.status === 'CANCELLED'),
    status: scCancelled?.status,
    wipAmount: scCancelled?.wipAmount,
    linkedPoStatus: scCancelLinkedPo?.status,
  });

  const scReceived = await req(`/subcontract-orders/${scOrder.id}/receive`, {
    method: 'POST',
    token,
    body: { quantity: 4 },
  });
  const expectedScFee = 20; // 4 × 5
  const expectedScComplete = expectedScIssueWip + expectedScFee; // 44
  const expectedScUnitCost = expectedScComplete / 4; // 11
  results.push({
    step: 'receive-subcontract-order',
    ok:
      scReceived.status === 'COMPLETED' &&
      Number(scReceived.completedQuantity) === 4 &&
      Math.abs(Number(scReceived.wipAmount)) < 0.0001,
    status: scReceived?.status,
    completedQuantity: scReceived?.completedQuantity,
    wipAmount: scReceived?.wipAmount,
  });

  const scFeeSourceId = `${scOrder.id}#2`;
  const scCompleteSourceId = `${scOrder.id}#3`;
  const scFeeJournals = await reqPaged(
    `/gl/journals?sourceType=subcontract_fee&sourceId=${encodeURIComponent(scFeeSourceId)}`,
    { token },
  );
  const scFeeJournal = scFeeJournals.items.find(
    (row) => row.sourceType === 'subcontract_fee' && row.sourceId === scFeeSourceId,
  );
  const scCompleteJournals = await reqPaged(
    `/gl/journals?sourceType=subcontract_complete&sourceId=${encodeURIComponent(scCompleteSourceId)}`,
    { token },
  );
  const scCompleteJournal = scCompleteJournals.items.find(
    (row) => row.sourceType === 'subcontract_complete' && row.sourceId === scCompleteSourceId,
  );
  results.push({
    step: 'gl-journal-after-subcontract-receive',
    ok:
      Boolean(scFeeJournal) &&
      (scFeeJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scWipAccount?.id &&
          Math.abs(Number(line.debit) - expectedScFee) < 0.0001,
      ) &&
      Boolean(scCompleteJournal) &&
      (scCompleteJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scFgAccount?.id &&
          Math.abs(Number(line.debit) - expectedScComplete) < 0.0001,
      ),
    feeJournalId: scFeeJournal?.id,
    completeJournalId: scCompleteJournal?.id,
  });

  const scLevelsAfter = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    {
      token,
    },
  );
  const scCmpAfter = sumStockQty(scLevelsAfter, scCmp.id, warehouse.id);
  const scFgAfter = sumStockQty(scLevelsAfter, scFg.id, warehouse.id);
  const scFgItem = await req(`/items/${scFg.id}`, { token });
  results.push({
    step: 'subcontract-stock-and-unit-cost',
    ok:
      Math.abs(scCmpAfter - (scCmpBefore - 8)) < 0.0001 &&
      Math.abs(scFgAfter - (scFgBefore + 4)) < 0.0001 &&
      Math.abs(Number(scFgItem.unitCost) - expectedScUnitCost) < 0.0001,
    cmpDelta: scCmpAfter - scCmpBefore,
    fgDelta: scFgAfter - scFgBefore,
    unitCost: scFgItem?.unitCost,
  });

  const scPoAfterReceive = await req(`/purchase-orders/${scReleased.purchaseOrderId}`, { token });
  results.push({
    step: 'subcontract-po-received-qty',
    ok:
      scPoAfterReceive.status === 'DRAFT' &&
      Number(scPoAfterReceive.lines?.[0]?.receivedQuantity) === 4,
    status: scPoAfterReceive?.status,
    receivedQuantity: scPoAfterReceive?.lines?.[0]?.receivedQuantity,
  });

  // Normal stock receive on linked PO stays blocked after it is firm.
  const scPoFirm = await submitAndApprovePurchaseOrder(token, scPoAfterReceive.id);
  results.push({
    step: 'subcontract-po-approve-after-receive',
    ok: scPoFirm.status === 'RECEIVED',
    status: scPoFirm?.status,
  });
  let scPoReceiveBlocked = false;
  try {
    await req(`/purchase-orders/${scPoFirm.id}/receive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    scPoReceiveBlocked = error.status === 400;
  }
  results.push({
    step: 'subcontract-po-receive-blocked',
    ok: scPoReceiveBlocked,
  });

  // Linked PO can be invoiced for processing fee AP after receive + approve.
  let scInvoiceOk = false;
  let scInvoiceTotal = null;
  try {
    const scInvoice = await req('/purchase-invoices', {
      method: 'POST',
      token,
      body: { purchaseOrderId: scPoFirm.id, notes: 'smoke subcontract AP' },
    });
    const issuedScInvoice = await submitAndApprovePurchaseInvoice(token, scInvoice.id);
    scInvoiceTotal = issuedScInvoice.totalAmount;
    scInvoiceOk =
      issuedScInvoice.status === 'ISSUED' &&
      Math.abs(Number(issuedScInvoice.totalAmount) - expectedScFee) < 0.0001;
  } catch {
    scInvoiceOk = false;
  }
  results.push({
    step: 'subcontract-linked-po-invoice',
    ok: scInvoiceOk,
    totalAmount: scInvoiceTotal,
  });

  let scUnreceiveWithPiBlocked = false;
  try {
    await req(`/subcontract-orders/${scOrder.id}/unreceive`, {
      method: 'POST',
      token,
      body: { quantity: 1 },
    });
  } catch (error) {
    scUnreceiveWithPiBlocked = error.status === 400;
  }
  results.push({
    step: 'subcontract-unreceive-with-pi-blocked',
    ok: scUnreceiveWithPiBlocked,
  });

  // --- SCO FG unreceive (no PI) ---
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: scCmp.id,
      warehouseId: warehouse.id,
      quantity: 4,
      reason: 'smoke sco unreceive component',
    },
  });
  const scUrOrder = await req('/subcontract-orders', {
    method: 'POST',
    token,
    body: {
      bomId: scBom.id,
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      processingUnitPrice: 5,
      notes: 'smoke sco unreceive',
    },
  });
  const scUrReleased = await submitAndApproveSubcontractOrder(token, scUrOrder.id);
  await req(`/subcontract-orders/${scUrOrder.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          subcontractOrderLineId: scUrReleased.lines[0].id,
          quantity: 4,
        },
      ],
    },
  });
  const scUrReceived = await req(`/subcontract-orders/${scUrOrder.id}/receive`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const scUrPoBefore = await req(`/purchase-orders/${scUrReleased.purchaseOrderId}`, { token });
  const scUrLevelsBefore = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const scUrFgBefore = sumStockQty(scUrLevelsBefore, scFg.id, warehouse.id);
  const scUrUnreceived = await req(`/subcontract-orders/${scUrOrder.id}/unreceive`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const scUrPoAfter = await req(`/purchase-orders/${scUrReleased.purchaseOrderId}`, { token });
  const scUrLevelsAfter = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const scUrFgAfter = sumStockQty(scUrLevelsAfter, scFg.id, warehouse.id);
  const scUrUnreceiveJournals = await reqPaged(
    '/gl/journals?sourceType=subcontract_unreceive&pageSize=100',
    { token },
  );
  const scUrUnreceiveJournal = scUrUnreceiveJournals.items.find(
    (row) =>
      row.sourceType === 'subcontract_unreceive' &&
      String(row.sourceId ?? '').startsWith(`${scUrOrder.id}#`),
  );
  const scUrFeeReverseJournals = await reqPaged(
    '/gl/journals?sourceType=subcontract_fee_reverse&pageSize=100',
    { token },
  );
  const scUrFeeReverseJournal = scUrFeeReverseJournals.items.find(
    (row) =>
      row.sourceType === 'subcontract_fee_reverse' &&
      String(row.sourceId ?? '').startsWith(`${scUrOrder.id}#`),
  );
  const expectedScUrCost = Number(scUrReceived.completedCostAmount);
  const expectedScUrFee = 2 * Number(scUrOrder.processingUnitPrice);
  results.push({
    step: 'subcontract-unreceive',
    ok:
      Number(scUrReceived.completedQuantity) === 2 &&
      Number(scUrReceived.completedCostAmount) > 0 &&
      Number(scUrReceived.completedCostQuantity) === 2 &&
      Number(scUrUnreceived.completedQuantity) === 0 &&
      Math.abs(Number(scUrUnreceived.completedCostAmount)) < 0.0001 &&
      Number(scUrUnreceived.completedCostQuantity) === 0 &&
      scUrUnreceived.status === 'IN_PROGRESS' &&
      Number(scUrPoBefore.lines?.[0]?.receivedQuantity) === 2 &&
      Number(scUrPoAfter.lines?.[0]?.receivedQuantity) === 0 &&
      Math.abs(scUrFgAfter - (scUrFgBefore - 2)) < 0.0001 &&
      Boolean(scUrUnreceiveJournal) &&
      (scUrUnreceiveJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scWipAccount?.id &&
          Math.abs(Number(line.debit) - expectedScUrCost) < 0.0001,
      ) &&
      (scUrUnreceiveJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scFgAccount?.id &&
          Math.abs(Number(line.credit) - expectedScUrCost) < 0.0001,
      ) &&
      Boolean(scUrFeeReverseJournal) &&
      (scUrFeeReverseJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scExpenseAccount?.id &&
          Math.abs(Number(line.debit) - expectedScUrFee) < 0.0001,
      ) &&
      (scUrFeeReverseJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scWipAccount?.id &&
          Math.abs(Number(line.credit) - expectedScUrFee) < 0.0001,
      ),
    status: scUrUnreceived?.status,
    completedQuantity: scUrUnreceived?.completedQuantity,
    completedCostQuantity: scUrUnreceived?.completedCostQuantity,
    poReceivedBefore: scUrPoBefore?.lines?.[0]?.receivedQuantity,
    poReceivedAfter: scUrPoAfter?.lines?.[0]?.receivedQuantity,
    fgDelta: scUrFgAfter - scUrFgBefore,
    unreceiveJournalId: scUrUnreceiveJournal?.id,
    feeReverseJournalId: scUrFeeReverseJournal?.id,
  });

  // --- Subcontract backflush: receive without prior issue auto-issues shortfall ---
  const scBfOrder = await req('/subcontract-orders', {
    method: 'POST',
    token,
    body: {
      bomId: scBom.id,
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      plannedQuantity: 2,
      processingUnitPrice: 5,
      notes: 'smoke subcontract backflush',
    },
  });
  const scBfReleased = await submitAndApproveSubcontractOrder(token, scBfOrder.id);
  const scBfLevelsBefore = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const scBfCmpBefore = sumStockQty(scBfLevelsBefore, scCmp.id, warehouse.id);
  const scBfFgBefore = sumStockQty(scBfLevelsBefore, scFg.id, warehouse.id);
  const scBfReceived = await req(`/subcontract-orders/${scBfOrder.id}/receive`, {
    method: 'POST',
    token,
    body: { quantity: 2, backflush: true },
  });
  const expectedScBfIssueWip = 12; // 4 × 3
  const expectedScBfFee = 10; // 2 × 5
  const expectedScBfComplete = expectedScBfIssueWip + expectedScBfFee; // 22
  results.push({
    step: 'receive-subcontract-backflush',
    ok:
      scBfReleased.status === 'RELEASED' &&
      scBfReceived.status === 'COMPLETED' &&
      Number(scBfReceived.completedQuantity) === 2 &&
      Number(scBfReceived.lines?.[0]?.issuedQuantity) === 4 &&
      Math.abs(Number(scBfReceived.wipAmount)) < 0.0001,
    status: scBfReceived?.status,
    issuedQuantity: scBfReceived?.lines?.[0]?.issuedQuantity,
    wipAmount: scBfReceived?.wipAmount,
  });

  const scBfIssueSourceId = `${scBfOrder.id}#1`;
  const scBfFeeSourceId = `${scBfOrder.id}#2`;
  const scBfCompleteSourceId = `${scBfOrder.id}#3`;
  const scBfIssueJournals = await reqPaged(
    `/gl/journals?sourceType=subcontract_issue&sourceId=${encodeURIComponent(scBfIssueSourceId)}`,
    { token },
  );
  const scBfIssueJournal = scBfIssueJournals.items.find(
    (row) => row.sourceType === 'subcontract_issue' && row.sourceId === scBfIssueSourceId,
  );
  const scBfFeeJournals = await reqPaged(
    `/gl/journals?sourceType=subcontract_fee&sourceId=${encodeURIComponent(scBfFeeSourceId)}`,
    { token },
  );
  const scBfFeeJournal = scBfFeeJournals.items.find(
    (row) => row.sourceType === 'subcontract_fee' && row.sourceId === scBfFeeSourceId,
  );
  const scBfCompleteJournals = await reqPaged(
    `/gl/journals?sourceType=subcontract_complete&sourceId=${encodeURIComponent(scBfCompleteSourceId)}`,
    { token },
  );
  const scBfCompleteJournal = scBfCompleteJournals.items.find(
    (row) => row.sourceType === 'subcontract_complete' && row.sourceId === scBfCompleteSourceId,
  );
  results.push({
    step: 'gl-journal-after-subcontract-backflush',
    ok:
      Boolean(scBfIssueJournal) &&
      (scBfIssueJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scWipAccount?.id &&
          Math.abs(Number(line.debit) - expectedScBfIssueWip) < 0.0001,
      ) &&
      Boolean(scBfFeeJournal) &&
      (scBfFeeJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scWipAccount?.id &&
          Math.abs(Number(line.debit) - expectedScBfFee) < 0.0001,
      ) &&
      Boolean(scBfCompleteJournal) &&
      (scBfCompleteJournal?.lines ?? []).some(
        (line) =>
          line.accountId === scFgAccount?.id &&
          Math.abs(Number(line.debit) - expectedScBfComplete) < 0.0001,
      ),
    issueJournalId: scBfIssueJournal?.id,
    feeJournalId: scBfFeeJournal?.id,
    completeJournalId: scBfCompleteJournal?.id,
  });

  const scBfLevelsAfter = await req(
    `/stock-levels?warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=100`,
    { token },
  );
  const scBfCmpAfter = sumStockQty(scBfLevelsAfter, scCmp.id, warehouse.id);
  const scBfFgAfter = sumStockQty(scBfLevelsAfter, scFg.id, warehouse.id);
  results.push({
    step: 'subcontract-backflush-stock',
    ok:
      Math.abs(scBfCmpAfter - (scBfCmpBefore - 4)) < 0.0001 &&
      Math.abs(scBfFgAfter - (scBfFgBefore + 2)) < 0.0001,
    cmpDelta: scBfCmpAfter - scBfCmpBefore,
    fgDelta: scBfFgAfter - scBfFgBefore,
  });

  // --- Zero-cost WIP completion/scrap and subcontract receive are reversible ---
  const zeroCmp = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `ZERO-CMP-${stamp}`, name: 'Smoke Zero-cost Component', unit: 'pcs' },
  });
  const zeroFg = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `ZERO-FG-${stamp}`, name: 'Smoke Zero-cost FG', unit: 'pcs' },
  });
  const zeroScFg = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `ZERO-SCFG-${stamp}`, name: 'Smoke Zero-cost Subcontract FG', unit: 'pcs' },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: zeroCmp.id,
      warehouseId: warehouse.id,
      quantity: 2,
      reason: 'smoke zero-cost component stock',
    },
  });
  const zeroBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-ZERO-${stamp}`,
      name: 'Smoke Zero-cost BOM',
      itemId: zeroFg.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: zeroCmp.id, quantity: 1 }],
    },
  });
  const zeroScBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-ZEROSC-${stamp}`,
      name: 'Smoke Zero-cost Subcontract BOM',
      itemId: zeroScFg.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: zeroCmp.id, quantity: 1 }],
    },
  });
  const zeroWo = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: zeroBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke zero-cost WO',
    },
  });
  await submitAndApproveWorkOrder(token, zeroWo.id);
  await req(`/work-orders/${zeroWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: zeroWo.lines[0].id, quantity: 1 }],
    },
  });
  const zeroCompleted = await req(`/work-orders/${zeroWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  const zeroUncompleted = await req(`/work-orders/${zeroWo.id}/uncomplete`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  const zeroScrapped = await req(`/work-orders/${zeroWo.id}/scrap`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  const zeroUnscrapped = await req(`/work-orders/${zeroWo.id}/unscrap`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  results.push({
    step: 'work-order-zero-cost-uncomplete-unscrap',
    ok:
      zeroCompleted.status === 'COMPLETED' &&
      Number(zeroCompleted.completedCostAmount) === 0 &&
      Number(zeroCompleted.completedCostQuantity) === 1 &&
      zeroUncompleted.status === 'IN_PROGRESS' &&
      Number(zeroUncompleted.completedQuantity) === 0 &&
      Number(zeroUncompleted.completedCostQuantity) === 0 &&
      zeroScrapped.status === 'COMPLETED' &&
      Number(zeroScrapped.scrapedQuantity) === 1 &&
      Number(zeroScrapped.scrapedCostAmount) === 0 &&
      Number(zeroScrapped.scrapedCostQuantity) === 1 &&
      zeroUnscrapped.status === 'IN_PROGRESS' &&
      Number(zeroUnscrapped.scrapedQuantity) === 0 &&
      Number(zeroUnscrapped.scrapedCostQuantity) === 0,
    completedCostQuantity: zeroCompleted?.completedCostQuantity,
    scrapedCostQuantity: zeroScrapped?.scrapedCostQuantity,
    statusAfterUnscrap: zeroUnscrapped?.status,
  });

  const zeroScOrder = await req('/subcontract-orders', {
    method: 'POST',
    token,
    body: {
      bomId: zeroScBom.id,
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      processingUnitPrice: 0,
      notes: 'smoke zero-cost SCO',
    },
  });
  const zeroScReleased = await submitAndApproveSubcontractOrder(token, zeroScOrder.id);
  await req(`/subcontract-orders/${zeroScOrder.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ subcontractOrderLineId: zeroScReleased.lines[0].id, quantity: 1 }],
    },
  });
  const zeroScReceived = await req(`/subcontract-orders/${zeroScOrder.id}/receive`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  const zeroScUnreceived = await req(`/subcontract-orders/${zeroScOrder.id}/unreceive`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  results.push({
    step: 'subcontract-zero-cost-unreceive',
    ok:
      zeroScReceived.status === 'COMPLETED' &&
      Number(zeroScReceived.completedCostAmount) === 0 &&
      Number(zeroScReceived.completedCostQuantity) === 1 &&
      zeroScUnreceived.status === 'IN_PROGRESS' &&
      Number(zeroScUnreceived.completedQuantity) === 0 &&
      Number(zeroScUnreceived.completedCostQuantity) === 0,
    completedCostQuantity: zeroScReceived?.completedCostQuantity,
    statusAfterUnreceive: zeroScUnreceived?.status,
  });

  return { bom };
}
