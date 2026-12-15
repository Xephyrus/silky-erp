export async function runFinanceFxSuite({
  req,
  reqPaged,
  results,
  token,
  item,
  warehouse,
  submitAndApproveSalesOrder,
  submitAndApproveSalesInvoice,
  submitAndApproveGlJournal,
}) {
  // Doc FX lite: USD invoice at rate 7 → GL posts base amounts (doc×rate).
  const fxCustomer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `CUST-FX-${Date.now()}`,
      name: 'Smoke FX Invoice',
      creditLimit: 1000,
    },
  });
  const fxSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: fxCustomer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 10 }],
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      quantity: 1,
      reason: 'smoke fx invoice stock',
    },
  });
  const fxSoApproved = await submitAndApproveSalesOrder(
    token,
    fxSo.id,
    warehouse.id,
  );
  await req(`/sales-orders/${fxSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: fxSoApproved.lines[0].id, quantity: 1 }],
    },
  });
  let fxRateRequiredBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: fxSo.id, currency: 'USD' },
    });
  } catch (error) {
    fxRateRequiredBlocked = error.status === 400;
  }
  results.push({
    step: 'fx-invoice-rate-required',
    ok: fxRateRequiredBlocked,
  });
  const fxInvoice = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: {
      salesOrderId: fxSo.id,
      currency: 'USD',
      exchangeRate: 7,
    },
  });
  const fxIssued = await submitAndApproveSalesInvoice(token, fxInvoice.id);
  const fxJournals = await reqPaged(
    `/gl/journals?sourceType=sales_invoice&sourceId=${encodeURIComponent(fxInvoice.id)}`,
    { token },
  );
  const fxJournal = fxJournals.items.find(
    (row) => row.sourceType === 'sales_invoice' && row.sourceId === fxInvoice.id,
  );
  const fxJournalDebit = (fxJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  // The SO is priced in base CNY 10; a USD invoice at 7 is USD 1.4286 and the
  // posted base amount is round4(1.4286 × 7) = 10.0002.
  const fxDocTotal = Math.round((10 / 7) * 10000) / 10000;
  const fxBaseTotal = Math.round(fxDocTotal * 7 * 10000) / 10000;
  results.push({
    step: 'fx-sales-invoice-to-base-gl',
    ok:
      fxIssued.currency === 'USD' &&
      Math.abs(Number(fxIssued.exchangeRate) - 7) < 1e-8 &&
      Math.abs(Number(fxIssued.totalAmount) - fxDocTotal) < 0.0001 &&
      Boolean(fxJournal) &&
      Math.abs(fxJournalDebit - fxBaseTotal) < 0.0001,
    currency: fxIssued.currency,
    exchangeRate: fxIssued.exchangeRate,
    docTotal: fxIssued.totalAmount,
    glDebit: fxJournalDebit,
  });

  // 1B: month-end FX revaluation — open USD 1.4286 @7 → closing @8.
  const fxExposurePreview = await req(
    `/gl/fx-exposure?asOf=2026-12-31&rates=${encodeURIComponent(
      JSON.stringify([{ currency: 'USD', rate: 8 }]),
    )}`,
    { token },
  );
  const fxUsdLine = (fxExposurePreview.ar?.lines ?? []).find(
    (row) => row.currency === 'USD',
  );
  results.push({
    step: 'fx-exposure-preview',
    ok:
      fxExposurePreview.baseCurrency === 'CNY' &&
      Boolean(fxUsdLine) &&
      Math.abs(Number(fxUsdLine.openDocAmount) - fxDocTotal) < 0.0001 &&
      Math.abs(Number(fxUsdLine.atInvoiceRateBase) - fxBaseTotal) < 0.0001 &&
      Math.abs(
        Number(fxUsdLine.atClosingRateBase) - fxDocTotal * 8,
      ) < 0.0001 &&
      Math.abs(
        Number(fxExposurePreview.ar.delta) - fxDocTotal,
      ) < 0.0001,
    openDoc: fxUsdLine?.openDocAmount,
    atInvoice: fxUsdLine?.atInvoiceRateBase,
    atClosing: fxUsdLine?.atClosingRateBase,
    arDelta: fxExposurePreview.ar?.delta,
  });

  const fxAccounts = await req('/gl/accounts?pageSize=100', { token });
  const fxAcctByCode = new Map(
    (Array.isArray(fxAccounts) ? fxAccounts : fxAccounts?.items ?? []).map(
      (row) => [row.code, row.id],
    ),
  );
  const fxArAccountId = fxAcctByCode.get('1122');
  const fxPlAccountId = fxAcctByCode.get('6603');
  const fxRevalJournal = await req('/gl/fx-revaluation', {
    method: 'POST',
    token,
    body: {
      year: 2026,
      month: 12,
      rates: [{ currency: 'USD', rate: 8 }],
    },
  });
  const fxRevalDebit1122 = (fxRevalJournal.lines ?? [])
    .filter((line) => line.accountId === fxArAccountId)
    .reduce((sum, line) => sum + Number(line.debit), 0);
  const fxRevalCredit6603 = (fxRevalJournal.lines ?? [])
    .filter((line) => line.accountId === fxPlAccountId)
    .reduce((sum, line) => sum + Number(line.credit), 0);
  results.push({
    step: 'fx-revaluation-post',
    ok:
      fxRevalJournal.status === 'POSTED' &&
      fxRevalJournal.sourceType === 'fx_revaluation' &&
      fxRevalJournal.entryDate === '2026-12-31' &&
      Boolean(fxArAccountId) &&
      Boolean(fxPlAccountId) &&
      Math.abs(fxRevalDebit1122 - fxDocTotal) < 0.0001 &&
      Math.abs(fxRevalCredit6603 - fxDocTotal) < 0.0001,
    number: fxRevalJournal?.number,
    debit1122: fxRevalDebit1122,
    credit6603: fxRevalCredit6603,
  });

  // Foreign cash account: dual-currency lines + balances + FX exposure cash segment.
  const usdCashAccount = await req('/gl/accounts', {
    method: 'POST',
    token,
    body: {
      code: `1002-USD-${Date.now().toString(36)}`,
      name: 'Smoke USD Cash',
      type: 'ASSET',
      currency: 'USD',
    },
  });
  const revenueForForeignCash = (await req('/gl/accounts?pageSize=100', { token })).find(
    (row) => row.code === '6001',
  );
  const foreignCashJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      entryDate: '2026-11-15',
      memo: 'smoke foreign cash',
      lines: [
        {
          accountId: usdCashAccount.id,
          foreignDebit: 10,
          exchangeRate: 7,
        },
        {
          accountId: revenueForForeignCash.id,
          credit: 70,
        },
      ],
    },
  });
  await submitAndApproveGlJournal(token, foreignCashJournalDraft.id);
  const balancesForeignCash = await req(
    '/gl/account-balances?asOf=2026-11-15&pageSize=100',
    { token },
  );
  const usdCashBal = (Array.isArray(balancesForeignCash)
    ? balancesForeignCash
    : []
  ).find((row) => row.accountId === usdCashAccount.id);
  results.push({
    step: 'foreign-cash-line-balance',
    ok:
      usdCashAccount.currency === 'USD' &&
      Boolean(usdCashBal) &&
      usdCashBal.currency === 'USD' &&
      Math.abs(Number(usdCashBal.balance) - 70) < 0.0001 &&
      Math.abs(Number(usdCashBal.foreignBalance) - 10) < 0.0001,
    balance: usdCashBal?.balance,
    foreignBalance: usdCashBal?.foreignBalance,
  });

  const fxExposureWithCash = await req(
    '/gl/fx-exposure?asOf=2026-11-15&rates=' +
      encodeURIComponent(JSON.stringify([{ currency: 'USD', rate: 8 }])),
    { token },
  );
  const cashExposureLine = (fxExposureWithCash.cash?.lines ?? []).find(
    (row) => row.accountId === usdCashAccount.id,
  );
  results.push({
    step: 'foreign-cash-fx-exposure',
    ok:
      Boolean(cashExposureLine) &&
      Math.abs(Number(cashExposureLine.foreignBalance) - 10) < 0.0001 &&
      Math.abs(Number(cashExposureLine.baseBalance) - 70) < 0.0001 &&
      Math.abs(Number(cashExposureLine.delta) - 10) < 0.0001,
    delta: cashExposureLine?.delta,
  });

}
