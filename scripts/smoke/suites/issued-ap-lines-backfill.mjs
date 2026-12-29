/**
 * Issued-family AP historical line backfill smoke.
 * With `SILKY_SMOKE_HOOKS=1` on the API: wipe lines → GET restores them
 * (header total unchanged) and consumed qty blocks a second bill.
 * Without hooks: still asserts a freshly issued bill exposes lines.
 */
export async function runIssuedApLinesBackfillSuite({
  req,
  results,
  token,
  item,
  warehouse,
  submitAndApprovePurchaseOrder,
  submitAndApprovePurchaseInvoice,
  apiErrorMessage,
}) {
  const stamp = Date.now().toString(36);
  const vendor = await req('/vendors', {
    method: 'POST',
    token,
    body: {
      code: `V-APBF-${stamp}`,
      name: 'Issued AP lines backfill vendor',
    },
  });

  const poDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 25 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, poDraft.id);
  await req(`/purchase-orders/${poDraft.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });

  const invoiceDraft = await req('/purchase-invoices', {
    method: 'POST',
    token,
    body: { purchaseOrderId: poDraft.id },
  });
  const issued = await submitAndApprovePurchaseInvoice(token, invoiceDraft.id);
  const headerTotal = Number(issued.totalAmount);
  const lineCountBefore = Array.isArray(issued.lines) ? issued.lines.length : 0;
  const lineSumBefore = (issued.lines ?? []).reduce(
    (sum, line) => sum + Number(line.amount),
    0,
  );

  results.push({
    step: 'purchase-invoice-issued-has-lines',
    ok:
      issued.status === 'ISSUED' &&
      lineCountBefore > 0 &&
      Math.abs(lineSumBefore - headerTotal) < 1e-6,
    status: issued.status,
    lineCount: lineCountBefore,
    totalAmount: headerTotal,
  });

  let cleared = 0;
  let hooksEnabled = false;
  try {
    const wipe = await req(`/purchase-invoices/${issued.id}/smoke-clear-lines`, {
      method: 'POST',
      token,
    });
    cleared = Number(wipe?.cleared ?? 0);
    hooksEnabled = true;
  } catch (error) {
    hooksEnabled = false;
    results.push({
      step: 'purchase-invoice-issued-clear-lines',
      ok: error.status === 404,
      skipped: true,
      reason: 'SILKY_SMOKE_HOOKS not enabled on API',
      status: error.status,
      message: apiErrorMessage(error),
    });
  }

  if (hooksEnabled) {
    results.push({
      step: 'purchase-invoice-issued-clear-lines',
      ok: cleared > 0,
      cleared,
    });

    const restored = await req(`/purchase-invoices/${issued.id}`, { token });
    const restoredLines = restored.lines ?? [];
    const restoredSum = restoredLines.reduce((sum, line) => sum + Number(line.amount), 0);
    results.push({
      step: 'purchase-invoice-issued-lines-backfill',
      ok:
        restored.status === 'ISSUED' &&
        Number(restored.totalAmount) === headerTotal &&
        restoredLines.length > 0 &&
        Math.abs(restoredSum - headerTotal) < 1e-6,
      lineCount: restoredLines.length,
      totalAmount: restored.totalAmount,
      lineSum: restoredSum,
    });

    const listed = await req(
      `/purchase-invoices?purchaseOrderId=${encodeURIComponent(poDraft.id)}&pageSize=20`,
      { token },
    );
    const listedRows = Array.isArray(listed) ? listed : [];
    const listedHit = listedRows.find((row) => row.id === issued.id);
    results.push({
      step: 'purchase-invoice-issued-lines-list-backfill',
      ok:
        Boolean(listedHit) &&
        Array.isArray(listedHit.lines) &&
        listedHit.lines.length > 0 &&
        Number(listedHit.totalAmount) === headerTotal,
      lineCount: listedHit?.lines?.length,
    });

    let secondBlocked = false;
    let secondMessage = '';
    try {
      await req('/purchase-invoices', {
        method: 'POST',
        token,
        body: { purchaseOrderId: poDraft.id },
      });
    } catch (error) {
      secondBlocked = error.status === 400;
      secondMessage = apiErrorMessage(error);
    }
    results.push({
      step: 'purchase-invoice-issued-backfill-consumes-qty',
      ok: secondBlocked,
      message: secondMessage,
    });
  }
}
