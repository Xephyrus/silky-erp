export async function runCashFlowSuite({
  req,
  results,
  token,
  submitAndApproveGlJournal,
}) {
  const cashFlow = await req(
    '/gl/cash-flow?from=2026-01-01&to=2026-12-31',
    { token },
  );
  const operating = (cashFlow.sections ?? []).find(
    (row) => row.section === 'operating',
  );
  results.push({
    step: 'gl-cash-flow-statement',
    ok:
      cashFlow.from === '2026-01-01' &&
      cashFlow.to === '2026-12-31' &&
      (cashFlow.method === 'direct' || cashFlow.method == null) &&
      Boolean(operating) &&
      Number.isFinite(Number(cashFlow.openingCash)) &&
      Number.isFinite(Number(cashFlow.closingCash)) &&
      Math.abs(
        Number(cashFlow.netChange) -
          (cashFlow.sections ?? []).reduce(
            (sum, row) => sum + Number(row.net),
            0,
          ),
      ) < 0.0001,
    openingCash: cashFlow?.openingCash,
    closingCash: cashFlow?.closingCash,
    operatingNet: operating?.net,
    netChange: cashFlow?.netChange,
  });

  const cashFlowIndirect = await req(
    '/gl/cash-flow?from=2026-01-01&to=2026-12-31&method=indirect',
    { token },
  );
  const indirectOperating = (cashFlowIndirect.sections ?? []).find(
    (row) => row.section === 'operating',
  );
  const adjSum = (cashFlowIndirect.operatingAdjustments ?? []).reduce(
    (sum, row) => sum + Number(row.amount),
    0,
  );
  results.push({
    step: 'gl-cash-flow-indirect',
    ok:
      cashFlowIndirect.method === 'indirect' &&
      Array.isArray(cashFlowIndirect.operatingAdjustments) &&
      cashFlowIndirect.operatingAdjustments.some(
        (row) => row.key === 'netIncome',
      ) &&
      Boolean(indirectOperating) &&
      Math.abs(Number(indirectOperating.net) - adjSum) < 0.0001 &&
      Math.abs(
        Number(cashFlowIndirect.netChange) -
          (cashFlowIndirect.sections ?? []).reduce(
            (sum, row) => sum + Number(row.net),
            0,
          ),
      ) < 0.0001,
    operatingNet: indirectOperating?.net,
    adjCount: cashFlowIndirect.operatingAdjustments?.length,
    netChange: cashFlowIndirect?.netChange,
  });

  const cashFlowMappings = await req('/gl/cash-flow-mappings?pageSize=100', { token });
  const mapping1122 = (cashFlowMappings ?? []).find(
    (row) => row.accountCode === '1122',
  );
  results.push({
    step: 'gl-cash-flow-mappings-seed',
    ok:
      Array.isArray(cashFlowMappings) &&
      cashFlowMappings.length > 0 &&
      Boolean(mapping1122) &&
      mapping1122.section === 'operating' &&
      mapping1122.wcRole === 'asset' &&
      mapping1122.isSystem === true,
    count: cashFlowMappings?.length,
    mapping1122Section: mapping1122?.section,
    mapping1122WcRole: mapping1122?.wcRole,
  });

  // A transfer between two cash/bank accounts must not be classified as
  // investing and must not change total cash.
  const beforeTransfer = cashFlow;
  const accountsForCash = await req('/gl/accounts?pageSize=100', { token });
  const cash1001 = (Array.isArray(accountsForCash) ? accountsForCash : []).find(
    (row) => row.code === '1001',
  );
  const secondCash = await req('/gl/accounts', {
    method: 'POST',
    token,
    body: {
      code: `1002-BANK-${Date.now().toString(36)}`,
      name: 'Smoke Second Bank',
      type: 'ASSET',
    },
  });
  await req('/bank-accounts', {
    method: 'POST',
    token,
    body: {
      code: `BANK2-${Date.now().toString(36)}`,
      name: 'Smoke Second Bank Account',
      glAccountId: secondCash.id,
      isActive: true,
    },
  });
  const transferDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke cash transfer',
      entryDate: '2026-12-20',
      lines: [
        { accountId: secondCash.id, debit: 5 },
        { accountId: cash1001.id, credit: 5 },
      ],
    },
  });
  await submitAndApproveGlJournal(token, transferDraft.id);
  const afterTransfer = await req(
    '/gl/cash-flow?from=2026-01-01&to=2026-12-31',
    { token },
  );
  const investingBefore = (beforeTransfer.sections ?? []).find(
    (row) => row.section === 'investing',
  );
  const investingAfter = (afterTransfer.sections ?? []).find(
    (row) => row.section === 'investing',
  );
  results.push({
    step: 'cash-flow-bank-transfer-not-investing',
    ok:
      Math.abs(
        Number(afterTransfer.netChange) - Number(beforeTransfer.netChange),
      ) < 0.0001 &&
      Math.abs(
        Number(afterTransfer.closingCash) - Number(beforeTransfer.closingCash),
      ) < 0.0001 &&
      Math.abs(
        Number(investingAfter?.net ?? 0) - Number(investingBefore?.net ?? 0),
      ) < 0.0001,
    netChange: afterTransfer?.netChange,
    closingCash: afterTransfer?.closingCash,
    investingNet: investingAfter?.net,
  });

  let baseCurrencyChangeBlocked = false;
  try {
    await req('/tenants/current', {
      method: 'PUT',
      token,
      body: { baseCurrency: 'USD' },
    });
  } catch (error) {
    baseCurrencyChangeBlocked = error.status === 400;
  }
  results.push({
    step: 'tenant-base-currency-blocked-after-posted-journals',
    ok: baseCurrencyChangeBlocked,
  });

}
