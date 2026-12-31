import { createHttp, apiErrorMessage } from './smoke/lib/http.mjs';
import { findSlice, sumStockAvailable, sumStockQty, sumStockReserved } from './smoke/lib/stock.mjs';
import { createApprovalHelpers } from './smoke/lib/approval.mjs';
import { completeAllWorkOrderOperations as completeAllWorkOrderOperationsRaw } from './smoke/lib/work-order.mjs';
import { splitInclusiveTax } from './smoke/lib/tax.mjs';
import { runFinanceFxSuite } from './smoke/suites/finance-fx.mjs';
import { runCashFlowSuite } from './smoke/suites/cash-flow.mjs';
import { runHrSuite } from './smoke/suites/hr.mjs';
import { runManufacturingSuite } from './smoke/suites/manufacturing.mjs';
import { runAuthRbacSuite } from './smoke/suites/auth-rbac.mjs';
import { runBankReconSuite } from './smoke/suites/bank-recon.mjs';
import { runShiftAnomalyPayrollSuite } from './smoke/suites/shift-anomaly-payroll.mjs';
import { runNoteApplicationFxSuite } from './smoke/suites/note-application-fx.mjs';
import { runIssuedApLinesBackfillSuite } from './smoke/suites/issued-ap-lines-backfill.mjs';

const API = process.env.SILKY_API_URL ?? 'http://127.0.0.1:3333/api/v1';
const REQUEST_TIMEOUT_MS = Number(process.env.SMOKE_REQUEST_TIMEOUT_MS ?? 60_000);
const { req, reqPaged } = createHttp(API, REQUEST_TIMEOUT_MS);
const {
  findPendingApproval,
  approveDocument,
  clearPendingApprovals,
  submitAndApprovePurchaseOrder,
  submitAndApproveSalesOrder,
  submitAndApprovePurchaseReturn,
  submitAndApproveSalesReturn,
  submitAndApproveStockTransfer,
  submitAndApproveWorkOrder,
  submitAndApproveSubcontractOrder,
  submitAndApproveGlJournal,
  submitAndApproveSalesInvoice,
  submitAndApprovePurchaseInvoice,
  submitAndApproveSalesCreditNote,
  submitAndApprovePurchaseDebitNote,
} = createApprovalHelpers({ req, reqPaged });
const completeAllWorkOrderOperations = (token, workOrderId) =>
  completeAllWorkOrderOperationsRaw(req, token, workOrderId);

/** Add whole UTC calendar days to an ISO date or datetime; returns YYYY-MM-DD. */
function addUtcDays(isoDateOrDateTime, days) {
  const datePart = String(isoDateOrDateTime).slice(0, 10);
  const d = new Date(`${datePart}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Calendar date of an issued timestamp in the business timezone (Asia/Shanghai). */
function businessDatePart(isoDateTime) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: process.env.BUSINESS_TIMEZONE?.trim() || 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(isoDateTime));
  const value = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function addBusinessDays(isoDateTime, days) {
  return addUtcDays(businessDatePart(isoDateTime), days);
}

function round4(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
}

const results = [];
try {
  const { token } = await runAuthRbacSuite({
    api: API,
    timeoutMs: REQUEST_TIMEOUT_MS,
    req,
    results,
    apiErrorMessage,
  });

  const item = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SKU-${Date.now()}`,
      name: 'Smoke Yarn',
      unit: 'kg',
      category: 'yarn',
      safetyStock: 2,
      reorderPoint: 5,
    },
  });
  results.push({
    step: 'create-item',
    ok:
      Boolean(item.id) &&
      item.category === 'yarn' &&
      Number(item.safetyStock) === 2 &&
      Number(item.reorderPoint) === 5,
    id: item.id,
  });

  const updatedItem = await req(`/items/${item.id}`, {
    method: 'PUT',
    token,
    body: { name: 'Smoke Yarn Updated', category: 'fiber', reorderPoint: 8 },
  });
  const fetchedItem = await req(`/items/${item.id}`, { token });
  results.push({
    step: 'update-get-item',
    ok:
      updatedItem.name === 'Smoke Yarn Updated' &&
      fetchedItem.name === 'Smoke Yarn Updated' &&
      fetchedItem.category === 'fiber' &&
      Number(fetchedItem.safetyStock) === 2 &&
      Number(fetchedItem.reorderPoint) === 8,
    name: fetchedItem.name,
  });

  let itemReorderInvalidBlocked = false;
  try {
    await req(`/items/${item.id}`, {
      method: 'PUT',
      token,
      body: { safetyStock: 10, reorderPoint: 3 },
    });
  } catch (error) {
    itemReorderInvalidBlocked = error.status === 400;
  }
  results.push({
    step: 'update-item-reorder-lt-safety-blocked',
    ok: itemReorderInvalidBlocked,
  });

  // Soft-delete partial unique: recreate same SKU after delete; restore blocked when live.
  const softSku = `SOFT-SKU-${Date.now()}`;
  const softItem = await req('/items', {
    method: 'POST',
    token,
    body: { sku: softSku, name: 'Soft Delete SKU', unit: 'kg' },
  });
  await req(`/items/${softItem.id}`, { method: 'DELETE', token });
  const softItemRecreated = await req('/items', {
    method: 'POST',
    token,
    body: { sku: softSku, name: 'Recreated SKU', unit: 'kg' },
  });
  let softSkuDupBlocked = false;
  try {
    await req('/items', {
      method: 'POST',
      token,
      body: { sku: softSku, name: 'Dup live SKU', unit: 'kg' },
    });
  } catch (error) {
    softSkuDupBlocked = error.status === 400;
  }
  let softRestoreBlocked = false;
  try {
    await req(`/items/${softItem.id}/restore`, { method: 'POST', token });
  } catch (error) {
    softRestoreBlocked = error.status === 400;
  }
  results.push({
    step: 'item-soft-delete-recreate-sku',
    ok:
      Boolean(softItemRecreated?.id) &&
      softItemRecreated.id !== softItem.id &&
      softItemRecreated.sku === softSku &&
      softSkuDupBlocked &&
      softRestoreBlocked,
    recreatedId: softItemRecreated?.id,
    dupBlocked: softSkuDupBlocked,
    restoreBlocked: softRestoreBlocked,
  });

  const warehouses = await req('/warehouses', { token });
  const fulfillmentWarehouses = (Array.isArray(warehouses) ? warehouses : []).filter(
    (w) => !w.isTransit && w.code !== 'IN_TRANSIT',
  );
  let warehouse = fulfillmentWarehouses.find((w) => w.code === 'MAIN') ?? fulfillmentWarehouses[0];
  results.push({ step: 'warehouse', ok: Boolean(warehouse?.id), id: warehouse?.id });

  let secondary = fulfillmentWarehouses.find((w) => w.id !== warehouse.id);
  if (!secondary) {
    secondary = await req('/warehouses', {
      method: 'POST',
      token,
      body: { code: `SEC-${Date.now()}`, name: 'Smoke Secondary' },
    });
  }
  results.push({
    step: 'secondary-warehouse',
    ok: Boolean(secondary?.id) && secondary.id !== warehouse.id,
    id: secondary?.id,
  });

  const mainBins = await req(`/warehouses/${warehouse.id}/bins`, { token });
  const mainDefaultBin = Array.isArray(mainBins)
    ? mainBins.find((b) => Boolean(b.isDefault) && b.code === 'DEFAULT')
    : undefined;
  results.push({
    step: 'warehouse-default-bin',
    ok: Boolean(mainDefaultBin?.id) && Array.isArray(mainBins) && mainBins.length >= 1,
    binId: mainDefaultBin?.id,
    bins: Array.isArray(mainBins) ? mainBins.length : 0,
  });
  const softBinCode = `SOFT-BIN-${Date.now()}`;
  const softBin = await req(`/warehouses/${warehouse.id}/bins`, {
    method: 'POST',
    token,
    body: { code: softBinCode, name: 'Soft Delete Bin' },
  });
  await req(`/warehouses/${warehouse.id}/bins/${softBin.id}`, {
    method: 'DELETE',
    token,
  });
  const softBinRecreated = await req(`/warehouses/${warehouse.id}/bins`, {
    method: 'POST',
    token,
    body: { code: softBinCode, name: 'Recreated Bin' },
  });
  results.push({
    step: 'bin-soft-delete-recreate-code',
    ok:
      Boolean(softBinRecreated?.id) &&
      softBinRecreated.id !== softBin.id &&
      softBinRecreated.code === softBinCode,
    recreatedId: softBinRecreated?.id,
  });

  const extraBin = await req(`/warehouses/${warehouse.id}/bins`, {
    method: 'POST',
    token,
    body: { code: `BIN-${Date.now()}`, name: 'Smoke Bin A' },
  });
  results.push({
    step: 'warehouse-bin-create',
    ok: Boolean(extraBin?.id) && extraBin.isDefault === false,
    binId: extraBin?.id,
  });
  let deleteDefaultBinBlocked = false;
  if (mainDefaultBin?.id) {
    try {
      await req(`/warehouses/${warehouse.id}/bins/${mainDefaultBin.id}`, {
        method: 'DELETE',
        token,
      });
    } catch (error) {
      deleteDefaultBinBlocked = error.status === 400;
    }
  }
  results.push({
    step: 'warehouse-default-bin-delete-blocked',
    ok: deleteDefaultBinBlocked,
  });

  const softStamp = Date.now();
  const softItemSku = `SOFT-SKU-${softStamp}`;
  const softWhCode = `SOFT-WH-${softStamp}`;
  const softVendorCode = `SOFT-V-${softStamp}`;
  const softCustomerCode = `SOFT-C-${softStamp}`;
  const softDelItem = await req('/items', {
    method: 'POST',
    token,
    body: { sku: softItemSku, name: 'Soft Delete Item', unit: 'kg' },
  });
  const softWarehouse = await req('/warehouses', {
    method: 'POST',
    token,
    body: { code: softWhCode, name: 'Soft Delete Warehouse' },
  });
  const softVendor = await req('/vendors', {
    method: 'POST',
    token,
    body: { code: softVendorCode, name: 'Soft Delete Vendor' },
  });
  const softCustomer = await req('/customers', {
    method: 'POST',
    token,
    body: { code: softCustomerCode, name: 'Soft Delete Customer' },
  });
  await req(`/items/${softDelItem.id}`, { method: 'DELETE', token });
  await req(`/warehouses/${softWarehouse.id}`, { method: 'DELETE', token });
  await req(`/vendors/${softVendor.id}`, { method: 'DELETE', token });
  await req(`/customers/${softCustomer.id}`, { method: 'DELETE', token });
  const [itemsAfterSoft, warehousesAfterSoft, vendorsAfterSoft, customersAfterSoft] =
    await Promise.all([
      req('/items', { token }),
      req('/warehouses', { token }),
      req('/vendors', { token }),
      req('/customers', { token }),
    ]);
  results.push({
    step: 'soft-delete-masters',
    ok:
      !itemsAfterSoft.some((row) => row.id === softDelItem.id) &&
      !warehousesAfterSoft.some((row) => row.id === softWarehouse.id) &&
      !vendorsAfterSoft.some((row) => row.id === softVendor.id) &&
      !customersAfterSoft.some((row) => row.id === softCustomer.id),
  });

  // Partial unique keys cover live rows for items and warehouses. Their same code
  // can be recreated after soft-delete, while restoring the old row with an active
  // duplicate must fail. Vendor/customer codes remain reserved by their indexes.
  const reuseWarehouse = await req('/warehouses', {
    method: 'POST',
    token,
    body: { code: softWhCode, name: 'Reuse Soft Warehouse' },
  });
  let reuseVendorBlocked = false;
  try {
    await req('/vendors', {
      method: 'POST',
      token,
      body: { code: softVendorCode, name: 'Reuse Soft Vendor' },
    });
  } catch (error) {
    reuseVendorBlocked = error.status === 400;
  }
  let reuseCustomerBlocked = false;
  try {
    await req('/customers', {
      method: 'POST',
      token,
      body: { code: softCustomerCode, name: 'Reuse Soft Customer' },
    });
  } catch (error) {
    reuseCustomerBlocked = error.status === 400;
  }
  results.push({
    step: 'soft-delete-code-reuse-policy',
    ok: Boolean(reuseWarehouse?.id) && reuseVendorBlocked && reuseCustomerBlocked,
  });

  let restoreConflictBlocked = false;
  try {
    await req(`/warehouses/${softWarehouse.id}/restore`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    restoreConflictBlocked = error.status === 400;
  }
  results.push({
    step: 'restore-soft-deleted-code-conflict-blocked',
    ok: restoreConflictBlocked,
  });

  await req(`/warehouses/${reuseWarehouse.id}`, { method: 'DELETE', token });

  const deletedOnlyBeforeRestore = await req('/items?deletedOnly=true', { token });
  results.push({
    step: 'list-deleted-only-items',
    ok: deletedOnlyBeforeRestore.some((row) => row.id === softDelItem.id),
  });

  const restoredItem = await req(`/items/${softDelItem.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const restoredWarehouse = await req(`/warehouses/${softWarehouse.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const restoredVendor = await req(`/vendors/${softVendor.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const restoredCustomer = await req(`/customers/${softCustomer.id}/restore`, {
    method: 'POST',
    token,
    body: {},
  });
  const [itemsAfterRestore, deletedOnlyAfterRestore] = await Promise.all([
    req('/items', { token }),
    req('/items?deletedOnly=true', { token }),
  ]);
  results.push({
    step: 'restore-soft-deleted-masters',
    ok:
      Boolean(restoredItem?.id) &&
      Boolean(restoredWarehouse?.id) &&
      Boolean(restoredVendor?.id) &&
      Boolean(restoredCustomer?.id) &&
      itemsAfterRestore.some((row) => row.id === softDelItem.id) &&
      !deletedOnlyAfterRestore.some((row) => row.id === softDelItem.id),
  });

  let restoreActiveBlocked = false;
  try {
    await req(`/items/${softDelItem.id}/restore`, { method: 'POST', token, body: {} });
  } catch (error) {
    restoreActiveBlocked = error.status === 400;
  }
  results.push({
    step: 'restore-active-item-blocked',
    ok: restoreActiveBlocked,
  });

  // Soft-delete again so unique codes stay reserved without cluttering active pickers.
  await req(`/items/${softDelItem.id}`, { method: 'DELETE', token });
  await req(`/warehouses/${softWarehouse.id}`, { method: 'DELETE', token });
  await req(`/vendors/${softVendor.id}`, { method: 'DELETE', token });
  await req(`/customers/${softCustomer.id}`, { method: 'DELETE', token });

  const vendor = await req('/vendors', {
    method: 'POST',
    token,
    body: {
      code: `V-${Date.now()}`,
      name: 'Smoke Vendor',
      contactName: 'Vendor Contact',
      contactPhone: '10086',
      address: 'Vendor Street 1',
    },
  });
  const updatedVendor = await req(`/vendors/${vendor.id}`, {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke Vendor Updated',
      contactEmail: 'vendor@smoke.local',
      address: 'Vendor Street 2',
    },
  });
  const fetchedVendor = await req(`/vendors/${vendor.id}`, { token });
  results.push({
    step: 'update-vendor',
    ok:
      updatedVendor.name === 'Smoke Vendor Updated' &&
      fetchedVendor.contactName === 'Vendor Contact' &&
      fetchedVendor.contactEmail === 'vendor@smoke.local' &&
      fetchedVendor.address === 'Vendor Street 2',
    name: updatedVendor.name,
  });

  const customer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `C-${Date.now()}`,
      name: 'Smoke Customer',
      contactName: 'Customer Contact',
      contactPhone: '10010',
      address: 'Customer Ave 1',
    },
  });
  const updatedCustomer = await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke Customer Updated',
      contactEmail: 'customer@smoke.local',
      address: 'Customer Ave 2',
    },
  });
  const fetchedCustomer = await req(`/customers/${customer.id}`, { token });
  results.push({
    step: 'update-customer',
    ok:
      updatedCustomer.name === 'Smoke Customer Updated' &&
      fetchedCustomer.contactName === 'Customer Contact' &&
      fetchedCustomer.contactEmail === 'customer@smoke.local' &&
      fetchedCustomer.address === 'Customer Ave 2',
    name: updatedCustomer.name,
  });

  const priceList = await req('/price-lists', {
    method: 'POST',
    token,
    body: {
      code: `PL-${Date.now()}`,
      name: 'Smoke Default List',
      isDefault: true,
      lines: [{ itemId: item.id, unitPrice: 19.5 }],
    },
  });
  results.push({
    step: 'create-default-price-list',
    ok: priceList.isDefault === true && Number(priceList.lines?.[0]?.unitPrice) === 19.5,
    isDefault: priceList.isDefault,
  });

  const customerWithList = await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: {
      priceListId: priceList.id,
      creditLimit: 10,
    },
  });
  results.push({
    step: 'bind-customer-price-list-credit',
    ok:
      customerWithList.priceListId === priceList.id && Number(customerWithList.creditLimit) === 10,
    priceListId: customerWithList.priceListId,
    creditLimit: customerWithList.creditLimit,
  });

  const resolvedPrice = await req('/sales-prices/resolve', {
    method: 'POST',
    token,
    body: { customerId: customer.id, itemId: item.id },
  });
  results.push({
    step: 'resolve-sales-price',
    ok:
      Number(resolvedPrice.unitPrice) === 19.5 &&
      resolvedPrice.source === 'customer' &&
      resolvedPrice.priceListId === priceList.id,
    unitPrice: resolvedPrice.unitPrice,
    source: resolvedPrice.source,
  });

  const pricedSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'create-so-omit-unit-price',
    ok:
      pricedSo.status === 'DRAFT' &&
      Number(pricedSo.lines?.[0]?.unitPrice) === 19.5 &&
      Number(pricedSo.lines?.[0]?.quantity) === 2,
    unitPrice: pricedSo.lines?.[0]?.unitPrice,
  });

  let creditBlocked = false;
  let creditMessage = '';
  try {
    await req(`/sales-orders/${pricedSo.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', pricedSo.id);
  } catch (error) {
    creditBlocked = error.status === 400;
    creditMessage = apiErrorMessage(error);
  }
  results.push({
    step: 'confirm-so-credit-limit-blocked',
    ok: creditBlocked && /credit limit|信用额度/i.test(creditMessage),
    message: creditMessage,
  });

  await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: { creditLimit: null },
  });
  await req(`/sales-orders/${pricedSo.id}/cancel`, { method: 'POST', token });

  const quote = await req('/sales-quotes', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      notes: 'smoke quote',
      lines: [{ itemId: item.id, quantity: 3, unitPrice: 17.5 }],
    },
  });
  results.push({
    step: 'create-sales-quote',
    ok: quote.status === 'DRAFT' && quote.lines?.length === 1,
    status: quote.status,
  });
  const sentQuote = await req(`/sales-quotes/${quote.id}/send`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'send-sales-quote',
    ok: sentQuote.status === 'SENT',
    status: sentQuote.status,
  });
  const acceptedQuote = await req(`/sales-quotes/${quote.id}/accept`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accept-sales-quote',
    ok: acceptedQuote.status === 'ACCEPTED',
    status: acceptedQuote.status,
  });
  const converted = await req(`/sales-quotes/${quote.id}/convert`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'convert-sales-quote',
    ok:
      converted.quote?.salesOrderId === converted.salesOrder?.id &&
      converted.salesOrder?.status === 'DRAFT' &&
      converted.salesOrder?.customerId === customer.id &&
      Number(converted.salesOrder?.lines?.[0]?.quantity) === 3 &&
      Number(converted.salesOrder?.lines?.[0]?.unitPrice) === 17.5,
    soStatus: converted.salesOrder?.status,
    unitPrice: converted.salesOrder?.lines?.[0]?.unitPrice,
  });
  let convertTwiceBlocked = false;
  try {
    await req(`/sales-quotes/${quote.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertTwiceBlocked = error.status === 400;
  }
  results.push({
    step: 'convert-sales-quote-twice-blocked',
    ok: convertTwiceBlocked,
  });

  const rejectQuote = await req('/sales-quotes', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/sales-quotes/${rejectQuote.id}/send`, { method: 'POST', token });
  const rejected = await req(`/sales-quotes/${rejectQuote.id}/reject`, {
    method: 'POST',
    token,
  });
  let convertRejectedBlocked = false;
  try {
    await req(`/sales-quotes/${rejectQuote.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertRejectedBlocked = error.status === 400;
  }
  results.push({
    step: 'reject-sales-quote-convert-blocked',
    ok: rejected.status === 'REJECTED' && convertRejectedBlocked,
    status: rejected.status,
  });

  const draftQuoteDelete = await req('/sales-quotes', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/sales-quotes/${draftQuoteDelete.id}`, { method: 'DELETE', token });
  let deletedQuoteGone = false;
  try {
    await req(`/sales-quotes/${draftQuoteDelete.id}`, { token });
  } catch (error) {
    deletedQuoteGone = error.status === 404;
  }
  results.push({
    step: 'delete-draft-sales-quote',
    ok: deletedQuoteGone,
  });

  const rfq = await req('/purchase-rfqs', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      notes: 'smoke rfq',
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 11.25 }],
    },
  });
  results.push({
    step: 'create-purchase-rfq',
    ok: rfq.status === 'DRAFT' && String(rfq.number).startsWith('RFQ-') && rfq.lines?.length === 1,
    status: rfq.status,
  });
  const sentRfq = await req(`/purchase-rfqs/${rfq.id}/send`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'send-purchase-rfq',
    ok: sentRfq.status === 'SENT',
    status: sentRfq.status,
  });
  const acceptedRfq = await req(`/purchase-rfqs/${rfq.id}/accept`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accept-purchase-rfq',
    ok: acceptedRfq.status === 'ACCEPTED',
    status: acceptedRfq.status,
  });
  const convertedRfq = await req(`/purchase-rfqs/${rfq.id}/convert`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'convert-purchase-rfq',
    ok:
      convertedRfq.rfq?.purchaseOrderId === convertedRfq.purchaseOrder?.id &&
      convertedRfq.rfq?.status === 'ACCEPTED' &&
      convertedRfq.purchaseOrder?.status === 'DRAFT' &&
      convertedRfq.purchaseOrder?.vendorId === vendor.id &&
      Number(convertedRfq.purchaseOrder?.lines?.[0]?.quantity) === 4 &&
      Number(convertedRfq.purchaseOrder?.lines?.[0]?.unitPrice) === 11.25,
    poStatus: convertedRfq.purchaseOrder?.status,
    unitPrice: convertedRfq.purchaseOrder?.lines?.[0]?.unitPrice,
  });
  let convertRfqTwiceBlocked = false;
  try {
    await req(`/purchase-rfqs/${rfq.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertRfqTwiceBlocked = error.status === 400;
  }
  results.push({
    step: 'convert-purchase-rfq-twice-blocked',
    ok: convertRfqTwiceBlocked,
  });

  const rejectRfq = await req('/purchase-rfqs', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-rfqs/${rejectRfq.id}/send`, { method: 'POST', token });
  const rejectedRfq = await req(`/purchase-rfqs/${rejectRfq.id}/reject`, {
    method: 'POST',
    token,
  });
  let convertRejectedRfqBlocked = false;
  try {
    await req(`/purchase-rfqs/${rejectRfq.id}/convert`, { method: 'POST', token });
  } catch (error) {
    convertRejectedRfqBlocked = error.status === 400;
  }
  results.push({
    step: 'reject-purchase-rfq-convert-blocked',
    ok: rejectedRfq.status === 'REJECTED' && convertRejectedRfqBlocked,
    status: rejectedRfq.status,
  });

  const draftRfqDelete = await req('/purchase-rfqs', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-rfqs/${draftRfqDelete.id}`, { method: 'DELETE', token });
  let deletedRfqGone = false;
  try {
    await req(`/purchase-rfqs/${draftRfqDelete.id}`, { token });
  } catch (error) {
    deletedRfqGone = error.status === 404;
  }
  results.push({
    step: 'delete-draft-purchase-rfq',
    ok: deletedRfqGone,
  });

  const draftCancelPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  results.push({
    step: 'create-po-draft',
    ok: draftCancelPo.status === 'DRAFT',
    status: draftCancelPo.status,
  });

  let deleteVendorOpenPoBlocked = false;
  try {
    await req(`/vendors/${vendor.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteVendorOpenPoBlocked = error.status === 400;
  }
  let deleteItemOpenPoBlocked = false;
  try {
    await req(`/items/${item.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteItemOpenPoBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-master-with-open-po-blocked',
    ok: deleteVendorOpenPoBlocked && deleteItemOpenPoBlocked,
  });

  const updatedDraftPo = await req(`/purchase-orders/${draftCancelPo.id}`, {
    method: 'PUT',
    token,
    body: {
      vendorId: vendor.id,
      lines: [
        { itemId: item.id, quantity: 3, unitPrice: 2.5 },
        { itemId: item.id, quantity: 1, unitPrice: 9 },
      ],
    },
  });
  results.push({
    step: 'update-po-draft-lines',
    ok:
      updatedDraftPo.status === 'DRAFT' &&
      updatedDraftPo.lines?.length === 2 &&
      Number(updatedDraftPo.lines[0]?.quantity) === 3,
    lines: updatedDraftPo.lines?.length,
  });

  const cancelledPo = await req(`/purchase-orders/${draftCancelPo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-po-draft',
    ok: cancelledPo.status === 'CANCELLED',
    status: cancelledPo.status,
  });

  let updateCancelledPoBlocked = false;
  try {
    await req(`/purchase-orders/${draftCancelPo.id}`, {
      method: 'PUT',
      token,
      body: { lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }] },
    });
  } catch (error) {
    updateCancelledPoBlocked = error.status === 400;
  }
  results.push({
    step: 'update-non-draft-po-blocked',
    ok: updateCancelledPoBlocked,
  });

  const draftDeletePo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-orders/${draftDeletePo.id}`, { method: 'DELETE', token });
  const poListAfterDelete = await reqPaged('/purchase-orders?page=1&pageSize=100', { token });
  results.push({
    step: 'delete-po-draft',
    ok:
      Boolean(draftDeletePo?.id) &&
      !poListAfterDelete.items.some((row) => row.id === draftDeletePo.id) &&
      typeof poListAfterDelete.meta?.total === 'number',
    total: poListAfterDelete.meta?.total,
  });

  let deleteSubmittedPoBlocked = false;
  let submittedPoForDeleteBlock = null;
  try {
    const tmp = await req('/purchase-orders', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
      },
    });
    submittedPoForDeleteBlock = await req(`/purchase-orders/${tmp.id}/submit`, {
      method: 'POST',
      token,
    });
    await req(`/purchase-orders/${tmp.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteSubmittedPoBlocked = error.status === 400;
  }
  if (submittedPoForDeleteBlock?.id) {
    await req(`/purchase-orders/${submittedPoForDeleteBlock.id}/cancel`, {
      method: 'POST',
      token,
    });
  }
  results.push({
    step: 'delete-non-draft-po-blocked',
    ok: deleteSubmittedPoBlocked,
  });

  const po = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 10, unitPrice: 12.5 }],
    },
  });
  results.push({ step: 'create-po', ok: po.status === 'DRAFT', id: po.id });

  const poNumberNeedle = String(po.number).slice(-6);
  const poByNumber = await reqPaged(
    `/purchase-orders?number=${encodeURIComponent(poNumberNeedle)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'purchase-orders-filter-number',
    ok: poByNumber.items.some((row) => row.id === po.id),
    number: po.number,
  });

  const poByVendor = await reqPaged(
    `/purchase-orders?vendorId=${encodeURIComponent(vendor.id)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'purchase-orders-filter-vendor',
    ok:
      poByVendor.items.length > 0 &&
      poByVendor.items.every((row) => row.vendorId === vendor.id) &&
      poByVendor.items.some((row) => row.id === po.id),
    count: poByVendor.items.length,
  });

  let invalidPoStatusBlocked = false;
  try {
    await req('/purchase-orders?status=NOT_A_STATUS', { token });
  } catch (error) {
    invalidPoStatusBlocked = error.status === 400;
  }
  results.push({
    step: 'purchase-orders-invalid-status-blocked',
    ok: invalidPoStatusBlocked,
  });

  const submittedPending = await req(`/purchase-orders/${po.id}/submit`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'submit-po',
    ok: submittedPending.status === 'PENDING_APPROVAL',
    status: submittedPending.status,
  });

  let receiveBeforeApproveBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/receive`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        binId: mainDefaultBin.id,
        lotCode: 'LOT-SMOKE',
      },
    });
  } catch (error) {
    receiveBeforeApproveBlocked = error.status === 400;
  }
  results.push({
    step: 'receive-po-before-approve-blocked',
    ok: receiveBeforeApproveBlocked,
  });

  await approveDocument(token, 'PURCHASE_ORDER', po.id);
  const submitted = await req(`/purchase-orders/${po.id}`, { token });
  results.push({
    step: 'approve-po',
    ok: submitted.status === 'SUBMITTED',
    status: submitted.status,
  });

  let rejectProbeOk = false;
  const rejectProbePo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/purchase-orders/${rejectProbePo.id}/submit`, { method: 'POST', token });
  const rejectPending = await findPendingApproval(token, 'PURCHASE_ORDER', rejectProbePo.id);
  const rejectedApproval = await req(`/approval-requests/${rejectPending.id}/reject`, {
    method: 'POST',
    token,
    body: { decisionNote: 'smoke reject' },
  });
  const rejectProbeAfter = await req(`/purchase-orders/${rejectProbePo.id}`, { token });
  rejectProbeOk = rejectedApproval.status === 'REJECTED' && rejectProbeAfter.status === 'DRAFT';
  await req(`/purchase-orders/${rejectProbePo.id}`, { method: 'DELETE', token });
  results.push({
    step: 'reject-po-approval-reverts-draft',
    ok: rejectProbeOk,
    approvalStatus: rejectedApproval.status,
    poStatus: rejectProbeAfter.status,
  });

  const received = await req(`/purchase-orders/${po.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-SMOKE',
    },
  });
  results.push({
    step: 'receive-po',
    ok: received.status === 'RECEIVED',
    status: received.status,
  });

  let cancelReceivedBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelReceivedBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-received-po-blocked',
    ok: cancelReceivedBlocked,
  });

  const stockAfterReceive = await req('/stock-levels', { token });
  const qtyAfterReceive = sumStockQty(stockAfterReceive, item.id, warehouse.id);
  const lotSliceAfterReceive = stockAfterReceive.find(
    (row) =>
      row.itemId === item.id &&
      row.warehouseId === warehouse.id &&
      row.binId === mainDefaultBin.id &&
      row.lotCode === 'LOT-SMOKE',
  );
  results.push({
    step: 'stock-after-receive',
    ok: qtyAfterReceive === 10 && Number(lotSliceAfterReceive?.quantity) === 10,
    quantity: qtyAfterReceive,
    lotCode: lotSliceAfterReceive?.lotCode,
  });
  results.push({
    step: 'receive-po-lot-slice',
    ok: Boolean(lotSliceAfterReceive?.id) && Number(lotSliceAfterReceive?.quantity) === 10,
    binId: lotSliceAfterReceive?.binId,
    lotCode: lotSliceAfterReceive?.lotCode,
  });

  // --- Purchase landed costs: freight/other charges allocate into unitCost ---
  const landedStamp = Date.now();
  const landedItemA = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `LAND-A-${landedStamp}`, name: 'Smoke Landed Cost A', unit: 'pcs' },
  });
  const landedItemB = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `LAND-B-${landedStamp}`, name: 'Smoke Landed Cost B', unit: 'pcs' },
  });
  const landedPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [
        { itemId: landedItemA.id, quantity: 10, unitPrice: 10 },
        { itemId: landedItemB.id, quantity: 5, unitPrice: 20 },
      ],
    },
  });
  await submitAndApprovePurchaseOrder(token, landedPoDraft.id);
  let landedNegativeBlocked = false;
  try {
    await req(`/purchase-orders/${landedPoDraft.id}/receive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id, freightAmount: -1 },
    });
  } catch (error) {
    landedNegativeBlocked = error.status === 400;
  }
  results.push({
    step: 'purchase-landed-cost-negative-blocked',
    ok: landedNegativeBlocked,
  });
  const landedReceived = await req(`/purchase-orders/${landedPoDraft.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      freightAmount: 30,
      otherCostAmount: 10,
      landedCostAllocation: 'VALUE',
    },
  });
  const landedItemAAfter = await req(`/items/${landedItemA.id}`, { token });
  const landedItemBAfter = await req(`/items/${landedItemB.id}`, { token });
  results.push({
    step: 'purchase-landed-cost-allocated-by-value',
    ok:
      landedReceived.status === 'RECEIVED' &&
      Math.abs(Number(landedItemAAfter.unitCost) - 12) < 0.0001 &&
      Math.abs(Number(landedItemBAfter.unitCost) - 24) < 0.0001,
    unitCostA: landedItemAAfter?.unitCost,
    unitCostB: landedItemBAfter?.unitCost,
  });

  const landedLineA = (landedReceived.lines ?? []).find((row) => row.itemId === landedItemA.id);
  const landedPartialUnreceive = await req(`/purchase-orders/${landedPoDraft.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: landedLineA.id, quantity: 5 }],
    },
  });
  const landedItemAPartial = await req(`/items/${landedItemA.id}`, { token });
  const landedItemBPartial = await req(`/items/${landedItemB.id}`, { token });
  results.push({
    step: 'purchase-landed-cost-partial-unreceive-rolls-back',
    ok:
      landedPartialUnreceive.status === 'PARTIALLY_RECEIVED' &&
      Math.abs(Number(landedItemAPartial.unitCost) - 12) < 0.0001 &&
      Math.abs(Number(landedItemBPartial.unitCost) - 24) < 0.0001,
    unitCostA: landedItemAPartial?.unitCost,
    unitCostB: landedItemBPartial?.unitCost,
  });

  await req(`/purchase-orders/${landedPoDraft.id}/unreceive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const landedItemACleared = await req(`/items/${landedItemA.id}`, { token });
  const landedItemBCleared = await req(`/items/${landedItemB.id}`, { token });
  results.push({
    step: 'purchase-landed-cost-full-unreceive-zeros-unit-cost',
    ok:
      Math.abs(Number(landedItemACleared.unitCost) - 0) < 0.0001 &&
      Math.abs(Number(landedItemBCleared.unitCost) - 0) < 0.0001,
    unitCostA: landedItemACleared?.unitCost,
    unitCostB: landedItemBCleared?.unitCost,
  });

  const landedQtyItemA = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `LAND-QA-${landedStamp}`, name: 'Smoke Landed Qty A', unit: 'pcs' },
  });
  const landedQtyItemB = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `LAND-QB-${landedStamp}`, name: 'Smoke Landed Qty B', unit: 'pcs' },
  });
  const landedQtyPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [
        { itemId: landedQtyItemA.id, quantity: 10, unitPrice: 10 },
        { itemId: landedQtyItemB.id, quantity: 5, unitPrice: 20 },
      ],
    },
  });
  await submitAndApprovePurchaseOrder(token, landedQtyPoDraft.id);
  await req(`/purchase-orders/${landedQtyPoDraft.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      freightAmount: 30,
      otherCostAmount: 15,
      landedCostAllocation: 'QUANTITY',
    },
  });
  const landedQtyItemAAfter = await req(`/items/${landedQtyItemA.id}`, { token });
  const landedQtyItemBAfter = await req(`/items/${landedQtyItemB.id}`, { token });
  results.push({
    step: 'purchase-landed-cost-allocated-by-quantity',
    ok:
      Math.abs(Number(landedQtyItemAAfter.unitCost) - 13) < 0.0001 &&
      Math.abs(Number(landedQtyItemBAfter.unitCost) - 23) < 0.0001,
    unitCostA: landedQtyItemAAfter?.unitCost,
    unitCostB: landedQtyItemBAfter?.unitCost,
  });

  // --- Quality inspection lite: hold ATP on receive → pass / fail scrap ---
  const qiStamp = Date.now();
  const qiPassItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `QI-PASS-${qiStamp}`,
      name: 'Smoke QI Pass Item',
      unit: 'pcs',
      inspectionRequired: true,
    },
  });
  const qiFailItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `QI-FAIL-${qiStamp}`,
      name: 'Smoke QI Fail Item',
      unit: 'pcs',
      inspectionRequired: true,
    },
  });
  const qiPassPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: qiPassItem.id, quantity: 5, unitPrice: 2 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, qiPassPoDraft.id);
  const qiPassReceived = await req(`/purchase-orders/${qiPassPoDraft.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const qiPassList = await reqPaged(
    `/quality-inspections?status=PENDING&sourceType=purchase_order&sourceId=${encodeURIComponent(qiPassPoDraft.id)}`,
    { token },
  );
  const qiPassRow = qiPassList.items[0];
  const qiPassLevels = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiPassItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiPassLevel = (
    Array.isArray(qiPassLevels) ? qiPassLevels : (qiPassLevels?.data ?? [])
  ).find((row) => row.itemId === qiPassItem.id);
  results.push({
    step: 'quality-hold-after-po-receive',
    ok:
      qiPassReceived.status === 'RECEIVED' &&
      Boolean(qiPassRow?.id) &&
      qiPassRow?.status === 'PENDING' &&
      Number(qiPassRow?.quantity) === 5 &&
      Math.abs(Number(qiPassLevel?.quantity) - 5) < 0.0001 &&
      Math.abs(Number(qiPassLevel?.reservedQuantity) - 5) < 0.0001 &&
      Math.abs(Number(qiPassLevel?.availableQuantity)) < 0.0001,
    qiId: qiPassRow?.id,
    reservedQuantity: qiPassLevel?.reservedQuantity,
    availableQuantity: qiPassLevel?.availableQuantity,
  });

  let qiUnreceiveBlocked = false;
  try {
    await req(`/purchase-orders/${qiPassPoDraft.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    qiUnreceiveBlocked = error.status === 400;
  }
  results.push({
    step: 'quality-pending-blocks-unreceive',
    ok: qiUnreceiveBlocked,
  });

  const qiPassed = await req(`/quality-inspections/${qiPassRow.id}/pass`, {
    method: 'POST',
    token,
    body: {},
  });
  const qiPassLevelsAfter = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiPassItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiPassLevelAfter = (
    Array.isArray(qiPassLevelsAfter) ? qiPassLevelsAfter : (qiPassLevelsAfter?.data ?? [])
  ).find((row) => row.itemId === qiPassItem.id);
  results.push({
    step: 'quality-pass-releases-atp',
    ok:
      qiPassed.status === 'PASSED' &&
      Math.abs(Number(qiPassLevelAfter?.quantity) - 5) < 0.0001 &&
      Math.abs(Number(qiPassLevelAfter?.reservedQuantity)) < 0.0001 &&
      Math.abs(Number(qiPassLevelAfter?.availableQuantity) - 5) < 0.0001,
    status: qiPassed?.status,
    availableQuantity: qiPassLevelAfter?.availableQuantity,
  });

  const qiPassUndone = await req(`/quality-inspections/${qiPassRow.id}/undo-pass`, {
    method: 'POST',
    token,
    body: {},
  });
  results.push({
    step: 'quality-undo-pass-full-returns-pending',
    ok:
      qiPassUndone.status === 'PENDING' &&
      Number(qiPassUndone.acceptedQuantity) === 0 &&
      Number(qiPassUndone.rejectedQuantity) === 0 &&
      Number(qiPassUndone.pendingQuantity) === 5,
    status: qiPassUndone?.status,
    accepted: qiPassUndone?.acceptedQuantity,
    pending: qiPassUndone?.pendingQuantity,
  });
  // Restore the PASSED state for downstream smoke assumptions.
  await req(`/quality-inspections/${qiPassRow.id}/pass`, {
    method: 'POST',
    token,
    body: {},
  });

  const qiFailPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: qiFailItem.id, quantity: 3, unitPrice: 1 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, qiFailPoDraft.id);
  await req(`/purchase-orders/${qiFailPoDraft.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const qiFailList = await reqPaged(
    `/quality-inspections?status=PENDING&sourceType=purchase_order&sourceId=${encodeURIComponent(qiFailPoDraft.id)}`,
    { token },
  );
  const qiFailRow = qiFailList.items[0];
  const qiFailed = await req(`/quality-inspections/${qiFailRow.id}/fail`, {
    method: 'POST',
    token,
    body: {},
  });
  const qiFailLevelsAfter = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiFailItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiFailLevelAfter = (
    Array.isArray(qiFailLevelsAfter) ? qiFailLevelsAfter : (qiFailLevelsAfter?.data ?? [])
  ).find((row) => row.itemId === qiFailItem.id);
  const qiFailQty = Number(qiFailLevelAfter?.quantity ?? 0);
  results.push({
    step: 'quality-fail-scraps-stock',
    ok:
      qiFailed.status === 'FAILED' &&
      qiFailed.notes === 'Failed inspection' &&
      Math.abs(qiFailQty) < 0.0001 &&
      Math.abs(Number(qiFailLevelAfter?.reservedQuantity ?? 0)) < 0.0001,
    status: qiFailed?.status,
    quantity: qiFailQty,
  });

  // Undoing a full fail must remove the system-generated note.
  const qiFailUndone = await req(`/quality-inspections/${qiFailRow.id}/undo-fail`, {
    method: 'POST',
    token,
    body: {},
  });
  results.push({
    step: 'quality-undo-fail-clears-auto-note',
    ok:
      qiFailUndone.status === 'PENDING' &&
      Number(qiFailUndone.rejectedQuantity) === 0 &&
      Number(qiFailUndone.pendingQuantity) === 3 &&
      qiFailUndone.notes == null,
    status: qiFailUndone?.status,
    pending: qiFailUndone?.pendingQuantity,
    notes: qiFailUndone?.notes,
  });
  // Restore the FAILED state for downstream smoke assumptions.
  await req(`/quality-inspections/${qiFailRow.id}/fail`, {
    method: 'POST',
    token,
    body: {},
  });

  // Partial quality release / concession acceptance for a non-serial item.
  const qiPartialItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `QI-PART-${qiStamp}`,
      name: 'Smoke QI Partial Item',
      unit: 'pcs',
      inspectionRequired: true,
    },
  });
  const qiPartialPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: qiPartialItem.id, quantity: 5, unitPrice: 2 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, qiPartialPoDraft.id);
  await req(`/purchase-orders/${qiPartialPoDraft.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const qiPartialList = await reqPaged(
    `/quality-inspections?status=PENDING&sourceType=purchase_order&sourceId=${encodeURIComponent(qiPartialPoDraft.id)}`,
    { token },
  );
  const qiPartialRow = qiPartialList.items[0];
  const qiPartialPass = await req(`/quality-inspections/${qiPartialRow.id}/pass`, {
    method: 'POST',
    token,
    body: { quantity: 2, concession: true },
  });
  const qiPartialLevelsAfterPass = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiPartialItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiPartialLevelAfterPass = (
    Array.isArray(qiPartialLevelsAfterPass)
      ? qiPartialLevelsAfterPass
      : (qiPartialLevelsAfterPass?.data ?? [])
  ).find((row) => row.itemId === qiPartialItem.id);
  results.push({
    step: 'quality-partial-concession-pass-releases-atp',
    ok:
      qiPartialPass.status === 'PENDING' &&
      Number(qiPartialPass.acceptedQuantity) === 2 &&
      Number(qiPartialPass.rejectedQuantity) === 0 &&
      Number(qiPartialPass.pendingQuantity) === 3 &&
      Number(qiPartialPass.concessionQuantity) === 2 &&
      Math.abs(Number(qiPartialLevelAfterPass?.quantity) - 5) < 0.0001 &&
      Math.abs(Number(qiPartialLevelAfterPass?.reservedQuantity) - 3) < 0.0001 &&
      Math.abs(Number(qiPartialLevelAfterPass?.availableQuantity) - 2) < 0.0001,
    status: qiPartialPass?.status,
    accepted: qiPartialPass?.acceptedQuantity,
    concession: qiPartialPass?.concessionQuantity,
    reserved: qiPartialLevelAfterPass?.reservedQuantity,
    available: qiPartialLevelAfterPass?.availableQuantity,
  });
  const qiPartialFailOne = await req(`/quality-inspections/${qiPartialRow.id}/fail`, {
    method: 'POST',
    token,
    body: { quantity: 1 },
  });
  const qiPartialFinal = await req(`/quality-inspections/${qiPartialRow.id}/fail`, {
    method: 'POST',
    token,
    body: {},
  });
  const qiPartialLevelsAfterFinal = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiPartialItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiPartialLevelAfterFinal = (
    Array.isArray(qiPartialLevelsAfterFinal)
      ? qiPartialLevelsAfterFinal
      : (qiPartialLevelsAfterFinal?.data ?? [])
  ).find((row) => row.itemId === qiPartialItem.id);
  results.push({
    step: 'quality-partial-fail-and-final-disposition',
    ok:
      qiPartialFailOne.status === 'PENDING' &&
      Number(qiPartialFailOne.rejectedQuantity) === 1 &&
      Number(qiPartialFailOne.pendingQuantity) === 2 &&
      qiPartialFinal.status === 'PARTIALLY_PASSED' &&
      Number(qiPartialFinal.acceptedQuantity) === 2 &&
      Number(qiPartialFinal.rejectedQuantity) === 3 &&
      Number(qiPartialFinal.pendingQuantity) === 0 &&
      Math.abs(Number(qiPartialLevelAfterFinal?.quantity) - 2) < 0.0001 &&
      Math.abs(Number(qiPartialLevelAfterFinal?.reservedQuantity)) < 0.0001 &&
      Math.abs(Number(qiPartialLevelAfterFinal?.availableQuantity) - 2) < 0.0001,
    status: qiPartialFinal?.status,
    accepted: qiPartialFinal?.acceptedQuantity,
    rejected: qiPartialFinal?.rejectedQuantity,
    stock: qiPartialLevelAfterFinal?.quantity,
  });

  // Undo fail then undo pass restores full PENDING ATP hold (LIFO decision layers).
  const qiUndoFail = await req(`/quality-inspections/${qiPartialRow.id}/undo-fail`, {
    method: 'POST',
    token,
    body: { quantity: 3 },
  });
  const qiUndoPass = await req(`/quality-inspections/${qiPartialRow.id}/undo-pass`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const qiUndoLevels = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiPartialItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiUndoLevel = (
    Array.isArray(qiUndoLevels) ? qiUndoLevels : (qiUndoLevels?.data ?? [])
  ).find((row) => row.itemId === qiPartialItem.id);
  results.push({
    step: 'quality-undo-fail-then-undo-pass-restores-hold',
    ok:
      qiUndoFail.status === 'PENDING' &&
      Number(qiUndoFail.acceptedQuantity) === 2 &&
      Number(qiUndoFail.rejectedQuantity) === 0 &&
      Number(qiUndoFail.pendingQuantity) === 3 &&
      qiUndoPass.status === 'PENDING' &&
      Number(qiUndoPass.acceptedQuantity) === 0 &&
      Number(qiUndoPass.rejectedQuantity) === 0 &&
      Number(qiUndoPass.pendingQuantity) === 5 &&
      Number(qiUndoPass.concessionQuantity) === 0 &&
      Math.abs(Number(qiUndoLevel?.quantity) - 5) < 0.0001 &&
      Math.abs(Number(qiUndoLevel?.reservedQuantity) - 5) < 0.0001 &&
      Math.abs(Number(qiUndoLevel?.availableQuantity)) < 0.0001,
    afterFailStatus: qiUndoFail?.status,
    afterPassPending: qiUndoPass?.pendingQuantity,
    reserved: qiUndoLevel?.reservedQuantity,
    onHand: qiUndoLevel?.quantity,
  });
  const qiUndoRepass = await req(`/quality-inspections/${qiPartialRow.id}/pass`, {
    method: 'POST',
    token,
    body: {},
  });
  results.push({
    step: 'quality-undo-then-full-pass',
    ok:
      qiUndoRepass.status === 'PASSED' &&
      Number(qiUndoRepass.acceptedQuantity) === 5 &&
      Number(qiUndoRepass.pendingQuantity) === 0,
    status: qiUndoRepass?.status,
    accepted: qiUndoRepass?.acceptedQuantity,
  });

  // Serial-tracked partial decisions must keep the pending code set exact.
  const qiSerialCodes = [`QIS-${qiStamp}-A`, `QIS-${qiStamp}-B`, `QIS-${qiStamp}-C`];
  const qiSerialItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `QI-SERIAL-${qiStamp}`,
      name: 'Smoke QI Serial Partial Item',
      unit: 'pcs',
      inspectionRequired: true,
      serialTracked: true,
    },
  });
  const qiSerialPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: qiSerialItem.id, quantity: 3, unitPrice: 5 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, qiSerialPoDraft.id);
  const qiSerialPo = await req(`/purchase-orders/${qiSerialPoDraft.id}`, { token });
  await req(`/purchase-orders/${qiSerialPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: qiSerialPo.lines[0].id,
          quantity: 3,
          serialNumbers: qiSerialCodes,
        },
      ],
    },
  });
  const qiSerialList = await reqPaged(
    `/quality-inspections?status=PENDING&sourceType=purchase_order&sourceId=${encodeURIComponent(qiSerialPo.id)}`,
    { token },
  );
  const qiSerialRow = qiSerialList.items[0];
  const qiSerialPass = await req(`/quality-inspections/${qiSerialRow.id}/pass`, {
    method: 'POST',
    token,
    body: { quantity: 1, concession: true, serialNumbers: [qiSerialCodes[0]] },
  });
  const qiSerialAfterPass = await req(`/quality-inspections/${qiSerialRow.id}`, { token });
  const qiSerialAfterPassLevels = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiSerialItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiSerialAfterPassLevel = (
    Array.isArray(qiSerialAfterPassLevels)
      ? qiSerialAfterPassLevels
      : (qiSerialAfterPassLevels?.data ?? [])
  ).find((row) => row.itemId === qiSerialItem.id);
  results.push({
    step: 'quality-partial-serial-pass-keeps-pending-codes',
    ok:
      qiSerialPass.status === 'PENDING' &&
      Number(qiSerialPass.acceptedQuantity) === 1 &&
      (qiSerialAfterPass.pendingSerialNumbers ?? []).join(',') ===
        qiSerialCodes.slice(1).join(',') &&
      Math.abs(Number(qiSerialAfterPassLevel?.quantity) - 3) < 0.0001 &&
      Math.abs(Number(qiSerialAfterPassLevel?.reservedQuantity) - 2) < 0.0001 &&
      Math.abs(Number(qiSerialAfterPassLevel?.availableQuantity) - 1) < 0.0001,
    pendingSerials: qiSerialAfterPass?.pendingSerialNumbers,
    reserved: qiSerialAfterPassLevel?.reservedQuantity,
    available: qiSerialAfterPassLevel?.availableQuantity,
  });
  const qiSerialFail = await req(`/quality-inspections/${qiSerialRow.id}/fail`, {
    method: 'POST',
    token,
    body: { quantity: 1, serialNumbers: [qiSerialCodes[1]] },
  });
  const qiSerialAfterFail = await req(`/quality-inspections/${qiSerialRow.id}`, { token });
  const qiSerialAfterFailLevels = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiSerialItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiSerialAfterFailLevel = (
    Array.isArray(qiSerialAfterFailLevels)
      ? qiSerialAfterFailLevels
      : (qiSerialAfterFailLevels?.data ?? [])
  ).find((row) => row.itemId === qiSerialItem.id);
  const qiSerialPageAfterFail = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(qiSerialItem.id)}&pageSize=100`,
    { token },
  );
  const qiSerialByCode = new Map(
    (qiSerialPageAfterFail.items ?? []).map((row) => [row.code, row.status]),
  );
  results.push({
    step: 'quality-partial-serial-fail-consumes-only-selected',
    ok:
      qiSerialFail.status === 'PENDING' &&
      Number(qiSerialFail.rejectedQuantity) === 1 &&
      (qiSerialAfterFail.pendingSerialNumbers ?? []).join(',') === qiSerialCodes[2] &&
      qiSerialByCode.get(qiSerialCodes[0]) === 'AVAILABLE' &&
      qiSerialByCode.get(qiSerialCodes[1]) === 'CONSUMED' &&
      qiSerialByCode.get(qiSerialCodes[2]) === 'AVAILABLE' &&
      Math.abs(Number(qiSerialAfterFailLevel?.quantity) - 2) < 0.0001 &&
      Math.abs(Number(qiSerialAfterFailLevel?.reservedQuantity) - 1) < 0.0001,
    pendingSerials: qiSerialAfterFail?.pendingSerialNumbers,
    serialStatuses: [...qiSerialByCode.entries()],
  });
  const qiSerialFinal = await req(`/quality-inspections/${qiSerialRow.id}/pass`, {
    method: 'POST',
    token,
    body: {},
  });
  results.push({
    step: 'quality-partial-serial-final-disposition',
    ok:
      qiSerialFinal.status === 'PARTIALLY_PASSED' &&
      Number(qiSerialFinal.acceptedQuantity) === 2 &&
      Number(qiSerialFinal.rejectedQuantity) === 1 &&
      Number(qiSerialFinal.pendingQuantity) === 0 &&
      (qiSerialFinal.pendingSerialNumbers ?? []).length === 0 &&
      qiSerialFinal.serialNumbers?.length === 3,
    status: qiSerialFinal?.status,
    pendingSerials: qiSerialFinal?.pendingSerialNumbers,
  });

  // Serial undo-fail restores CONSUMED code; undo-pass re-holds accepted codes.
  const qiSerialUndoFail = await req(`/quality-inspections/${qiSerialRow.id}/undo-fail`, {
    method: 'POST',
    token,
    body: { quantity: 1, serialNumbers: [qiSerialCodes[1]] },
  });
  const qiSerialUndoPass = await req(`/quality-inspections/${qiSerialRow.id}/undo-pass`, {
    method: 'POST',
    token,
    body: { quantity: 2 },
  });
  const qiSerialPageAfterUndo = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(qiSerialItem.id)}&pageSize=100`,
    { token },
  );
  const qiSerialUndoByCode = new Map(
    (qiSerialPageAfterUndo.items ?? []).map((row) => [row.code, row.status]),
  );
  const qiSerialUndoLevels = await req(
    `/stock-levels?itemId=${encodeURIComponent(qiSerialItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qiSerialUndoLevel = (
    Array.isArray(qiSerialUndoLevels) ? qiSerialUndoLevels : (qiSerialUndoLevels?.data ?? [])
  ).find((row) => row.itemId === qiSerialItem.id);
  results.push({
    step: 'quality-serial-undo-fail-and-undo-pass',
    ok:
      qiSerialUndoFail.status === 'PENDING' &&
      Number(qiSerialUndoFail.rejectedQuantity) === 0 &&
      Number(qiSerialUndoFail.acceptedQuantity) === 2 &&
      qiSerialUndoPass.status === 'PENDING' &&
      Number(qiSerialUndoPass.acceptedQuantity) === 0 &&
      Number(qiSerialUndoPass.pendingQuantity) === 3 &&
      (qiSerialUndoPass.pendingSerialNumbers ?? []).slice().sort().join(',') ===
        [...qiSerialCodes].sort().join(',') &&
      qiSerialUndoByCode.get(qiSerialCodes[0]) === 'AVAILABLE' &&
      qiSerialUndoByCode.get(qiSerialCodes[1]) === 'AVAILABLE' &&
      qiSerialUndoByCode.get(qiSerialCodes[2]) === 'AVAILABLE' &&
      Math.abs(Number(qiSerialUndoLevel?.quantity) - 3) < 0.0001 &&
      Math.abs(Number(qiSerialUndoLevel?.reservedQuantity) - 3) < 0.0001,
    pendingSerials: qiSerialUndoPass?.pendingSerialNumbers,
    reserved: qiSerialUndoLevel?.reservedQuantity,
  });

  // --- Serial number lite: PO register → SO consume; transfer blocked ---
  const snStamp = Date.now();
  const snCodes = [`SN-${snStamp}-A`, `SN-${snStamp}-B`];
  const snItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-ITEM-${snStamp}`,
      name: 'Smoke Serial Item',
      unit: 'pcs',
      serialTracked: true,
    },
  });
  results.push({
    step: 'create-serial-tracked-item',
    ok: Boolean(snItem?.id) && snItem.serialTracked === true,
    id: snItem?.id,
  });

  const snPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: snItem.id, quantity: 2, unitPrice: 10 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, snPoDraft.id);
  const snPo = await req(`/purchase-orders/${snPoDraft.id}`, { token });
  const snPoLineId = snPo.lines?.[0]?.id;

  let snReceiveMissingBlocked = false;
  try {
    await req(`/purchase-orders/${snPo.id}/receive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    snReceiveMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-receive-missing-codes-blocked',
    ok: snReceiveMissingBlocked,
  });

  const snReceived = await req(`/purchase-orders/${snPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snPoLineId,
          quantity: 2,
          serialNumbers: snCodes,
        },
      ],
    },
  });
  const snAvailablePage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&status=AVAILABLE`,
    { token },
  );
  const snAvailableCodes = new Set((snAvailablePage.items ?? []).map((row) => row.code));
  results.push({
    step: 'serial-register-on-po-receive',
    ok:
      snReceived.status === 'RECEIVED' &&
      snAvailablePage.items?.length === 2 &&
      snCodes.every((code) => snAvailableCodes.has(code)),
    status: snReceived?.status,
    count: snAvailablePage.items?.length,
  });

  let snTransferMissingBlocked = false;
  try {
    await req('/stock-transfers', {
      method: 'POST',
      token,
      body: {
        itemId: snItem.id,
        fromWarehouseId: warehouse.id,
        toWarehouseId: secondary.id,
        quantity: 1,
      },
    });
  } catch (error) {
    snTransferMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-transfer-missing-codes-blocked',
    ok: snTransferMissingBlocked,
  });

  const snXferCode = snCodes[0];
  await req('/stock-transfers', {
    method: 'POST',
    token,
    body: {
      itemId: snItem.id,
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      quantity: 1,
      serialNumbers: [snXferCode],
    },
  });
  const snAtSecondary = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&warehouseId=${encodeURIComponent(secondary.id)}&status=AVAILABLE`,
    { token },
  );
  results.push({
    step: 'serial-transfer-relocate-to-dest',
    ok:
      snAtSecondary.items?.length === 1 &&
      snAtSecondary.items[0]?.code === snXferCode &&
      snAtSecondary.items[0]?.status === 'AVAILABLE',
    warehouseId: snAtSecondary.items?.[0]?.warehouseId,
    code: snAtSecondary.items?.[0]?.code,
  });

  await req('/stock-transfers', {
    method: 'POST',
    token,
    body: {
      itemId: snItem.id,
      fromWarehouseId: secondary.id,
      toWarehouseId: warehouse.id,
      quantity: 1,
      serialNumbers: [snXferCode],
    },
  });
  const snBackAtSource = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&status=AVAILABLE`,
    { token },
  );
  results.push({
    step: 'serial-transfer-relocate-back',
    ok:
      snBackAtSource.items?.length === 2 &&
      snCodes.every((code) => (snBackAtSource.items ?? []).some((row) => row.code === code)),
    count: snBackAtSource.items?.length,
  });

  const snSoDraft = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: snItem.id, quantity: 2, unitPrice: 15 }],
    },
  });
  await submitAndApproveSalesOrder(token, snSoDraft.id, warehouse.id);
  const snSo = await req(`/sales-orders/${snSoDraft.id}`, { token });
  const snSoLineId = snSo.lines?.[0]?.id;

  let snShipMissingBlocked = false;
  try {
    await req(`/sales-orders/${snSo.id}/ship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    snShipMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-ship-missing-codes-blocked',
    ok: snShipMissingBlocked,
  });

  const snShipped = await req(`/sales-orders/${snSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snSoLineId,
          quantity: 2,
          serialNumbers: snCodes,
        },
      ],
    },
  });
  const snConsumedPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&status=CONSUMED`,
    { token },
  );
  results.push({
    step: 'serial-consume-on-so-ship',
    ok:
      snShipped.status === 'SHIPPED' &&
      snConsumedPage.items?.length === 2 &&
      snConsumedPage.items.every((row) => row.status === 'CONSUMED'),
    status: snShipped?.status,
    count: snConsumedPage.items?.length,
  });

  const snUnshipped = await req(`/sales-orders/${snSo.id}/unship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snSoLineId,
          quantity: 2,
          serialNumbers: snCodes,
        },
      ],
    },
  });
  const snRestoredPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&status=AVAILABLE`,
    { token },
  );
  results.push({
    step: 'serial-restore-on-so-unship',
    ok: snUnshipped.status === 'CONFIRMED' && snRestoredPage.items?.length === 2,
    status: snUnshipped?.status,
    count: snRestoredPage.items?.length,
  });

  // Unship restores the CONFIRMED order's ATP reservation; cancel it so the
  // inbound PO stock is free for the serial void/unreceive assertion below.
  await req(`/sales-orders/${snSo.id}/cancel`, { method: 'POST', token });

  const snUnreceived = await req(`/purchase-orders/${snPo.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snPoLineId,
          quantity: 2,
          serialNumbers: snCodes,
        },
      ],
    },
  });
  const snAfterVoidPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}`,
    { token },
  );
  results.push({
    step: 'serial-void-on-po-unreceive',
    ok: snUnreceived.status === 'SUBMITTED' && (snAfterVoidPage.items?.length ?? 0) === 0,
    status: snUnreceived?.status,
    count: snAfterVoidPage.items?.length,
  });

  const snAdjCode = `SN-ADJ-${snStamp}`;
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: snItem.id,
      warehouseId: warehouse.id,
      quantity: 1,
      reason: 'smoke serial adjust inbound',
      serialNumbers: [snAdjCode],
    },
  });
  const snAdjPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&code=${encodeURIComponent(snAdjCode)}`,
    { token },
  );
  results.push({
    step: 'serial-register-on-adjust',
    ok:
      snAdjPage.items?.length === 1 &&
      snAdjPage.items[0]?.status === 'AVAILABLE' &&
      snAdjPage.items[0]?.inboundSourceType === 'stock_adjustment',
    status: snAdjPage.items?.[0]?.status,
  });

  let snStrayOnNonTrackedBlocked = false;
  try {
    await req('/stock-adjustments', {
      method: 'POST',
      token,
      body: {
        itemId: item.id,
        warehouseId: warehouse.id,
        quantity: 1,
        reason: 'smoke stray serial on non-tracked',
        serialNumbers: [`SN-STRAY-${snStamp}`],
      },
    });
  } catch (error) {
    snStrayOnNonTrackedBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-stray-on-non-tracked-blocked',
    ok: snStrayOnNonTrackedBlocked,
  });

  const snComp = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-COMP-${snStamp}`,
      name: 'Smoke Serial WO Component',
      unit: 'pcs',
    },
  });
  // Firm PO price so WO complete snapshots completedCostAmount (uncomplete needs it).
  const snCompPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: snComp.id, quantity: 5, unitPrice: 2 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, snCompPoDraft.id);
  const snCompPo = await req(`/purchase-orders/${snCompPoDraft.id}`, { token });
  await req(`/purchase-orders/${snCompPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: snCompPo.lines?.[0]?.id, quantity: 5 }],
    },
  });
  const snBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-SN-${snStamp}`,
      name: 'Smoke Serial BOM',
      itemId: snItem.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: snComp.id, quantity: 1 }],
    },
  });
  const snWoDraft = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: snBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke serial wo',
    },
  });
  const snWo = await submitAndApproveWorkOrder(token, snWoDraft.id);
  const snWoLineId = snWo.lines?.[0]?.id;
  await req(`/work-orders/${snWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ workOrderLineId: snWoLineId, quantity: 1 }],
    },
  });
  let snWoCompleteMissingBlocked = false;
  try {
    await req(`/work-orders/${snWo.id}/complete`, {
      method: 'POST',
      token,
      body: { quantity: 1 },
    });
  } catch (error) {
    snWoCompleteMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-wo-complete-missing-codes-blocked',
    ok: snWoCompleteMissingBlocked,
  });
  const snWoCode = `SN-WO-${snStamp}`;
  const snWoCompleted = await req(`/work-orders/${snWo.id}/complete`, {
    method: 'POST',
    token,
    body: { quantity: 1, serialNumbers: [snWoCode] },
  });
  const snWoPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&code=${encodeURIComponent(snWoCode)}`,
    { token },
  );
  results.push({
    step: 'serial-register-on-wo-complete',
    ok:
      Number(snWoCompleted.completedQuantity) === 1 &&
      snWoPage.items?.length === 1 &&
      snWoPage.items[0]?.status === 'AVAILABLE' &&
      snWoPage.items[0]?.inboundSourceType === 'work_order',
    status: snWoCompleted?.status,
    inboundSourceType: snWoPage.items?.[0]?.inboundSourceType,
  });

  const snWoUncompleted = await req(`/work-orders/${snWo.id}/uncomplete`, {
    method: 'POST',
    token,
    body: { quantity: 1, serialNumbers: [snWoCode] },
  });
  const snWoVoidPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snItem.id)}&code=${encodeURIComponent(snWoCode)}`,
    { token },
  );
  results.push({
    step: 'serial-void-on-wo-uncomplete',
    ok:
      Number(snWoUncompleted.completedQuantity) === 0 &&
      (snWoVoidPage.items?.length ?? 0) === 0,
    completedQuantity: snWoUncompleted?.completedQuantity,
    serialCount: snWoVoidPage.items?.length,
  });

  // --- Serial consume on WO / SCO component issue (same as SO ship) ---
  const snIssueStamp = `${Date.now()}`;
  const snIssueCompCode = `SN-ISSUE-C-${snIssueStamp}`;
  const snIssueComp = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-ISSUE-C-${snIssueStamp}`,
      name: 'Smoke Serial Issue Component',
      unit: 'pcs',
      serialTracked: true,
    },
  });
  const snIssueFg = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-ISSUE-FG-${snIssueStamp}`,
      name: 'Smoke Serial Issue FG',
      unit: 'pcs',
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: snIssueComp.id,
      warehouseId: warehouse.id,
      quantity: 2,
      reason: 'smoke serial issue component',
      serialNumbers: [snIssueCompCode, `SN-ISSUE-C2-${snIssueStamp}`],
    },
  });
  const snIssueBom = await req('/boms', {
    method: 'POST',
    token,
    body: {
      code: `BOM-SN-ISSUE-${snIssueStamp}`,
      name: 'Smoke Serial Issue BOM',
      itemId: snIssueFg.id,
      outputQuantity: 1,
      isActive: true,
      lines: [{ componentItemId: snIssueComp.id, quantity: 1 }],
    },
  });
  const snIssueWoDraft = await req('/work-orders', {
    method: 'POST',
    token,
    body: {
      bomId: snIssueBom.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      notes: 'smoke serial wo issue',
    },
  });
  const snIssueWo = await submitAndApproveWorkOrder(token, snIssueWoDraft.id);
  const snIssueWoLineId = snIssueWo.lines?.[0]?.id;
  let snWoIssueMissingBlocked = false;
  try {
    await req(`/work-orders/${snIssueWo.id}/issue`, {
      method: 'POST',
      token,
      body: {
        lines: [{ workOrderLineId: snIssueWoLineId, quantity: 1 }],
      },
    });
  } catch (error) {
    snWoIssueMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-wo-issue-missing-codes-blocked',
    ok: snWoIssueMissingBlocked,
  });
  await req(`/work-orders/${snIssueWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: snIssueWoLineId,
          quantity: 1,
          serialNumbers: [snIssueCompCode],
        },
      ],
    },
  });
  const snIssueWoPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snIssueComp.id)}&code=${encodeURIComponent(snIssueCompCode)}`,
    { token },
  );
  results.push({
    step: 'serial-consume-on-wo-issue',
    ok:
      snIssueWoPage.items?.length === 1 &&
      snIssueWoPage.items[0]?.status === 'CONSUMED' &&
      snIssueWoPage.items[0]?.outboundSourceType === 'work_order' &&
      snIssueWoPage.items[0]?.outboundSourceId === snIssueWo.id,
    status: snIssueWoPage.items?.[0]?.status,
    outboundSourceType: snIssueWoPage.items?.[0]?.outboundSourceType,
  });
  const snIssueWoUnissued = await req(`/work-orders/${snIssueWo.id}/unissue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: snIssueWoLineId,
          quantity: 1,
          serialNumbers: [snIssueCompCode],
        },
      ],
    },
  });
  const snIssueWoUnissuePage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snIssueComp.id)}&code=${encodeURIComponent(snIssueCompCode)}`,
    { token },
  );
  results.push({
    step: 'serial-restore-on-wo-unissue',
    ok:
      snIssueWoUnissued.status === 'RELEASED' &&
      Number(snIssueWoUnissued.lines?.[0]?.issuedQuantity) === 0 &&
      snIssueWoUnissuePage.items?.length === 1 &&
      snIssueWoUnissuePage.items[0]?.status === 'AVAILABLE' &&
      snIssueWoUnissuePage.items[0]?.outboundSourceType == null &&
      snIssueWoUnissuePage.items[0]?.outboundSourceId == null,
    status: snIssueWoUnissued?.status,
    issuedQuantity: snIssueWoUnissued?.lines?.[0]?.issuedQuantity,
    serialStatus: snIssueWoUnissuePage.items?.[0]?.status,
  });
  await req(`/work-orders/${snIssueWo.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          workOrderLineId: snIssueWoLineId,
          quantity: 1,
          serialNumbers: [snIssueCompCode],
        },
      ],
    },
  });
  const snIssueWoCancelled = await req(`/work-orders/${snIssueWo.id}/cancel`, {
    method: 'POST',
    token,
  });
  const snIssueWoRestoredPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snIssueComp.id)}&code=${encodeURIComponent(snIssueCompCode)}`,
    { token },
  );
  results.push({
    step: 'serial-restore-on-wo-cancel',
    ok:
      snIssueWoCancelled.status === 'CANCELLED' &&
      snIssueWoRestoredPage.items?.length === 1 &&
      snIssueWoRestoredPage.items[0]?.status === 'AVAILABLE' &&
      snIssueWoRestoredPage.items[0]?.outboundSourceType == null &&
      snIssueWoRestoredPage.items[0]?.outboundSourceId == null,
    status: snIssueWoCancelled?.status,
    serialStatus: snIssueWoRestoredPage.items?.[0]?.status,
  });

  const snScoCompCode = `SN-ISSUE-C2-${snIssueStamp}`;
  const snScoDraft = await req('/subcontract-orders', {
    method: 'POST',
    token,
    body: {
      bomId: snIssueBom.id,
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      plannedQuantity: 1,
      processingUnitPrice: 1,
      notes: 'smoke serial sco issue',
    },
  });
  const snSco = await submitAndApproveSubcontractOrder(token, snScoDraft.id);
  const snScoLineId = snSco.lines?.[0]?.id;
  let snScoIssueMissingBlocked = false;
  try {
    await req(`/subcontract-orders/${snSco.id}/issue`, {
      method: 'POST',
      token,
      body: {
        lines: [{ subcontractOrderLineId: snScoLineId, quantity: 1 }],
      },
    });
  } catch (error) {
    snScoIssueMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-sco-issue-missing-codes-blocked',
    ok: snScoIssueMissingBlocked,
  });
  await req(`/subcontract-orders/${snSco.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          subcontractOrderLineId: snScoLineId,
          quantity: 1,
          serialNumbers: [snScoCompCode],
        },
      ],
    },
  });
  const snScoIssuePage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snIssueComp.id)}&code=${encodeURIComponent(snScoCompCode)}`,
    { token },
  );
  results.push({
    step: 'serial-consume-on-sco-issue',
    ok:
      snScoIssuePage.items?.length === 1 &&
      snScoIssuePage.items[0]?.status === 'CONSUMED' &&
      snScoIssuePage.items[0]?.outboundSourceType === 'subcontract_order' &&
      snScoIssuePage.items[0]?.outboundSourceId === snSco.id,
    status: snScoIssuePage.items?.[0]?.status,
    outboundSourceType: snScoIssuePage.items?.[0]?.outboundSourceType,
  });
  const snScoUnissued = await req(`/subcontract-orders/${snSco.id}/unissue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          subcontractOrderLineId: snScoLineId,
          quantity: 1,
          serialNumbers: [snScoCompCode],
        },
      ],
    },
  });
  const snScoUnissuePage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snIssueComp.id)}&code=${encodeURIComponent(snScoCompCode)}`,
    { token },
  );
  results.push({
    step: 'serial-restore-on-sco-unissue',
    ok:
      snScoUnissued.status === 'RELEASED' &&
      Number(snScoUnissued.lines?.[0]?.issuedQuantity) === 0 &&
      snScoUnissuePage.items?.length === 1 &&
      snScoUnissuePage.items[0]?.status === 'AVAILABLE' &&
      snScoUnissuePage.items[0]?.outboundSourceType == null &&
      snScoUnissuePage.items[0]?.outboundSourceId == null,
    status: snScoUnissued?.status,
    issuedQuantity: snScoUnissued?.lines?.[0]?.issuedQuantity,
    serialStatus: snScoUnissuePage.items?.[0]?.status,
  });
  await req(`/subcontract-orders/${snSco.id}/issue`, {
    method: 'POST',
    token,
    body: {
      lines: [
        {
          subcontractOrderLineId: snScoLineId,
          quantity: 1,
          serialNumbers: [snScoCompCode],
        },
      ],
    },
  });
  const snScoLinkedPoId = snSco.purchaseOrderId;
  const snScoCancelled = await req(`/subcontract-orders/${snSco.id}/cancel`, {
    method: 'POST',
    token,
  });
  const snScoRestoredPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snIssueComp.id)}&code=${encodeURIComponent(snScoCompCode)}`,
    { token },
  );
  const snScoLinkedPo = snScoLinkedPoId
    ? await req(`/purchase-orders/${snScoLinkedPoId}`, { token })
    : null;
  results.push({
    step: 'serial-restore-on-sco-cancel',
    ok:
      snScoCancelled.status === 'CANCELLED' &&
      Math.abs(Number(snScoCancelled.wipAmount)) < 0.0001 &&
      (snScoCancelled.lines ?? []).every((line) => Number(line.issuedQuantity) === 0) &&
      snScoRestoredPage.items?.length === 1 &&
      snScoRestoredPage.items[0]?.status === 'AVAILABLE' &&
      snScoRestoredPage.items[0]?.outboundSourceType == null &&
      // This serial fixture has no firm PO price, so WIP (and its cancel
      // journal) is zero; the dedicated cancel-issued-subcontract-reverses-wip
      // step covers the WIP reversal journal.
      Math.abs(Number(snScoCancelled.wipAmount)) < 0.0001 &&
      (!snScoLinkedPoId || snScoLinkedPo?.status === 'CANCELLED'),
    status: snScoCancelled?.status,
    serialStatus: snScoRestoredPage.items?.[0]?.status,
    linkedPoStatus: snScoLinkedPo?.status,
  });

  // --- Serial + QI fail consume ---
  const snQiCode = `SN-QI-${snStamp}`;
  const snQiItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-QI-${snStamp}`,
      name: 'Smoke Serial QI Item',
      unit: 'pcs',
      serialTracked: true,
      inspectionRequired: true,
    },
  });
  const snQiPoDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: snQiItem.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, snQiPoDraft.id);
  const snQiPo = await req(`/purchase-orders/${snQiPoDraft.id}`, { token });
  await req(`/purchase-orders/${snQiPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snQiPo.lines?.[0]?.id,
          quantity: 1,
          serialNumbers: [snQiCode],
        },
      ],
    },
  });
  const snQiList = await reqPaged(
    `/quality-inspections?status=PENDING&sourceType=purchase_order&sourceId=${encodeURIComponent(snQiPo.id)}`,
    { token },
  );
  const snQiRow = snQiList.items?.[0];
  const snQiFailed = await req(`/quality-inspections/${snQiRow.id}/fail`, {
    method: 'POST',
    token,
    body: {},
  });
  const snQiPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snQiItem.id)}&code=${encodeURIComponent(snQiCode)}`,
    { token },
  );
  results.push({
    step: 'serial-consume-on-qi-fail',
    ok:
      snQiFailed.status === 'FAILED' &&
      snQiPage.items?.[0]?.status === 'CONSUMED' &&
      snQiPage.items?.[0]?.outboundSourceType === 'quality_inspection' &&
      (snQiRow.serialNumbers ?? []).includes(snQiCode),
    status: snQiFailed?.status,
    serialStatus: snQiPage.items?.[0]?.status,
  });

  // --- Serial PR void / SR restore / stocktake ± ---
  const snRetItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-RET-${snStamp}`,
      name: 'Smoke Serial Return/Stocktake Item',
      unit: 'pcs',
      serialTracked: true,
    },
  });
  const snPrCode = `SN-PR-${snStamp}`;
  const snSrCode = `SN-SR-${snStamp}`;
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: snRetItem.id,
      warehouseId: warehouse.id,
      quantity: 2,
      reason: 'smoke serial return seed',
      serialNumbers: [snPrCode, snSrCode],
    },
  });

  const snPrDraft = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      reason: 'smoke serial purchase return',
      lines: [{ itemId: snRetItem.id, quantity: 1, unitPrice: 10 }],
    },
  });
  await submitAndApprovePurchaseReturn(token, snPrDraft.id);
  const snPr = await req(`/purchase-returns/${snPrDraft.id}`, { token });
  const snPrLineId = snPr.lines?.[0]?.id;

  let snPrMissingBlocked = false;
  try {
    await req(`/purchase-returns/${snPr.id}/return`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: snPrLineId, quantity: 1 }],
      },
    });
  } catch (error) {
    snPrMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-pr-missing-codes-blocked',
    ok: snPrMissingBlocked,
  });

  const snPrPosted = await req(`/purchase-returns/${snPr.id}/return`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snPrLineId,
          quantity: 1,
          serialNumbers: [snPrCode],
        },
      ],
    },
  });
  const snPrVoidedPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snPrCode)}`,
    { token },
  );
  results.push({
    step: 'serial-void-on-purchase-return',
    ok: snPrPosted.status === 'RETURNED' && (snPrVoidedPage.items?.length ?? 0) === 0,
    status: snPrPosted?.status,
    count: snPrVoidedPage.items?.length,
  });

  const snPrUnreturned = await req(`/purchase-returns/${snPr.id}/unreturn`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snPrLineId,
          quantity: 1,
          serialNumbers: [snPrCode],
        },
      ],
    },
  });
  const snPrReregisteredPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snPrCode)}`,
    { token },
  );
  results.push({
    step: 'serial-reregister-on-purchase-return-unreturn',
    ok:
      snPrUnreturned.status === 'SUBMITTED' &&
      snPrReregisteredPage.items?.[0]?.status === 'AVAILABLE' &&
      snPrReregisteredPage.items?.[0]?.warehouseId === warehouse.id,
    status: snPrUnreturned.status,
    serialStatus: snPrReregisteredPage.items?.[0]?.status,
  });
  // Re-void so later stock/serial assumptions stay consistent if any depend on absence.
  await req(`/purchase-returns/${snPr.id}/return`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snPrLineId,
          quantity: 1,
          serialNumbers: [snPrCode],
        },
      ],
    },
  });

  // Linked to a PO: unreturn must restore the original PO inbound provenance so
  // the PO can later unreceive the serial without a source mismatch.
  const snPoPrStamp = Date.now();
  const snPoPrItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-PO-PR-${snPoPrStamp}`,
      name: 'Smoke linked purchase return serial item',
      unit: 'pcs',
      serialTracked: true,
    },
  });
  const snPoPrCode = `SN-PO-PR-${snPoPrStamp}`;
  const snPoPrDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: snPoPrItem.id, quantity: 1, unitPrice: 10 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, snPoPrDraft.id);
  const snPoPr = await req(`/purchase-orders/${snPoPrDraft.id}`, { token });
  await req(`/purchase-orders/${snPoPr.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snPoPr.lines?.[0]?.id,
          quantity: 1,
          serialNumbers: [snPoPrCode],
        },
      ],
    },
  });
  const snPoPrReturnDraft = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      purchaseOrderId: snPoPr.id,
      reason: 'smoke linked serial purchase return',
      lines: [
        {
          itemId: snPoPrItem.id,
          quantity: 1,
          unitPrice: 10,
          purchaseOrderLineId: snPoPr.lines?.[0]?.id,
        },
      ],
    },
  });
  const snPoPrReturn = await submitAndApprovePurchaseReturn(token, snPoPrReturnDraft.id);
  const snPoPrReturnLineId = snPoPrReturn.lines?.[0]?.id;
  await req(`/purchase-returns/${snPoPrReturn.id}/return`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: snPoPrReturnLineId, quantity: 1, serialNumbers: [snPoPrCode] }],
    },
  });
  await req(`/purchase-returns/${snPoPrReturn.id}/unreturn`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: snPoPrReturnLineId, quantity: 1, serialNumbers: [snPoPrCode] }],
    },
  });
  const snPoPrAfterUnreturn = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snPoPrItem.id)}&code=${encodeURIComponent(snPoPrCode)}`,
    { token },
  );
  const snPoPrRestored = snPoPrAfterUnreturn.items?.[0];
  const snPoPrPoUnreceived = await req(`/purchase-orders/${snPoPr.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snPoPr.lines?.[0]?.id,
          quantity: 1,
          serialNumbers: [snPoPrCode],
        },
      ],
    },
  });
  const snPoPrAfterPoUnreceive = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snPoPrItem.id)}&code=${encodeURIComponent(snPoPrCode)}`,
    { token },
  );
  results.push({
    step: 'serial-purchase-return-unreturn-preserves-po-provenance',
    ok:
      snPoPrRestored?.inboundSourceType === 'purchase_order' &&
      snPoPrRestored?.inboundSourceId === snPoPr.id &&
      snPoPrRestored?.inboundSourceLineId === snPoPr.lines?.[0]?.id &&
      snPoPrPoUnreceived.status === 'SUBMITTED' &&
      (snPoPrAfterPoUnreceive.items?.length ?? 0) === 0,
    inboundSourceType: snPoPrRestored?.inboundSourceType,
    inboundSourceId: snPoPrRestored?.inboundSourceId,
    poStatusAfterUnreceive: snPoPrPoUnreceived.status,
    remainingSerialCount: snPoPrAfterPoUnreceive.items?.length,
  });

  const snSrSoDraft = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: snRetItem.id, quantity: 1, unitPrice: 12 }],
    },
  });
  await submitAndApproveSalesOrder(token, snSrSoDraft.id, warehouse.id);
  const snSrSo = await req(`/sales-orders/${snSrSoDraft.id}`, { token });
  const snSrSoLineId = snSrSo.lines?.[0]?.id;
  await req(`/sales-orders/${snSrSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snSrSoLineId,
          quantity: 1,
          serialNumbers: [snSrCode],
        },
      ],
    },
  });

  const snSrDraft = await req('/sales-returns', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      salesOrderId: snSrSo.id,
      reason: 'smoke serial sales return',
      lines: [
        {
          itemId: snRetItem.id,
          quantity: 1,
          unitPrice: 12,
          salesOrderLineId: snSrSoLineId,
        },
      ],
    },
  });
  await submitAndApproveSalesReturn(token, snSrDraft.id, warehouse.id);
  const snSr = await req(`/sales-returns/${snSrDraft.id}`, { token });
  const snSrLineId = snSr.lines?.[0]?.id;

  let snSrMissingBlocked = false;
  try {
    await req(`/sales-returns/${snSr.id}/receive`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: snSrLineId, quantity: 1 }],
      },
    });
  } catch (error) {
    snSrMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-sr-missing-codes-blocked',
    ok: snSrMissingBlocked,
  });

  const snSrReceived = await req(`/sales-returns/${snSr.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snSrLineId,
          quantity: 1,
          serialNumbers: [snSrCode],
        },
      ],
    },
  });
  const snSrRestoredPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snSrCode)}`,
    { token },
  );
  results.push({
    step: 'serial-restore-on-sales-return',
    ok: snSrReceived.status === 'RECEIVED' && snSrRestoredPage.items?.[0]?.status === 'AVAILABLE',
    status: snSrReceived?.status,
    serialStatus: snSrRestoredPage.items?.[0]?.status,
  });

  const snSrUnreceived = await req(`/sales-returns/${snSr.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snSrLineId,
          quantity: 1,
          serialNumbers: [snSrCode],
        },
      ],
    },
  });
  const snSrReconsumedPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snSrCode)}`,
    { token },
  );
  results.push({
    step: 'serial-reconsume-on-sales-return-unreceive',
    ok:
      snSrUnreceived.status === 'CONFIRMED' &&
      snSrUnreceived.warehouseId === warehouse.id &&
      snSrReconsumedPage.items?.[0]?.status === 'CONSUMED',
    status: snSrUnreceived.status,
    serialStatus: snSrReconsumedPage.items?.[0]?.status,
  });
  await req(`/sales-returns/${snSr.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: snSrLineId,
          quantity: 1,
          serialNumbers: [snSrCode],
        },
      ],
    },
  });

  const snStkPlusCode = `SN-STK-P-${snStamp}`;
  let snStkMissingBlocked = false;
  try {
    await req('/stocktakes', {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        reason: 'smoke serial stocktake missing',
        lines: [{ itemId: snRetItem.id, countedQuantity: 2 }],
      },
    });
  } catch (error) {
    snStkMissingBlocked = error.status === 400;
  }
  results.push({
    step: 'serial-stocktake-missing-codes-blocked',
    ok: snStkMissingBlocked,
  });

  // After SR restore on-hand is 1 (snSrCode). Counted 2 → +1 register.
  const snStkPlus = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke serial stocktake plus',
      lines: [
        {
          itemId: snRetItem.id,
          countedQuantity: 2,
          serialNumbers: [snStkPlusCode],
        },
      ],
    },
  });
  await req(`/stocktakes/${snStkPlus.id}/submit`, { method: 'POST', token });
  const snStkPlusPosted = await req(`/stocktakes/${snStkPlus.id}/post`, {
    method: 'POST',
    token,
  });
  const snStkPlusPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snStkPlusCode)}`,
    { token },
  );
  results.push({
    step: 'serial-register-on-stocktake-plus',
    ok:
      snStkPlusPosted.status === 'POSTED' &&
      snStkPlusPage.items?.[0]?.status === 'AVAILABLE' &&
      snStkPlusPage.items?.[0]?.inboundSourceType === 'stocktake',
    status: snStkPlusPosted?.status,
    inboundSourceType: snStkPlusPage.items?.[0]?.inboundSourceType,
  });

  // Counted 1 → −1 consume snStkPlusCode (leave snSrCode AVAILABLE).
  const snStkMinus = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke serial stocktake minus',
      lines: [
        {
          itemId: snRetItem.id,
          countedQuantity: 1,
          serialNumbers: [snStkPlusCode],
        },
      ],
    },
  });
  await req(`/stocktakes/${snStkMinus.id}/submit`, { method: 'POST', token });
  const snStkMinusPosted = await req(`/stocktakes/${snStkMinus.id}/post`, {
    method: 'POST',
    token,
  });
  const snStkMinusPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snStkPlusCode)}`,
    { token },
  );
  results.push({
    step: 'serial-consume-on-stocktake-minus',
    ok:
      snStkMinusPosted.status === 'POSTED' &&
      snStkMinusPage.items?.[0]?.status === 'CONSUMED' &&
      snStkMinusPage.items?.[0]?.outboundSourceType === 'stocktake',
    status: snStkMinusPosted?.status,
    outboundSourceType: snStkMinusPage.items?.[0]?.outboundSourceType,
  });

  // Unpost minus first (restore CONSUMED), then plus (void AVAILABLE).
  const snStkMinusUnposted = await req(`/stocktakes/${snStkMinus.id}/unpost`, {
    method: 'POST',
    token,
  });
  const snStkMinusRestoredPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snStkPlusCode)}`,
    { token },
  );
  results.push({
    step: 'serial-restore-on-stocktake-unpost-minus',
    ok:
      snStkMinusUnposted.status === 'COUNTED' &&
      snStkMinusRestoredPage.items?.[0]?.status === 'AVAILABLE',
    status: snStkMinusUnposted.status,
    serialStatus: snStkMinusRestoredPage.items?.[0]?.status,
  });

  const snStkPlusUnposted = await req(`/stocktakes/${snStkPlus.id}/unpost`, {
    method: 'POST',
    token,
  });
  const snStkPlusVoidedPage = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRetItem.id)}&code=${encodeURIComponent(snStkPlusCode)}`,
    { token },
  );
  results.push({
    step: 'serial-void-on-stocktake-unpost-plus',
    ok:
      snStkPlusUnposted.status === 'COUNTED' &&
      (snStkPlusVoidedPage.items?.length ?? 0) === 0,
    status: snStkPlusUnposted.status,
    count: snStkPlusVoidedPage.items?.length,
  });

  // Restore prior serial stocktake effects for any later assumptions.
  await req(`/stocktakes/${snStkPlus.id}/post`, { method: 'POST', token });
  await req(`/stocktakes/${snStkMinus.id}/post`, { method: 'POST', token });

  const lotsAfterReceive = await req(`/lots?itemId=${encodeURIComponent(item.id)}`, {
    token,
  });
  const ensuredLot = Array.isArray(lotsAfterReceive)
    ? lotsAfterReceive.find((row) => row.code === 'LOT-SMOKE')
    : null;
  results.push({
    step: 'lot-master-ensured-on-receive',
    ok: Boolean(ensuredLot?.id) && ensuredLot.status === 'ACTIVE',
    lotId: ensuredLot?.id,
    status: ensuredLot?.status,
  });

  const closedLot = await req('/lots', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      code: `LOT-CLOSED-${Date.now()}`,
      status: 'CLOSED',
      notes: 'smoke closed lot',
    },
  });
  results.push({
    step: 'create-closed-lot-master',
    ok: closedLot.status === 'CLOSED' && closedLot.itemId === item.id,
    status: closedLot.status,
  });

  let closedLotInboundBlocked = false;
  let closedLotInboundMessage = '';
  try {
    await req('/stock-adjustments', {
      method: 'POST',
      token,
      body: {
        itemId: item.id,
        warehouseId: warehouse.id,
        binId: mainDefaultBin.id,
        lotCode: closedLot.code,
        quantity: 1,
        reason: 'smoke closed lot inbound',
      },
    });
  } catch (error) {
    closedLotInboundBlocked = error.status === 400;
    closedLotInboundMessage = apiErrorMessage(error);
  }
  results.push({
    step: 'closed-lot-inbound-blocked',
    ok: closedLotInboundBlocked && /CLOSED|blockedCannotMove/i.test(closedLotInboundMessage),
    message: closedLotInboundMessage,
  });

  const expiredLot = await req('/lots', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      code: `EXPIRED-LOT-${Date.now()}`,
      status: 'ACTIVE',
      expiryDate: '2000-01-01',
    },
  });
  let expiredLotInboundBlocked = false;
  let expiredLotInboundMessage = '';
  try {
    await req('/stock-adjustments', {
      method: 'POST',
      token,
      body: {
        itemId: item.id,
        warehouseId: warehouse.id,
        binId: mainDefaultBin.id,
        lotCode: expiredLot.code,
        quantity: 1,
        reason: 'smoke expired lot inbound',
      },
    });
  } catch (error) {
    expiredLotInboundBlocked = error.status === 400;
    expiredLotInboundMessage = apiErrorMessage(error);
  }
  results.push({
    step: 'expired-date-lot-inbound-blocked',
    ok: expiredLotInboundBlocked && /expired|有效期/i.test(expiredLotInboundMessage),
    message: expiredLotInboundMessage,
  });

  let deleteLotWithStockBlocked = false;
  let deleteLotMessage = '';
  if (ensuredLot?.id) {
    try {
      await req(`/lots/${ensuredLot.id}`, { method: 'DELETE', token });
    } catch (error) {
      deleteLotWithStockBlocked = error.status === 400;
      deleteLotMessage = apiErrorMessage(error);
    }
  }
  results.push({
    step: 'delete-lot-with-stock-blocked',
    ok:
      Boolean(ensuredLot?.id) &&
      deleteLotWithStockBlocked &&
      /stock|reservation|库存|预留/i.test(deleteLotMessage),
    message: deleteLotMessage,
  });

  // Decoy lot: unreceive without slice must reverse LOT-SMOKE history, not FIFO this lot.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-OTHER',
      quantity: 7,
      reason: 'smoke decoy lot for unreceive reverse',
    },
  });

  let receiveWrongWarehouseBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/receive`, {
      method: 'POST',
      token,
      body: { warehouseId: secondary.id },
    });
  } catch (error) {
    receiveWrongWarehouseBlocked = error.status === 400;
  }
  results.push({
    step: 'receive-po-wrong-warehouse-blocked',
    ok: receiveWrongWarehouseBlocked && received.warehouseId === warehouse.id,
  });

  let unreceiveWrongWarehouseBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: secondary.id },
    });
  } catch (error) {
    unreceiveWrongWarehouseBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-po-wrong-warehouse-blocked',
    ok: unreceiveWrongWarehouseBlocked,
  });

  const poLineId = received.lines?.[0]?.id;
  const partialUnreceive = await req(`/purchase-orders/${po.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: poLineId, quantity: 4 }],
    },
  });
  const stockAfterPartialUnreceive = await req('/stock-levels', { token });
  const qtyAfterPartialUnreceive = sumStockQty(stockAfterPartialUnreceive, item.id, warehouse.id);
  const lotSmokeAfterPartial = stockAfterPartialUnreceive.find(
    (row) =>
      row.itemId === item.id && row.warehouseId === warehouse.id && row.lotCode === 'LOT-SMOKE',
  );
  const lotOtherAfterPartial = stockAfterPartialUnreceive.find(
    (row) =>
      row.itemId === item.id && row.warehouseId === warehouse.id && row.lotCode === 'LOT-OTHER',
  );
  results.push({
    step: 'unreceive-po-partial',
    ok:
      partialUnreceive.status === 'PARTIALLY_RECEIVED' &&
      Number(partialUnreceive.lines?.[0]?.receivedQuantity) === 6 &&
      qtyAfterPartialUnreceive === 13 &&
      Number(lotSmokeAfterPartial?.quantity) === 6 &&
      Number(lotOtherAfterPartial?.quantity) === 7,
    status: partialUnreceive.status,
    quantity: qtyAfterPartialUnreceive,
    lotSmoke: lotSmokeAfterPartial?.quantity,
    lotOther: lotOtherAfterPartial?.quantity,
  });
  results.push({
    step: 'unreceive-po-preserves-other-lot',
    ok:
      Number(lotSmokeAfterPartial?.quantity) === 6 && Number(lotOtherAfterPartial?.quantity) === 7,
  });

  let unreceiveOverBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/unreceive`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: poLineId, quantity: 99 }],
      },
    });
  } catch (error) {
    unreceiveOverBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-po-over-blocked',
    ok: unreceiveOverBlocked,
  });

  const fullUnreceive = await req(`/purchase-orders/${po.id}/unreceive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterFullUnreceive = await req('/stock-levels', { token });
  const qtyAfterFullUnreceive = sumStockQty(stockAfterFullUnreceive, item.id, warehouse.id);
  const lotOtherAfterFullUnreceive = stockAfterFullUnreceive.find(
    (row) =>
      row.itemId === item.id && row.warehouseId === warehouse.id && row.lotCode === 'LOT-OTHER',
  );
  results.push({
    step: 'unreceive-po-full',
    ok:
      fullUnreceive.status === 'SUBMITTED' &&
      Number(fullUnreceive.lines?.[0]?.receivedQuantity) === 0 &&
      qtyAfterFullUnreceive === 7 &&
      Number(lotOtherAfterFullUnreceive?.quantity) === 7,
    status: fullUnreceive.status,
  });

  // Clear decoy lot so later smoke stock totals stay PO-driven.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-OTHER',
      quantity: -7,
      reason: 'smoke clear decoy lot after unreceive reverse check',
    },
  });

  let unreceiveSubmittedBlocked = false;
  try {
    await req(`/purchase-orders/${po.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unreceiveSubmittedBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-submitted-blocked',
    ok: unreceiveSubmittedBlocked,
  });

  const rereceived = await req(`/purchase-orders/${po.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-SMOKE',
    },
  });
  results.push({
    step: 'rereceive-po-after-unreceive',
    ok: rereceived.status === 'RECEIVED' && Number(rereceived.lines?.[0]?.receivedQuantity) === 10,
    status: rereceived.status,
  });

  const poReceivedBeforePr = Number(rereceived.lines?.[0]?.receivedQuantity);
  const stockBeforePr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforePr = sumStockQty(stockBeforePr, item.id, warehouse.id);

  const poLineUnitPrice = Number(rereceived.lines?.[0]?.unitPrice);
  const purchaseReturn = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      purchaseOrderId: po.id,
      reason: 'smoke vendor return',
      lines: [
        {
          itemId: item.id,
          quantity: 3,
          unitPrice: 999,
          purchaseOrderLineId: rereceived.lines?.[0]?.id,
        },
      ],
    },
  });
  results.push({
    step: 'create-purchase-return',
    ok:
      purchaseReturn.status === 'DRAFT' &&
      purchaseReturn.purchaseOrderId === po.id &&
      Number(purchaseReturn.lines?.[0]?.unitPrice) === poLineUnitPrice,
    status: purchaseReturn.status,
    unitPrice: purchaseReturn.lines?.[0]?.unitPrice,
    sourceUnitPrice: poLineUnitPrice,
  });

  let linkedPrOverQtyBlocked = false;
  try {
    await req('/purchase-returns', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        purchaseOrderId: po.id,
        lines: [
          {
            itemId: item.id,
            quantity: poReceivedBeforePr - 3 + 1,
            unitPrice: 1,
            purchaseOrderLineId: rereceived.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedPrOverQtyBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-purchase-return-cumulative-qty-blocked',
    ok: linkedPrOverQtyBlocked,
  });

  let linkedPrDupLinesBlocked = false;
  try {
    await req('/purchase-returns', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        purchaseOrderId: po.id,
        lines: [
          {
            itemId: item.id,
            quantity: 4,
            unitPrice: 1,
            purchaseOrderLineId: rereceived.lines?.[0]?.id,
          },
          {
            itemId: item.id,
            quantity: 4,
            unitPrice: 1,
            purchaseOrderLineId: rereceived.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedPrDupLinesBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-purchase-return-duplicate-source-lines-blocked',
    ok: linkedPrDupLinesBlocked,
  });

  const submittedPr = await submitAndApprovePurchaseReturn(token, purchaseReturn.id);
  results.push({
    step: 'submit-purchase-return',
    ok: submittedPr.status === 'SUBMITTED',
    status: submittedPr.status,
  });

  const partialPr = await req(`/purchase-returns/${purchaseReturn.id}/return`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: purchaseReturn.lines[0].id, quantity: 1 }],
    },
  });
  const stockAfterPartialPr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const movementsAfterPr = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const prMovement = movementsAfterPr.items.find(
    (row) =>
      row.referenceType === 'purchase_return' &&
      row.referenceId === purchaseReturn.id &&
      row.type === 'OUTBOUND',
  );
  const poAfterPartialPr = await req(`/purchase-orders/${po.id}`, { token });
  results.push({
    step: 'post-purchase-return-partial',
    ok:
      partialPr.status === 'PARTIALLY_RETURNED' &&
      Number(partialPr.lines?.[0]?.returnedQuantity) === 1 &&
      sumStockQty(stockAfterPartialPr, item.id, warehouse.id) === onHandBeforePr - 1 &&
      Boolean(prMovement) &&
      Number(poAfterPartialPr.lines?.[0]?.receivedQuantity) === poReceivedBeforePr &&
      poAfterPartialPr.status === 'RECEIVED',
    status: partialPr.status,
    quantity: sumStockQty(stockAfterPartialPr, item.id, warehouse.id),
    poReceived: poAfterPartialPr.lines?.[0]?.receivedQuantity,
  });

  let overReturnBlocked = false;
  try {
    await req(`/purchase-returns/${purchaseReturn.id}/return`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: purchaseReturn.lines[0].id, quantity: 99 }],
      },
    });
  } catch (error) {
    overReturnBlocked = error.status === 400;
  }
  results.push({
    step: 'post-purchase-return-over-blocked',
    ok: overReturnBlocked,
  });

  let cancelPostedPrBlocked = false;
  try {
    await req(`/purchase-returns/${purchaseReturn.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelPostedPrBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-posted-purchase-return-blocked',
    ok: cancelPostedPrBlocked,
  });

  const completePr = await req(`/purchase-returns/${purchaseReturn.id}/return`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'post-purchase-return-complete',
    ok: completePr.status === 'RETURNED' && Number(completePr.lines?.[0]?.returnedQuantity) === 3,
    status: completePr.status,
  });

  const stockAfterCompletePr = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const draftDnForUnreturn = await req('/purchase-debit-notes', {
    method: 'POST',
    token,
    body: { purchaseReturnId: purchaseReturn.id, notes: 'smoke DN blocks unreturn' },
  });
  let unreturnWithDnBlocked = false;
  try {
    await req(`/purchase-returns/${purchaseReturn.id}/unreturn`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unreturnWithDnBlocked = error.status === 400;
  }
  await req(`/purchase-debit-notes/${draftDnForUnreturn.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'unreturn-purchase-return-blocked-by-debit-note',
    ok: unreturnWithDnBlocked,
  });

  const prLineId = completePr.lines?.[0]?.id ?? purchaseReturn.lines[0].id;
  const unreturnPartialPr = await req(`/purchase-returns/${purchaseReturn.id}/unreturn`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: prLineId, quantity: 1 }],
    },
  });
  results.push({
    step: 'unreturn-purchase-return-partial',
    ok:
      unreturnPartialPr.status === 'PARTIALLY_RETURNED' &&
      Number(unreturnPartialPr.lines?.[0]?.returnedQuantity) === 2,
    status: unreturnPartialPr.status,
    returned: unreturnPartialPr.lines?.[0]?.returnedQuantity,
  });

  const unreturnAllPr = await req(`/purchase-returns/${purchaseReturn.id}/unreturn`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterUnreturnPr = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const poAfterUnreturnPr = await req(`/purchase-orders/${po.id}`, { token });
  results.push({
    step: 'unreturn-purchase-return-all',
    ok:
      unreturnAllPr.status === 'SUBMITTED' &&
      Number(unreturnAllPr.lines?.[0]?.returnedQuantity) === 0 &&
      unreturnAllPr.warehouseId == null &&
      stockAfterUnreturnPr === stockAfterCompletePr + 3 &&
      Number(poAfterUnreturnPr.lines?.[0]?.receivedQuantity) === poReceivedBeforePr,
    status: unreturnAllPr.status,
    stock: stockAfterUnreturnPr,
    poReceived: poAfterUnreturnPr.lines?.[0]?.receivedQuantity,
  });

  // Re-post so later debit-note smoke still has a RETURNED source.
  await req(`/purchase-returns/${purchaseReturn.id}/return`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });

  const standalonePr = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      reason: 'standalone',
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await submitAndApprovePurchaseReturn(token, standalonePr.id);
  const postedStandalonePr = await req(`/purchase-returns/${standalonePr.id}/return`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'standalone-purchase-return',
    ok: postedStandalonePr.status === 'RETURNED' && !postedStandalonePr.purchaseOrderId,
    status: postedStandalonePr.status,
  });

  let prInsufficientBlocked = false;
  try {
    const hugePr = await req('/purchase-returns', {
      method: 'POST',
      token,
      body: {
        vendorId: vendor.id,
        lines: [{ itemId: item.id, quantity: 99999, unitPrice: 1 }],
      },
    });
    await submitAndApprovePurchaseReturn(token, hugePr.id);
    await req(`/purchase-returns/${hugePr.id}/return`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    prInsufficientBlocked = error.status === 409;
  }
  results.push({
    step: 'purchase-return-insufficient-stock',
    ok: prInsufficientBlocked,
  });

  let deleteItemWithStockBlocked = false;
  try {
    await req(`/items/${item.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteItemWithStockBlocked = error.status === 400;
  }
  let deleteWarehouseWithStockBlocked = false;
  try {
    await req(`/warehouses/${warehouse.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteWarehouseWithStockBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-master-with-stock-blocked',
    ok: deleteItemWithStockBlocked && deleteWarehouseWithStockBlocked,
  });

  let adjustMissingReasonBlocked = false;
  try {
    await req('/stock-adjustments', {
      method: 'POST',
      token,
      body: { itemId: item.id, warehouseId: warehouse.id, quantity: 1 },
    });
  } catch (error) {
    adjustMissingReasonBlocked = error.status === 400;
  }
  results.push({
    step: 'stock-adjust-missing-reason-blocked',
    ok: adjustMissingReasonBlocked,
  });

  const stockBeforeAdjust = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeAdjust = sumStockQty(stockBeforeAdjust, item.id, warehouse.id);

  // Credit limit must count uninvoiced CONFIRMED SO exposure (needs stock to reserve).
  // Use a dedicated customer so unrelated open SOs from this long smoke flow
  // cannot change the available credit headroom.
  const creditCustomer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `SMOKE-CREDIT-${Date.now()}`,
      name: 'Smoke Credit Customer',
    },
  });
  await req(`/customers/${creditCustomer.id}`, {
    method: 'PUT',
    token,
    body: { creditLimit: 40 },
  });
  const soCreditOpenA = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: creditCustomer.id,
      lines: [{ itemId: item.id, quantity: 2, unitPrice: 19.5 }],
    },
  });
  const confirmedCreditOpenA = await submitAndApproveSalesOrder(
    token,
    soCreditOpenA.id,
    warehouse.id,
  );
  results.push({
    step: 'confirm-so-under-credit-for-open-exposure',
    ok: confirmedCreditOpenA.status === 'CONFIRMED',
    status: confirmedCreditOpenA.status,
  });
  const soCreditOpenB = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: creditCustomer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 19.5 }],
    },
  });
  let openSoCreditBlocked = false;
  let openSoCreditMessage = '';
  try {
    await req(`/sales-orders/${soCreditOpenB.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', soCreditOpenB.id);
  } catch (error) {
    openSoCreditBlocked = error.status === 400;
    openSoCreditMessage = apiErrorMessage(error);
  }
  results.push({
    step: 'confirm-so-credit-open-so-exposure-blocked',
    ok:
      openSoCreditBlocked &&
      /credit limit|信用额度/i.test(openSoCreditMessage) &&
      /open SO|未结销售单/i.test(openSoCreditMessage),
    message: openSoCreditMessage,
  });
  await req(`/sales-orders/${soCreditOpenA.id}/cancel`, { method: 'POST', token });
  await req(`/sales-orders/${soCreditOpenB.id}/cancel`, { method: 'POST', token });
  await req(`/customers/${creditCustomer.id}`, {
    method: 'PUT',
    token,
    body: { creditLimit: null },
  });

  const adjustReason = 'smoke cycle count';
  const adjusted = await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: mainDefaultBin.id,
      lotCode: 'LOT-SMOKE',
      quantity: 5,
      reason: adjustReason,
    },
  });
  const stockAfterAdjust = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const qtyAfterAdjust = sumStockQty(stockAfterAdjust, item.id, warehouse.id);
  results.push({
    step: 'stock-adjust-plus',
    ok:
      Number(adjusted.quantity) ===
        Number(
          stockBeforeAdjust.find(
            (row) => row.binId === mainDefaultBin.id && row.lotCode === 'LOT-SMOKE',
          )?.quantity ?? 0,
        ) +
          5 && qtyAfterAdjust === onHandBeforeAdjust + 5,
    quantity: qtyAfterAdjust,
  });

  const levelsFiltered = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'stock-levels-filter-item-warehouse',
    ok:
      Array.isArray(levelsFiltered) &&
      levelsFiltered.length >= 1 &&
      levelsFiltered.every((row) => row.itemId === item.id && row.warehouseId === warehouse.id) &&
      sumStockQty(levelsFiltered, item.id, warehouse.id) === onHandBeforeAdjust + 5,
    quantity: sumStockQty(levelsFiltered, item.id, warehouse.id),
  });

  const movementsPaged = await reqPaged('/stock-movements?page=1&pageSize=20', { token });
  const movements = movementsPaged.items;
  const hasInbound = movements.some((row) => row.itemId === item.id && row.type === 'INBOUND');
  const adjustmentRow = movements.find(
    (row) =>
      row.itemId === item.id && row.warehouseId === warehouse.id && row.type === 'ADJUSTMENT',
  );
  results.push({
    step: 'stock-movements-after-receive-adjust',
    ok:
      Array.isArray(movements) &&
      hasInbound &&
      Boolean(adjustmentRow) &&
      adjustmentRow?.reason === adjustReason &&
      Boolean(movementsPaged.meta?.total >= 2),
    hasInbound,
    hasAdjustment: Boolean(adjustmentRow),
    reason: adjustmentRow?.reason,
    count: Array.isArray(movements) ? movements.length : 0,
    total: movementsPaged.meta?.total,
  });

  const inboundFiltered = await reqPaged(
    `/stock-movements?type=INBOUND&itemId=${encodeURIComponent(item.id)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'stock-movements-filter-inbound',
    ok:
      inboundFiltered.items.length > 0 &&
      inboundFiltered.items.every((row) => row.type === 'INBOUND' && row.itemId === item.id),
    count: inboundFiltered.items.length,
  });

  let invalidMovementTypeBlocked = false;
  try {
    await req('/stock-movements?type=NOT_A_TYPE', { token });
  } catch (error) {
    invalidMovementTypeBlocked = error.status === 400;
  }
  results.push({
    step: 'stock-movements-invalid-type-blocked',
    ok: invalidMovementTypeBlocked,
  });

  const stockBeforeStk = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeStk = sumStockQty(stockBeforeStk, item.id, warehouse.id);
  const lotSliceBeforeStk = findSlice(
    stockBeforeStk,
    item.id,
    warehouse.id,
    mainDefaultBin.id,
    'LOT-SMOKE',
  );
  const lotSliceQtyBeforeStk = Number(lotSliceBeforeStk?.quantity ?? 0);
  const stocktakePlus = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke stocktake plus',
      lines: [
        {
          itemId: item.id,
          binId: mainDefaultBin.id,
          lotCode: 'LOT-SMOKE',
          countedQuantity: lotSliceQtyBeforeStk + 2,
        },
      ],
    },
  });
  results.push({
    step: 'create-stocktake',
    ok:
      stocktakePlus.status === 'DRAFT' &&
      Number(stocktakePlus.lines?.[0]?.systemQuantity) === lotSliceQtyBeforeStk &&
      Number(stocktakePlus.lines?.[0]?.variance) === 2,
    status: stocktakePlus.status,
  });
  const submittedStk = await req(`/stocktakes/${stocktakePlus.id}/submit`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'submit-stocktake',
    ok: submittedStk.status === 'COUNTED',
    status: submittedStk.status,
  });
  const postedStk = await req(`/stocktakes/${stocktakePlus.id}/post`, {
    method: 'POST',
    token,
  });
  const stockAfterStkPlus = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const stkMovements = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const stkMovement = stkMovements.items.find(
    (row) =>
      row.referenceType === 'stocktake' &&
      row.referenceId === stocktakePlus.id &&
      row.type === 'ADJUSTMENT',
  );
  results.push({
    step: 'post-stocktake-plus',
    ok:
      postedStk.status === 'POSTED' &&
      sumStockQty(stockAfterStkPlus, item.id, warehouse.id) === onHandBeforeStk + 2 &&
      Boolean(stkMovement) &&
      stkMovement?.reason === 'smoke stocktake plus',
    status: postedStk.status,
    quantity: sumStockQty(stockAfterStkPlus, item.id, warehouse.id),
  });

  let cancelPostedStkBlocked = false;
  try {
    await req(`/stocktakes/${stocktakePlus.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelPostedStkBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-posted-stocktake-blocked',
    ok: cancelPostedStkBlocked,
  });

  const unpostedStk = await req(`/stocktakes/${stocktakePlus.id}/unpost`, {
    method: 'POST',
    token,
  });
  const stockAfterUnpostStk = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'unpost-stocktake-plus',
    ok:
      unpostedStk.status === 'COUNTED' &&
      unpostedStk.postedAt == null &&
      sumStockQty(stockAfterUnpostStk, item.id, warehouse.id) === onHandBeforeStk,
    status: unpostedStk.status,
    quantity: sumStockQty(stockAfterUnpostStk, item.id, warehouse.id),
  });

  let unpostTwiceBlocked = false;
  try {
    await req(`/stocktakes/${stocktakePlus.id}/unpost`, { method: 'POST', token });
  } catch (error) {
    unpostTwiceBlocked = error.status === 400;
  }
  results.push({
    step: 'unpost-stocktake-twice-blocked',
    ok: unpostTwiceBlocked,
  });

  // Re-post so later zero-variance / minus stocktakes keep the +2 on hand.
  const repostedStk = await req(`/stocktakes/${stocktakePlus.id}/post`, {
    method: 'POST',
    token,
  });
  const stockAfterRepostStk = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'repost-stocktake-after-unpost',
    ok:
      repostedStk.status === 'POSTED' &&
      sumStockQty(stockAfterRepostStk, item.id, warehouse.id) === onHandBeforeStk + 2,
    status: repostedStk.status,
  });

  const onHandBeforeZeroStk = sumStockQty(stockAfterRepostStk, item.id, warehouse.id);
  const lotSliceAfterPlus = findSlice(
    stockAfterRepostStk,
    item.id,
    warehouse.id,
    mainDefaultBin.id,
    'LOT-SMOKE',
  );
  const stkMovementsAfterRepost = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const movementsBeforeZero =
    stkMovementsAfterRepost.meta?.total ?? stkMovementsAfterRepost.items.length;
  const stocktakeZero = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke stocktake zero',
      lines: [
        {
          itemId: item.id,
          binId: mainDefaultBin.id,
          lotCode: 'LOT-SMOKE',
          countedQuantity: Number(lotSliceAfterPlus?.quantity ?? onHandBeforeZeroStk),
        },
      ],
    },
  });
  await req(`/stocktakes/${stocktakeZero.id}/submit`, { method: 'POST', token });
  const postedZero = await req(`/stocktakes/${stocktakeZero.id}/post`, {
    method: 'POST',
    token,
  });
  const movementsAfterZero = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const zeroStkMovement = movementsAfterZero.items.find(
    (row) => row.referenceType === 'stocktake' && row.referenceId === stocktakeZero.id,
  );
  results.push({
    step: 'post-stocktake-zero-variance',
    ok:
      postedZero.status === 'POSTED' &&
      !zeroStkMovement &&
      Number(movementsAfterZero.meta?.total ?? movementsAfterZero.items.length) ===
        Number(movementsBeforeZero),
    status: postedZero.status,
  });

  const levelsBeforeTransfer = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeTransfer = sumStockQty(levelsBeforeTransfer, item.id, warehouse.id);
  const secondaryLevelsBeforeTransfer = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
    { token },
  );
  const secondaryBeforeTransfer = sumStockQty(secondaryLevelsBeforeTransfer, item.id, secondary.id);

  const trfDraftCancel = await req('/stock-transfer-orders', {
    method: 'POST',
    token,
    body: {
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      reason: 'smoke cancel draft',
      lines: [{ itemId: item.id, quantity: 1 }],
    },
  });
  const cancelledTrf = await req(`/stock-transfer-orders/${trfDraftCancel.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'stock-transfer-order-cancel-draft',
    ok:
      trfDraftCancel.status === 'DRAFT' &&
      String(trfDraftCancel.number).startsWith('TRF-') &&
      cancelledTrf.status === 'CANCELLED',
    status: cancelledTrf.status,
  });

  const trf = await req('/stock-transfer-orders', {
    method: 'POST',
    token,
    body: {
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      reason: 'smoke two-step transfer',
      lines: [{ itemId: item.id, quantity: 4 }],
    },
  });
  results.push({
    step: 'create-stock-transfer-order',
    ok: trf.status === 'DRAFT' && trf.lines?.length === 1,
    status: trf.status,
    number: trf.number,
  });

  let issueBeforeApproveBlocked = false;
  try {
    await req(`/stock-transfer-orders/${trf.id}/issue`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    issueBeforeApproveBlocked = error.status === 400;
  }
  results.push({
    step: 'issue-transfer-before-approve-blocked',
    ok: issueBeforeApproveBlocked,
  });

  const issuedTrf = await submitAndApproveStockTransfer(token, trf.id);
  const afterIssueFrom = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const afterIssueTo = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  const issueMovements = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const issueOut = issueMovements.items.find(
    (row) =>
      row.referenceType === 'stock_transfer' &&
      row.referenceId === trf.id &&
      row.type === 'TRANSFER' &&
      row.warehouseId === warehouse.id &&
      Number(row.quantity) === 4,
  );
  const warehousesAfterIssue = await req('/warehouses', { token });
  const transitWh = (Array.isArray(warehousesAfterIssue) ? warehousesAfterIssue : []).find(
    (row) => row.isTransit === true || row.code === 'IN_TRANSIT',
  );
  const afterIssueTransit = transitWh
    ? sumStockQty(
        await req(
          `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(transitWh.id)}`,
          { token },
        ),
        item.id,
        transitWh.id,
      )
    : 0;
  results.push({
    step: 'issue-stock-transfer-order',
    ok:
      issuedTrf.status === 'ISSUED' &&
      Number(issuedTrf.lines?.[0]?.shippedQuantity) === 4 &&
      afterIssueFrom === onHandBeforeTransfer - 4 &&
      afterIssueTo === secondaryBeforeTransfer &&
      Boolean(issueOut) &&
      Boolean(transitWh?.id) &&
      afterIssueTransit === 4,
    status: issuedTrf.status,
    from: afterIssueFrom,
    transit: afterIssueTransit,
    transitWarehouseId: transitWh?.id,
  });

  let cancelIssuedTrfBlocked = false;
  try {
    await req(`/stock-transfer-orders/${trf.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelIssuedTrfBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-issued-stock-transfer-blocked',
    ok: cancelIssuedTrfBlocked,
  });

  const partialTrf = await req(`/stock-transfer-orders/${trf.id}/receive`, {
    method: 'POST',
    token,
    body: {
      lines: [{ lineId: trf.lines[0].id, quantity: 1 }],
    },
  });
  const afterPartialTo = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  results.push({
    step: 'receive-stock-transfer-partial',
    ok:
      partialTrf.status === 'PARTIALLY_RECEIVED' &&
      Number(partialTrf.lines?.[0]?.receivedQuantity) === 1 &&
      afterPartialTo === secondaryBeforeTransfer + 1,
    status: partialTrf.status,
    to: afterPartialTo,
  });

  const fullTrf = await req(`/stock-transfer-orders/${trf.id}/receive`, {
    method: 'POST',
    token,
    body: {},
  });
  const afterFullTo = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  const receiveMovements = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}&pageSize=50`,
    { token },
  );
  const receiveIns = receiveMovements.items.filter(
    (row) =>
      row.referenceType === 'stock_transfer' &&
      row.referenceId === trf.id &&
      row.type === 'TRANSFER' &&
      Number(row.quantity) > 0,
  );
  const receiveInQty = receiveIns.reduce((sum, row) => sum + Number(row.quantity), 0);
  const afterFullTransit = transitWh
    ? sumStockQty(
        await req(
          `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(transitWh.id)}`,
          { token },
        ),
        item.id,
        transitWh.id,
      )
    : -1;
  results.push({
    step: 'receive-stock-transfer-full',
    ok:
      fullTrf.status === 'RECEIVED' &&
      Number(fullTrf.lines?.[0]?.receivedQuantity) === 4 &&
      afterFullTo === secondaryBeforeTransfer + 4 &&
      receiveInQty === 4 &&
      afterFullTransit === 0,
    status: fullTrf.status,
    to: afterFullTo,
    transit: afterFullTransit,
  });

  const trfLineId = trf.lines[0].id;
  const unrecvPartial = await req(`/stock-transfer-orders/${trf.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      lines: [{ lineId: trfLineId, quantity: 1 }],
    },
  });
  results.push({
    step: 'unreceive-stock-transfer-partial',
    ok:
      unrecvPartial.status === 'PARTIALLY_RECEIVED' &&
      Number(unrecvPartial.lines?.[0]?.receivedQuantity) === 3 &&
      Number(unrecvPartial.lines?.[0]?.shippedQuantity) === 4,
    status: unrecvPartial.status,
    received: unrecvPartial.lines?.[0]?.receivedQuantity,
  });

  const unrecvAll = await req(`/stock-transfer-orders/${trf.id}/unreceive`, {
    method: 'POST',
    token,
    body: {},
  });
  const afterUnrecvTo = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  const afterUnrecvTransit = transitWh
    ? sumStockQty(
        await req(
          `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(transitWh.id)}`,
          { token },
        ),
        item.id,
        transitWh.id,
      )
    : -1;
  results.push({
    step: 'unreceive-stock-transfer-all',
    ok:
      unrecvAll.status === 'ISSUED' &&
      Number(unrecvAll.lines?.[0]?.receivedQuantity) === 0 &&
      afterUnrecvTo === secondaryBeforeTransfer &&
      afterUnrecvTransit === 4,
    status: unrecvAll.status,
    to: afterUnrecvTo,
    transit: afterUnrecvTransit,
  });

  // Re-receive 1 so PARTIALLY_RECEIVED, then unissue leftover transit (3) without full unreceive.
  await req(`/stock-transfer-orders/${trf.id}/receive`, {
    method: 'POST',
    token,
    body: { lines: [{ lineId: trfLineId, quantity: 1 }] },
  });
  const unissueLeftover = await req(`/stock-transfer-orders/${trf.id}/unissue`, {
    method: 'POST',
    token,
    body: {
      lines: [{ lineId: trfLineId, quantity: 3 }],
    },
  });
  results.push({
    step: 'unissue-stock-transfer-leftover-transit',
    ok:
      // shipped==received after leftover unissue → RECEIVED (not stuck PARTIALLY_RECEIVED)
      unissueLeftover.status === 'RECEIVED' &&
      Number(unissueLeftover.lines?.[0]?.shippedQuantity) === 1 &&
      Number(unissueLeftover.lines?.[0]?.receivedQuantity) === 1,
    status: unissueLeftover.status,
    shipped: unissueLeftover.lines?.[0]?.shippedQuantity,
    received: unissueLeftover.lines?.[0]?.receivedQuantity,
  });

  await req(`/stock-transfer-orders/${trf.id}/unreceive`, {
    method: 'POST',
    token,
    body: {},
  });
  const unissuedDraft = await req(`/stock-transfer-orders/${trf.id}/unissue`, {
    method: 'POST',
    token,
    body: {},
  });
  const afterUnissueFrom = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const afterUnissueTransit = transitWh
    ? sumStockQty(
        await req(
          `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(transitWh.id)}`,
          { token },
        ),
        item.id,
        transitWh.id,
      )
    : -1;
  results.push({
    step: 'unissue-stock-transfer-to-draft',
    ok:
      unissuedDraft.status === 'DRAFT' &&
      Number(unissuedDraft.lines?.[0]?.shippedQuantity) === 0 &&
      Number(unissuedDraft.lines?.[0]?.receivedQuantity) === 0 &&
      unissuedDraft.issuedAt == null &&
      unissuedDraft.receivedAt == null &&
      afterUnissueFrom === onHandBeforeTransfer &&
      afterUnissueTransit === 0,
    status: unissuedDraft.status,
    from: afterUnissueFrom,
    transit: afterUnissueTransit,
  });

  const cancelledAfterUnissue = await req(`/stock-transfer-orders/${trf.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-stock-transfer-after-unissue',
    ok: cancelledAfterUnissue.status === 'CANCELLED',
    status: cancelledAfterUnissue.status,
  });

  // Formal reverse path with serials: draft→approve→receive→unreceive→unissue→DRAFT.
  const snRevCodes = [`SN-TRF-REV-${Date.now()}-A`, `SN-TRF-REV-${Date.now()}-B`];
  const snRevItem = await req('/items', {
    method: 'POST',
    token,
    body: {
      sku: `SN-TRF-REV-${Date.now()}`,
      name: 'Serial transfer reverse smoke',
      unit: 'pcs',
      serialTracked: true,
    },
  });
  const snRevBin = await req(`/warehouses/${warehouse.id}/bins`, {
    method: 'POST',
    token,
    body: {
      code: `SN-REV-${Date.now()}`,
      name: 'Serial reverse source bin',
    },
  });
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: snRevItem.id,
      warehouseId: warehouse.id,
      binId: snRevBin.id,
      quantity: 2,
      reason: 'serial transfer reverse seed',
      serialNumbers: snRevCodes,
    },
  });
  const snRevTrf = await req('/stock-transfer-orders', {
    method: 'POST',
    token,
    body: {
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      reason: 'smoke serial reverse',
      lines: [{ itemId: snRevItem.id, quantity: 2, serialNumbers: snRevCodes }],
    },
  });
  await submitAndApproveStockTransfer(token, snRevTrf.id);
  await req(`/stock-transfer-orders/${snRevTrf.id}/receive`, {
    method: 'POST',
    token,
    body: {},
  });
  const snAtDest = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRevItem.id)}&warehouseId=${encodeURIComponent(secondary.id)}&status=AVAILABLE`,
    { token },
  );
  await req(`/stock-transfer-orders/${snRevTrf.id}/unreceive`, {
    method: 'POST',
    token,
    body: {},
  });
  await req(`/stock-transfer-orders/${snRevTrf.id}/unissue`, {
    method: 'POST',
    token,
    body: {},
  });
  const snBackAfterReverse = await reqPaged(
    `/serial-numbers?itemId=${encodeURIComponent(snRevItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&status=AVAILABLE`,
    { token },
  );
  const snRevAfter = await req(`/stock-transfer-orders/${snRevTrf.id}`, { token });
  const snRevLevels = await req(
    `/stock-levels?itemId=${encodeURIComponent(snRevItem.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const snRevBinQty = (Array.isArray(snRevLevels) ? snRevLevels : [])
    .filter((row) => row.binId === snRevBin.id)
    .reduce((sum, row) => sum + Number(row.quantity ?? 0), 0);
  results.push({
    step: 'serial-stock-transfer-unreceive-unissue',
    ok:
      snAtDest.items?.length === 2 &&
      snRevAfter.status === 'DRAFT' &&
      snRevAfter.receivedAt == null &&
      snBackAfterReverse.items?.length === 2 &&
      snRevCodes.every((code) =>
        (snBackAfterReverse.items ?? []).some(
          (row) => row.code === code && row.binId === snRevBin.id,
        ),
      ) &&
      snRevBinQty === 2,
    status: snRevAfter.status,
    receivedAt: snRevAfter.receivedAt,
    originalBinId: snRevBin.id,
    restoredBinIds: (snBackAfterReverse.items ?? []).map((row) => row.binId),
    restoredBinQty: snRevBinQty,
    destCount: snAtDest.items?.length,
    sourceCount: snBackAfterReverse.items?.length,
  });

  const onHandBeforeInstant = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const secondaryBeforeInstant = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
      { token },
    ),
    item.id,
    secondary.id,
  );
  const transferred = await req('/stock-transfers', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      fromWarehouseId: warehouse.id,
      toWarehouseId: secondary.id,
      quantity: 3,
    },
  });
  results.push({
    step: 'stock-transfer',
    ok:
      Number(transferred.from?.quantity) === onHandBeforeInstant - 3 &&
      Number(transferred.to?.quantity) === secondaryBeforeInstant + 3,
    from: transferred.from?.quantity,
    to: transferred.to?.quantity,
  });

  // Instant transfer is create→issue→receive in one txn; reverse still uses formal unreceive→unissue.
  const instantOrders = await reqPaged(
    `/stock-transfer-orders?fromWarehouseId=${encodeURIComponent(warehouse.id)}&toWarehouseId=${encodeURIComponent(secondary.id)}&status=RECEIVED&pageSize=50`,
    { token },
  );
  const instantDoc = (instantOrders.items ?? []).find(
    (row) =>
      Number(row.lines?.[0]?.quantity) === 3 &&
      Number(row.lines?.[0]?.shippedQuantity) === 3 &&
      Number(row.lines?.[0]?.receivedQuantity) === 3 &&
      row.lines?.[0]?.itemId === item.id,
  );
  let instantReverseOk = false;
  if (instantDoc) {
    await req(`/stock-transfer-orders/${instantDoc.id}/unreceive`, {
      method: 'POST',
      token,
      body: {},
    });
    const instantUnissued = await req(`/stock-transfer-orders/${instantDoc.id}/unissue`, {
      method: 'POST',
      token,
      body: {},
    });
    const afterInstantReverseFrom = sumStockQty(
      await req(
        `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
        { token },
      ),
      item.id,
      warehouse.id,
    );
    const afterInstantReverseTo = sumStockQty(
      await req(
        `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(secondary.id)}`,
        { token },
      ),
      item.id,
      secondary.id,
    );
    instantReverseOk =
      instantUnissued.status === 'DRAFT' &&
      afterInstantReverseFrom === onHandBeforeInstant &&
      afterInstantReverseTo === secondaryBeforeInstant;
  }
  results.push({
    step: 'instant-stock-transfer-unreceive-unissue',
    ok: Boolean(instantDoc) && instantReverseOk,
    found: Boolean(instantDoc),
  });

  const levelsForReorder = await req(`/stock-levels?itemId=${encodeURIComponent(item.id)}`, {
    token,
  });
  const availableForReorder = (Array.isArray(levelsForReorder) ? levelsForReorder : []).reduce(
    (sum, row) => sum + Number(row.availableQuantity ?? 0),
    0,
  );
  const openPoPage = await reqPaged('/purchase-orders?pageSize=100', { token });
  const openPoStatuses = new Set(['DRAFT', 'SUBMITTED', 'PARTIALLY_RECEIVED']);
  const openPoQtyForItem = (openPoPage.items ?? [])
    .filter((po) => openPoStatuses.has(po.status))
    .flatMap((po) => po.lines ?? [])
    .filter((line) => line.itemId === item.id)
    .reduce((sum, line) => sum + Number(line.quantity) - Number(line.receivedQuantity ?? 0), 0);
  const targetReorderPoint = availableForReorder + openPoQtyForItem + 5;
  const itemForReorder = await req(`/items/${item.id}`, {
    method: 'PUT',
    token,
    body: {
      safetyStock: 2,
      reorderPoint: targetReorderPoint,
    },
  });
  const reorderSuggestions = await req('/stock-reorder-suggestions', { token });
  const suggestion = (Array.isArray(reorderSuggestions) ? reorderSuggestions : []).find(
    (row) => row.itemId === item.id,
  );
  results.push({
    step: 'stock-reorder-suggestions',
    ok:
      Number(itemForReorder.reorderPoint) === targetReorderPoint &&
      Boolean(suggestion) &&
      Number(suggestion.suggestedQuantity) === 5 &&
      Number(suggestion.availableQuantity) === availableForReorder &&
      Number(suggestion.openPurchaseQuantity) === openPoQtyForItem &&
      Number(suggestion.projectedAvailableQuantity) === availableForReorder + openPoQtyForItem &&
      suggestion.belowSafety === availableForReorder + 1e-9 < 2,
    suggestedQuantity: suggestion?.suggestedQuantity,
    availableQuantity: suggestion?.availableQuantity,
    openPurchaseQuantity: suggestion?.openPurchaseQuantity,
    projectedAvailableQuantity: suggestion?.projectedAvailableQuantity,
  });

  const dashboardAfterReorder = await req('/dashboard/summary', { token });
  results.push({
    step: 'dashboard-summary-reorder-count',
    ok: Number(dashboardAfterReorder.inventory?.reorderSuggestionCount) >= 1,
    reorderSuggestionCount: dashboardAfterReorder.inventory?.reorderSuggestionCount,
  });

  const reorderPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [
        {
          itemId: item.id,
          quantity: Number(suggestion?.suggestedQuantity ?? 5),
          unitPrice: 1,
        },
      ],
    },
  });
  results.push({
    step: 'purchase-order-from-reorder-suggestion',
    ok:
      reorderPo.status === 'DRAFT' &&
      Array.isArray(reorderPo.lines) &&
      reorderPo.lines.some(
        (line) =>
          line.itemId === item.id &&
          Number(line.quantity) === Number(suggestion?.suggestedQuantity ?? 5),
      ),
    number: reorderPo.number,
    status: reorderPo.status,
  });

  const suggestionsWithDraftPo = await req('/stock-reorder-suggestions', { token });
  const suggestionWithDraft = (
    Array.isArray(suggestionsWithDraftPo) ? suggestionsWithDraftPo : []
  ).find((row) => row.itemId === item.id);
  results.push({
    step: 'reorder-suggestions-count-draft-po',
    ok: suggestionWithDraft == null,
    openPurchaseQuantity: suggestionWithDraft?.openPurchaseQuantity,
    suggestedQuantity: suggestionWithDraft?.suggestedQuantity,
  });

  const submittedReorderPo = await submitAndApprovePurchaseOrder(token, reorderPo.id);
  const suggestionsWithOpenPo = await req('/stock-reorder-suggestions', { token });
  const suggestionWithOpenPo = (
    Array.isArray(suggestionsWithOpenPo) ? suggestionsWithOpenPo : []
  ).find((row) => row.itemId === item.id);
  results.push({
    step: 'reorder-suggestions-subtract-open-po',
    ok: submittedReorderPo.status === 'SUBMITTED' && suggestionWithOpenPo == null,
    poStatus: submittedReorderPo.status,
    stillSuggested: Boolean(suggestionWithOpenPo),
    openPurchaseQuantity: suggestionWithOpenPo?.openPurchaseQuantity,
  });

  // Clear open PO so later shortage / stock flows are not polluted.
  await req(`/purchase-orders/${reorderPo.id}/cancel`, { method: 'POST', token });

  const so = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 20 }],
    },
  });
  results.push({ step: 'create-so', ok: so.status === 'DRAFT', id: so.id });

  const soNumberNeedle = String(so.number).slice(-6);
  const soByNumber = await reqPaged(
    `/sales-orders?number=${encodeURIComponent(soNumberNeedle)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'sales-orders-filter-number',
    ok: soByNumber.items.some((row) => row.id === so.id),
    number: so.number,
  });

  const soByCustomer = await reqPaged(
    `/sales-orders?customerId=${encodeURIComponent(customer.id)}&pageSize=50`,
    { token },
  );
  results.push({
    step: 'sales-orders-filter-customer',
    ok:
      soByCustomer.items.length > 0 &&
      soByCustomer.items.every((row) => row.customerId === customer.id) &&
      soByCustomer.items.some((row) => row.id === so.id),
    count: soByCustomer.items.length,
  });

  let invalidSoStatusBlocked = false;
  try {
    await req('/sales-orders?status=NOT_A_STATUS', { token });
  } catch (error) {
    invalidSoStatusBlocked = error.status === 400;
  }
  results.push({
    step: 'sales-orders-invalid-status-blocked',
    ok: invalidSoStatusBlocked,
  });

  let deleteCustomerOpenSoBlocked = false;
  try {
    await req(`/customers/${customer.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteCustomerOpenSoBlocked = error.status === 400;
  }
  let deleteItemOpenSoBlocked = false;
  try {
    await req(`/items/${item.id}`, { method: 'DELETE', token });
  } catch (error) {
    deleteItemOpenSoBlocked = error.status === 400;
  }
  results.push({
    step: 'delete-master-with-open-so-blocked',
    ok: deleteCustomerOpenSoBlocked && deleteItemOpenSoBlocked,
  });

  const updatedDraftSo = await req(`/sales-orders/${so.id}`, {
    method: 'PUT',
    token,
    body: {
      customerId: customer.id,
      lines: [
        { itemId: item.id, quantity: 2, unitPrice: 18 },
        { itemId: item.id, quantity: 2, unitPrice: 22 },
      ],
    },
  });
  results.push({
    step: 'update-so-draft-lines',
    ok:
      updatedDraftSo.status === 'DRAFT' &&
      updatedDraftSo.lines?.length === 2 &&
      Number(updatedDraftSo.lines[0]?.quantity) === 2,
    lines: updatedDraftSo.lines?.length,
  });

  const stockBeforeConfirm = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeConfirm = sumStockQty(stockBeforeConfirm, item.id, warehouse.id);
  const reservedBeforeConfirm = sumStockReserved(stockBeforeConfirm, item.id, warehouse.id);
  /** Baseline on-hand for later ship/unship asserts (may drop after stocktake minus). */
  let onHandForSoCycle = onHandBeforeConfirm;

  const confirmed = await submitAndApproveSalesOrder(token, so.id, warehouse.id);
  const stockAfterConfirm = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandAfterConfirm = sumStockQty(stockAfterConfirm, item.id, warehouse.id);
  const reservedAfterConfirm = sumStockReserved(stockAfterConfirm, item.id, warehouse.id);
  const availableAfterConfirm = sumStockAvailable(stockAfterConfirm, item.id, warehouse.id);
  const openConfirmQty = confirmed.lines.reduce(
    (sum, line) => sum + Number(line.quantity) - Number(line.shippedQuantity),
    0,
  );
  results.push({
    step: 'confirm-so',
    ok:
      confirmed.status === 'CONFIRMED' &&
      confirmed.warehouseId === warehouse.id &&
      onHandAfterConfirm === onHandBeforeConfirm &&
      reservedAfterConfirm === reservedBeforeConfirm + openConfirmQty &&
      availableAfterConfirm === onHandBeforeConfirm - (reservedBeforeConfirm + openConfirmQty),
    status: confirmed.status,
    reserved: reservedAfterConfirm,
    available: availableAfterConfirm,
  });

  let overReserveBlocked = false;
  try {
    const soOver = await req('/sales-orders', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        lines: [{ itemId: item.id, quantity: 9999, unitPrice: 1 }],
      },
    });
    await req(`/sales-orders/${soOver.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', soOver.id);
  } catch (error) {
    overReserveBlocked = error.status === 409;
  }
  results.push({
    step: 'confirm-so-over-atp-blocked',
    ok: overReserveBlocked,
  });

  const lotSliceAfterConfirm = findSlice(
    stockAfterConfirm,
    item.id,
    warehouse.id,
    mainDefaultBin.id,
    'LOT-SMOKE',
  );
  const lotSliceQtyAfterConfirm = Number(lotSliceAfterConfirm?.quantity ?? 0);
  const stocktakeMinus = await req('/stocktakes', {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      reason: 'smoke stocktake minus',
      lines: [
        {
          itemId: item.id,
          binId: mainDefaultBin.id,
          lotCode: 'LOT-SMOKE',
          countedQuantity: lotSliceQtyAfterConfirm - 1,
        },
      ],
    },
  });
  await req(`/stocktakes/${stocktakeMinus.id}/submit`, { method: 'POST', token });
  const postedMinus = await req(`/stocktakes/${stocktakeMinus.id}/post`, {
    method: 'POST',
    token,
  });
  const stockAfterMinus = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'post-stocktake-minus-ok',
    ok:
      postedMinus.status === 'POSTED' &&
      sumStockQty(stockAfterMinus, item.id, warehouse.id) === onHandAfterConfirm - 1 &&
      sumStockReserved(stockAfterMinus, item.id, warehouse.id) === reservedAfterConfirm &&
      onHandAfterConfirm - 1 >= reservedAfterConfirm,
    quantity: sumStockQty(stockAfterMinus, item.id, warehouse.id),
    reserved: sumStockReserved(stockAfterMinus, item.id, warehouse.id),
  });

  const unpostedMinus = await req(`/stocktakes/${stocktakeMinus.id}/unpost`, {
    method: 'POST',
    token,
  });
  const stockAfterUnpostMinus = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'unpost-stocktake-minus',
    ok:
      unpostedMinus.status === 'COUNTED' &&
      unpostedMinus.postedAt == null &&
      sumStockQty(stockAfterUnpostMinus, item.id, warehouse.id) === onHandAfterConfirm &&
      sumStockReserved(stockAfterUnpostMinus, item.id, warehouse.id) === reservedAfterConfirm,
    status: unpostedMinus.status,
    quantity: sumStockQty(stockAfterUnpostMinus, item.id, warehouse.id),
  });
  const repostedMinus = await req(`/stocktakes/${stocktakeMinus.id}/post`, {
    method: 'POST',
    token,
  });
  const stockAfterRepostMinus = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'repost-stocktake-minus-after-unpost',
    ok:
      repostedMinus.status === 'POSTED' &&
      sumStockQty(stockAfterRepostMinus, item.id, warehouse.id) === onHandAfterConfirm - 1,
    status: repostedMinus.status,
  });
  onHandForSoCycle = sumStockQty(stockAfterRepostMinus, item.id, warehouse.id);

  let stocktakeBelowReservedBlocked = false;
  let belowReservedStkStatus = null;
  try {
    const belowReserved = await req('/stocktakes', {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        reason: 'smoke stocktake below reserved',
        lines: [
          {
            itemId: item.id,
            binId: mainDefaultBin.id,
            lotCode: 'LOT-SMOKE',
            countedQuantity: Math.max(0, reservedAfterConfirm - 1),
          },
        ],
      },
    });
    await req(`/stocktakes/${belowReserved.id}/submit`, { method: 'POST', token });
    await req(`/stocktakes/${belowReserved.id}/post`, { method: 'POST', token });
  } catch (error) {
    stocktakeBelowReservedBlocked = error.status === 409;
    try {
      const listed = await reqPaged('/stocktakes?page=1&pageSize=50', { token });
      const stuck = listed.items.find((row) => row.reason === 'smoke stocktake below reserved');
      belowReservedStkStatus = stuck?.status ?? null;
    } catch {
      belowReservedStkStatus = null;
    }
  }
  results.push({
    step: 'post-stocktake-below-reserved-blocked',
    ok: stocktakeBelowReservedBlocked && belowReservedStkStatus === 'COUNTED',
    status: belowReservedStkStatus,
  });

  const soCancel = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await submitAndApproveSalesOrder(token, soCancel.id, warehouse.id);
  const stockAfterCancelConfirm = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const reservedAfterCancelConfirm = sumStockReserved(
    stockAfterCancelConfirm,
    item.id,
    warehouse.id,
  );
  const cancelledReserveSo = await req(`/sales-orders/${soCancel.id}/cancel`, {
    method: 'POST',
    token,
  });
  const stockAfterCancelRelease = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'cancel-confirmed-so-releases-reservation',
    ok:
      cancelledReserveSo.status === 'CANCELLED' &&
      sumStockReserved(stockAfterCancelRelease, item.id, warehouse.id) ===
        reservedAfterCancelConfirm - 1,
    reserved: sumStockReserved(stockAfterCancelRelease, item.id, warehouse.id),
  });

  let updateConfirmedSoBlocked = false;
  try {
    await req(`/sales-orders/${so.id}`, {
      method: 'PUT',
      token,
      body: { lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }] },
    });
  } catch (error) {
    updateConfirmedSoBlocked = error.status === 400;
  }
  results.push({
    step: 'update-non-draft-so-blocked',
    ok: updateConfirmedSoBlocked,
  });

  const shipped = await req(`/sales-orders/${so.id}/ship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterShip = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'ship-so',
    ok: shipped.status === 'SHIPPED',
    status: shipped.status,
  });
  results.push({
    step: 'stock-after-ship',
    ok:
      sumStockQty(stockAfterShip, item.id, warehouse.id) === onHandForSoCycle - openConfirmQty &&
      sumStockReserved(stockAfterShip, item.id, warehouse.id) === reservedBeforeConfirm,
    quantity: sumStockQty(stockAfterShip, item.id, warehouse.id),
    reserved: sumStockReserved(stockAfterShip, item.id, warehouse.id),
  });

  const soLineId = shipped.lines?.[0]?.id;
  const partialUnship = await req(`/sales-orders/${so.id}/unship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: soLineId, quantity: 2 }],
    },
  });
  const stockAfterPartialUnship = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'unship-so-partial',
    ok:
      partialUnship.status === 'PARTIALLY_SHIPPED' &&
      Number(partialUnship.lines?.find((line) => line.id === soLineId)?.shippedQuantity) === 0 &&
      sumStockQty(stockAfterPartialUnship, item.id, warehouse.id) ===
        onHandForSoCycle - openConfirmQty + 2 &&
      sumStockReserved(stockAfterPartialUnship, item.id, warehouse.id) ===
        reservedBeforeConfirm + 2,
    status: partialUnship.status,
    quantity: sumStockQty(stockAfterPartialUnship, item.id, warehouse.id),
    reserved: sumStockReserved(stockAfterPartialUnship, item.id, warehouse.id),
  });

  let unshipOverBlocked = false;
  try {
    await req(`/sales-orders/${so.id}/unship`, {
      method: 'POST',
      token,
      body: {
        warehouseId: warehouse.id,
        lines: [{ lineId: soLineId, quantity: 99 }],
      },
    });
  } catch (error) {
    unshipOverBlocked = error.status === 400;
  }
  results.push({
    step: 'unship-so-over-blocked',
    ok: unshipOverBlocked,
  });

  const fullUnship = await req(`/sales-orders/${so.id}/unship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterFullUnship = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  results.push({
    step: 'unship-so-full',
    ok:
      fullUnship.status === 'CONFIRMED' &&
      fullUnship.lines?.every((line) => Number(line.shippedQuantity) === 0) &&
      sumStockQty(stockAfterFullUnship, item.id, warehouse.id) === onHandForSoCycle &&
      sumStockReserved(stockAfterFullUnship, item.id, warehouse.id) ===
        reservedBeforeConfirm + openConfirmQty,
    status: fullUnship.status,
    reserved: sumStockReserved(stockAfterFullUnship, item.id, warehouse.id),
  });

  let unshipConfirmedBlocked = false;
  try {
    await req(`/sales-orders/${so.id}/unship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unshipConfirmedBlocked = error.status === 400;
  }
  results.push({
    step: 'unship-confirmed-blocked',
    ok: unshipConfirmedBlocked,
  });

  const reshipped = await req(`/sales-orders/${so.id}/ship`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'reship-so-after-unship',
    ok:
      reshipped.status === 'SHIPPED' &&
      reshipped.lines?.every((line) => Number(line.shippedQuantity) === Number(line.quantity)),
    status: reshipped.status,
  });

  // Soft reserve is warehouse-FIFO; picking a non-FIFO bin must still ship
  // (release FIFO, outbound from the chosen slice). After main SO ship/unship
  // cycle so stocktake/onHandForSoCycle baselines stay intact.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: extraBin.id,
      lotCode: 'LOT-PICK',
      quantity: 2,
      reason: 'smoke pick-bin stock',
    },
  });
  const pickProbeSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 1 }],
    },
  });
  await req(`/sales-orders/${pickProbeSo.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  await approveDocument(token, 'SALES_ORDER', pickProbeSo.id);
  const pickShipped = await req(`/sales-orders/${pickProbeSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        {
          lineId: pickProbeSo.lines[0].id,
          quantity: 1,
          binId: extraBin.id,
          lotCode: 'LOT-PICK',
        },
      ],
    },
  });
  results.push({
    step: 'ship-so-pick-bin-after-fifo-reserve',
    ok: pickShipped.status === 'SHIPPED',
    status: pickShipped.status,
  });
  // Remove leftover LOT-PICK unit so later return/shortage baselines stay stable.
  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      binId: extraBin.id,
      lotCode: 'LOT-PICK',
      quantity: -1,
      reason: 'smoke pick-bin cleanup',
    },
  });

  // Multi-step SO approval: step2 amountMin + role; small one-step, large two-step + 403.
  // Over-ATP submit may leave PENDING SO approvals; clear before flow upsert.
  await clearPendingApprovals(token, 'SALES_ORDER');
  const flowRoleStamp = Date.now();
  const flowRoleCode = `smoke-so-approver-${flowRoleStamp}`;
  const flowRole = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: flowRoleCode,
      name: 'Smoke SO Approver',
      permissionIds: [],
    },
  });
  const soFlowConfigured = await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke SO multi-step',
      isActive: true,
      steps: [
        { stepOrder: 1, amountMin: null, approverRoleId: null },
        {
          stepOrder: 2,
          amountMin: 100,
          approverRoleId: flowRole.id,
        },
      ],
    },
  });
  results.push({
    step: 'configure-so-multi-step-flow',
    ok:
      soFlowConfigured?.isActive === true &&
      soFlowConfigured?.steps?.length === 2 &&
      Number(soFlowConfigured.steps[1]?.amountMin) === 100,
    steps: soFlowConfigured?.steps?.length,
  });

  const soSmallFlow = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 50 }],
    },
  });
  await req(`/sales-orders/${soSmallFlow.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const smallPending = await findPendingApproval(token, 'SALES_ORDER', soSmallFlow.id);
  results.push({
    step: 'so-small-amount-single-step-pending',
    ok:
      Number(smallPending.stepOrder) === 1 &&
      Number(smallPending.stepCount) === 1 &&
      Number(smallPending.documentAmount) === 50,
    stepOrder: smallPending.stepOrder,
    stepCount: smallPending.stepCount,
    documentAmount: smallPending.documentAmount,
  });
  await approveDocument(token, 'SALES_ORDER', soSmallFlow.id);
  const soSmallConfirmed = await req(`/sales-orders/${soSmallFlow.id}`, {
    token,
  });
  results.push({
    step: 'so-small-amount-one-approve-confirmed',
    ok: soSmallConfirmed.status === 'CONFIRMED',
    status: soSmallConfirmed.status,
  });
  await req(`/sales-orders/${soSmallFlow.id}/cancel`, { method: 'POST', token });

  const soLargeFlow = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 200 }],
    },
  });
  await req(`/sales-orders/${soLargeFlow.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const largeStep1 = await findPendingApproval(token, 'SALES_ORDER', soLargeFlow.id);
  results.push({
    step: 'so-large-amount-two-step-pending',
    ok:
      Number(largeStep1.stepOrder) === 1 &&
      Number(largeStep1.stepCount) === 2 &&
      Number(largeStep1.documentAmount) === 200 &&
      !largeStep1.approverRoleId,
    stepOrder: largeStep1.stepOrder,
    stepCount: largeStep1.stepCount,
    documentAmount: largeStep1.documentAmount,
  });
  await approveDocument(token, 'SALES_ORDER', soLargeFlow.id);
  const soAfterStep1 = await req(`/sales-orders/${soLargeFlow.id}`, { token });
  const largeStep2 = await findPendingApproval(token, 'SALES_ORDER', soLargeFlow.id);
  results.push({
    step: 'so-large-after-step1-still-pending',
    ok:
      soAfterStep1.status === 'PENDING_APPROVAL' &&
      Number(largeStep2.stepOrder) === 2 &&
      Number(largeStep2.stepCount) === 2 &&
      largeStep2.approverRoleId === flowRole.id,
    soStatus: soAfterStep1.status,
    stepOrder: largeStep2.stepOrder,
    approverRoleId: largeStep2.approverRoleId,
  });

  let step2WithoutRoleBlocked = false;
  try {
    await req(`/approval-requests/${largeStep2.id}/approve`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    step2WithoutRoleBlocked = error.status === 403;
  }
  results.push({
    step: 'so-large-step2-without-role-forbidden',
    ok: step2WithoutRoleBlocked,
  });

  const usersForFlow = await req('/users?pageSize=100', { token });
  const adminForFlow = usersForFlow.find((user) => user.email === 'admin@silky.local');
  const rolesForFlow = await req('/roles?pageSize=100', { token });
  const adminRoleForFlow = rolesForFlow.find((role) => role.code === 'admin');
  await req(`/users/${adminForFlow.id}/roles`, {
    method: 'PUT',
    token,
    body: { roleIds: [adminRoleForFlow.id, flowRole.id] },
  });
  const loginWithFlowRole = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const tokenWithFlowRole = loginWithFlowRole.accessToken;
  await approveDocument(tokenWithFlowRole, 'SALES_ORDER', soLargeFlow.id);
  const soLargeConfirmed = await req(`/sales-orders/${soLargeFlow.id}`, {
    token: tokenWithFlowRole,
  });
  results.push({
    step: 'so-large-two-approves-confirmed',
    ok: soLargeConfirmed.status === 'CONFIRMED',
    status: soLargeConfirmed.status,
  });
  await req(`/sales-orders/${soLargeFlow.id}/cancel`, {
    method: 'POST',
    token: tokenWithFlowRole,
  });

  await req(`/users/${adminForFlow.id}/roles`, {
    method: 'PUT',
    token: tokenWithFlowRole,
    body: { roleIds: [adminRoleForFlow.id] },
  });
  await clearPendingApprovals(tokenWithFlowRole, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenWithFlowRole,
    body: {
      name: 'Smoke SO multi-step',
      isActive: true,
      steps: [{ stepOrder: 1, amountMin: null, approverRoleId: null }],
    },
  });
  await req(`/roles/${flowRole.id}`, {
    method: 'DELETE',
    token: tokenWithFlowRole,
  });
  results.push({
    step: 'reset-so-multi-step-flow',
    ok: true,
  });

  // ANY/ALL (或签/会签): two roles on one SO step.
  await clearPendingApprovals(token, 'SALES_ORDER');
  const decisionStamp = Date.now();
  const roleAnyA = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-any-a-${decisionStamp}`,
      name: 'Smoke ANY A',
      permissionIds: [],
    },
  });
  const roleAnyB = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-any-b-${decisionStamp}`,
      name: 'Smoke ANY B',
      permissionIds: [],
    },
  });
  const roleAllA = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-all-a-${decisionStamp}`,
      name: 'Smoke ALL A',
      permissionIds: [],
    },
  });
  const roleAllB = await req('/roles', {
    method: 'POST',
    token,
    body: {
      code: `smoke-all-b-${decisionStamp}`,
      name: 'Smoke ALL B',
      permissionIds: [],
    },
  });

  let allNeedsTwoRolesBlocked = false;
  try {
    await req('/approval-flows/SALES_ORDER', {
      method: 'PUT',
      token,
      body: {
        name: 'Smoke SO ALL invalid',
        isActive: true,
        steps: [
          {
            stepOrder: 1,
            amountMin: null,
            approverRoleIds: [roleAllA.id],
            decisionMode: 'ALL',
          },
        ],
      },
    });
  } catch (error) {
    allNeedsTwoRolesBlocked = error.status === 400;
  }
  results.push({
    step: 'approval-all-needs-two-roles-blocked',
    ok: allNeedsTwoRolesBlocked,
  });

  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token,
    body: {
      name: 'Smoke SO ANY',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverRoleIds: [roleAnyA.id, roleAnyB.id],
          decisionMode: 'ANY',
        },
      ],
    },
  });
  const soAny = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 12 }],
    },
  });
  await req(`/sales-orders/${soAny.id}/submit`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const anyPending = await findPendingApproval(token, 'SALES_ORDER', soAny.id);
  results.push({
    step: 'so-any-pending-snapshot',
    ok:
      anyPending.decisionMode === 'ANY' &&
      (anyPending.requiredRoleIds?.length ?? 0) === 2 &&
      (anyPending.pendingRoleIds?.length ?? 0) === 2,
    decisionMode: anyPending.decisionMode,
    requiredRoleIds: anyPending.requiredRoleIds,
    pendingRoleIds: anyPending.pendingRoleIds,
  });
  const usersForDecision = await req('/users?pageSize=100', { token });
  const adminForDecision = usersForDecision.find((user) => user.email === 'admin@silky.local');
  const rolesForDecision = await req('/roles?pageSize=100', { token });
  const adminRoleForDecision = rolesForDecision.find((role) => role.code === 'admin');
  await req(`/users/${adminForDecision.id}/roles`, {
    method: 'PUT',
    token,
    body: { roleIds: [adminRoleForDecision.id, roleAnyA.id] },
  });
  const loginAny = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const tokenAny = loginAny.accessToken;
  await approveDocument(tokenAny, 'SALES_ORDER', soAny.id);
  const soAnyConfirmed = await req(`/sales-orders/${soAny.id}`, {
    token: tokenAny,
  });
  results.push({
    step: 'so-any-one-role-confirms',
    ok: soAnyConfirmed.status === 'CONFIRMED',
    status: soAnyConfirmed.status,
  });
  await req(`/sales-orders/${soAny.id}/cancel`, {
    method: 'POST',
    token: tokenAny,
  });

  await clearPendingApprovals(tokenAny, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenAny,
    body: {
      name: 'Smoke SO ALL',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverRoleIds: [roleAllA.id, roleAllB.id],
          decisionMode: 'ALL',
        },
      ],
    },
  });
  const soAll = await req('/sales-orders', {
    method: 'POST',
    token: tokenAny,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 13 }],
    },
  });
  await req(`/sales-orders/${soAll.id}/submit`, {
    method: 'POST',
    token: tokenAny,
    body: { warehouseId: warehouse.id },
  });
  await req(`/users/${adminForDecision.id}/roles`, {
    method: 'PUT',
    token: tokenAny,
    body: { roleIds: [adminRoleForDecision.id, roleAllA.id] },
  });
  const loginAllA = await req('/auth/login', {
    method: 'POST',
    body: {
      email: 'admin@silky.local',
      password: 'admin123456',
      tenantSlug: 'demo',
    },
  });
  const tokenAllA = loginAllA.accessToken;
  const afterAllFirst = await approveDocument(tokenAllA, 'SALES_ORDER', soAll.id);
  const soAfterAllFirst = await req(`/sales-orders/${soAll.id}`, {
    token: tokenAllA,
  });
  results.push({
    step: 'so-all-first-vote-still-pending',
    ok:
      afterAllFirst.status === 'PENDING' &&
      soAfterAllFirst.status === 'PENDING_APPROVAL' &&
      afterAllFirst.decisionMode === 'ALL' &&
      (afterAllFirst.decisions?.length ?? 0) === 1 &&
      (afterAllFirst.pendingRoleIds ?? []).includes(roleAllB.id) &&
      !(afterAllFirst.pendingRoleIds ?? []).includes(roleAllA.id),
    status: afterAllFirst.status,
    soStatus: soAfterAllFirst.status,
    decisions: afterAllFirst.decisions?.length,
    pendingRoleIds: afterAllFirst.pendingRoleIds,
  });

  const allBStamp = Date.now();
  const allBUser = await req('/users', {
    method: 'POST',
    token: tokenAllA,
    body: {
      email: `smoke-all-b-${allBStamp}@silky.local`,
      displayName: 'Smoke ALL B',
      password: 'smokeAllB1',
      roleIds: [roleAllB.id, adminRoleForDecision.id],
    },
  });
  const loginAllB = await req('/auth/login', {
    method: 'POST',
    body: {
      email: allBUser.email,
      password: 'smokeAllB1',
      tenantSlug: 'demo',
    },
  });
  const tokenAllB = loginAllB.accessToken;
  await approveDocument(tokenAllB, 'SALES_ORDER', soAll.id);
  const soAllConfirmed = await req(`/sales-orders/${soAll.id}`, {
    token: tokenAllA,
  });
  results.push({
    step: 'so-all-second-vote-confirms',
    ok: soAllConfirmed.status === 'CONFIRMED',
    status: soAllConfirmed.status,
  });
  await req(`/sales-orders/${soAll.id}/cancel`, {
    method: 'POST',
    token: tokenAllA,
  });

  await req(`/users/${adminForDecision.id}/roles`, {
    method: 'PUT',
    token: tokenAllA,
    body: { roleIds: [adminRoleForDecision.id] },
  });
  await clearPendingApprovals(tokenAllA, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenAllA,
    body: {
      name: 'Smoke SO default',
      isActive: true,
      steps: [{ stepOrder: 1, amountMin: null, approverRoleId: null }],
    },
  });
  await req(`/users/${allBUser.id}/roles`, {
    method: 'PUT',
    token: tokenAllA,
    body: { roleIds: [adminRoleForDecision.id] },
  });
  for (const role of [roleAnyA, roleAnyB, roleAllA, roleAllB]) {
    await req(`/roles/${role.id}`, { method: 'DELETE', token: tokenAllA });
  }
  results.push({
    step: 'reset-so-any-all-flow',
    ok: true,
  });

  // User matrix ANY/ALL: two explicit users on one SO step.
  await clearPendingApprovals(tokenAllB, 'SALES_ORDER');
  const userMatrixStamp = Date.now();
  const rolesForUserMatrix = await req('/roles?pageSize=100', { token: tokenAllB });
  const adminRoleForUserMatrix = rolesForUserMatrix.find((role) => role.code === 'admin');
  const matrixUserA = await req('/users', {
    method: 'POST',
    token: tokenAllB,
    body: {
      email: `smoke-matrix-a-${userMatrixStamp}@silky.local`,
      displayName: 'Smoke Matrix A',
      password: 'smokeMatrixA1',
      roleIds: adminRoleForUserMatrix?.id ? [adminRoleForUserMatrix.id] : [],
    },
  });
  const matrixUserB = await req('/users', {
    method: 'POST',
    token: tokenAllB,
    body: {
      email: `smoke-matrix-b-${userMatrixStamp}@silky.local`,
      displayName: 'Smoke Matrix B',
      password: 'smokeMatrixB1',
      roleIds: adminRoleForUserMatrix?.id ? [adminRoleForUserMatrix.id] : [],
    },
  });

  let allNeedsTwoUsersBlocked = false;
  try {
    await req('/approval-flows/SALES_ORDER', {
      method: 'PUT',
      token: tokenAllB,
      body: {
        name: 'Smoke SO user ALL invalid',
        isActive: true,
        steps: [
          {
            stepOrder: 1,
            amountMin: null,
            approverUserIds: [matrixUserA.id],
            decisionMode: 'ALL',
          },
        ],
      },
    });
  } catch (error) {
    allNeedsTwoUsersBlocked = error.status === 400;
  }
  results.push({
    step: 'approval-all-needs-two-users-blocked',
    ok: allNeedsTwoUsersBlocked,
  });

  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenAllB,
    body: {
      name: 'Smoke SO user ANY',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverUserIds: [matrixUserA.id, matrixUserB.id],
          decisionMode: 'ANY',
        },
      ],
    },
  });
  const soUserAny = await req('/sales-orders', {
    method: 'POST',
    token: tokenAllB,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 14 }],
    },
  });
  await req(`/sales-orders/${soUserAny.id}/submit`, {
    method: 'POST',
    token: tokenAllB,
    body: { warehouseId: warehouse.id },
  });
  const userAnyPending = await findPendingApproval(tokenAllB, 'SALES_ORDER', soUserAny.id);
  results.push({
    step: 'so-user-any-pending-snapshot',
    ok:
      userAnyPending.decisionMode === 'ANY' &&
      (userAnyPending.requiredUserIds?.length ?? 0) === 2 &&
      (userAnyPending.pendingUserIds?.length ?? 0) === 2 &&
      (userAnyPending.requiredRoleIds?.length ?? 0) === 0,
    decisionMode: userAnyPending.decisionMode,
    requiredUserIds: userAnyPending.requiredUserIds,
    pendingUserIds: userAnyPending.pendingUserIds,
  });

  let nonMatrixUserBlocked = false;
  try {
    await approveDocument(tokenAllB, 'SALES_ORDER', soUserAny.id);
  } catch (error) {
    nonMatrixUserBlocked = error.status === 403;
  }
  results.push({
    step: 'so-user-any-non-matrix-forbidden',
    ok: nonMatrixUserBlocked,
  });

  const loginMatrixA = await req('/auth/login', {
    method: 'POST',
    body: {
      email: matrixUserA.email,
      password: 'smokeMatrixA1',
      tenantSlug: 'demo',
    },
  });
  const tokenMatrixA = loginMatrixA.accessToken;
  await approveDocument(tokenMatrixA, 'SALES_ORDER', soUserAny.id);
  const soUserAnyConfirmed = await req(`/sales-orders/${soUserAny.id}`, {
    token: tokenMatrixA,
  });
  results.push({
    step: 'so-user-any-one-user-confirms',
    ok: soUserAnyConfirmed.status === 'CONFIRMED',
    status: soUserAnyConfirmed.status,
  });
  await req(`/sales-orders/${soUserAny.id}/cancel`, {
    method: 'POST',
    token: tokenMatrixA,
  });

  await clearPendingApprovals(tokenMatrixA, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenMatrixA,
    body: {
      name: 'Smoke SO user ALL',
      isActive: true,
      steps: [
        {
          stepOrder: 1,
          amountMin: null,
          approverUserIds: [matrixUserA.id, matrixUserB.id],
          decisionMode: 'ALL',
        },
      ],
    },
  });
  const soUserAll = await req('/sales-orders', {
    method: 'POST',
    token: tokenMatrixA,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 15 }],
    },
  });
  await req(`/sales-orders/${soUserAll.id}/submit`, {
    method: 'POST',
    token: tokenMatrixA,
    body: { warehouseId: warehouse.id },
  });
  const afterUserAllFirst = await approveDocument(tokenMatrixA, 'SALES_ORDER', soUserAll.id);
  const soAfterUserAllFirst = await req(`/sales-orders/${soUserAll.id}`, {
    token: tokenMatrixA,
  });
  results.push({
    step: 'so-user-all-first-vote-still-pending',
    ok:
      afterUserAllFirst.status === 'PENDING' &&
      soAfterUserAllFirst.status === 'PENDING_APPROVAL' &&
      afterUserAllFirst.decisionMode === 'ALL' &&
      (afterUserAllFirst.decisions?.length ?? 0) === 1 &&
      (afterUserAllFirst.pendingUserIds ?? []).includes(matrixUserB.id) &&
      !(afterUserAllFirst.pendingUserIds ?? []).includes(matrixUserA.id),
    status: afterUserAllFirst.status,
    soStatus: soAfterUserAllFirst.status,
    decisions: afterUserAllFirst.decisions?.length,
    pendingUserIds: afterUserAllFirst.pendingUserIds,
  });

  const loginMatrixB = await req('/auth/login', {
    method: 'POST',
    body: {
      email: matrixUserB.email,
      password: 'smokeMatrixB1',
      tenantSlug: 'demo',
    },
  });
  const tokenMatrixB = loginMatrixB.accessToken;
  await approveDocument(tokenMatrixB, 'SALES_ORDER', soUserAll.id);
  const soUserAllConfirmed = await req(`/sales-orders/${soUserAll.id}`, {
    token: tokenMatrixB,
  });
  results.push({
    step: 'so-user-all-second-vote-confirms',
    ok: soUserAllConfirmed.status === 'CONFIRMED',
    status: soUserAllConfirmed.status,
  });
  await req(`/sales-orders/${soUserAll.id}/cancel`, {
    method: 'POST',
    token: tokenMatrixB,
  });

  await clearPendingApprovals(tokenMatrixB, 'SALES_ORDER');
  await req('/approval-flows/SALES_ORDER', {
    method: 'PUT',
    token: tokenMatrixB,
    body: {
      name: 'Smoke SO default',
      isActive: true,
      steps: [{ stepOrder: 1, amountMin: null, approverRoleId: null }],
    },
  });
  for (const user of [matrixUserA, matrixUserB]) {
    await req(`/users/${user.id}`, {
      method: 'PUT',
      token: tokenMatrixB,
      body: { isActive: false },
    });
  }
  results.push({
    step: 'reset-so-user-matrix-flow',
    ok: true,
  });

  const soShippedBeforeSr = reshipped.lines.map((line) => ({
    id: line.id,
    shippedQuantity: Number(line.shippedQuantity),
  }));
  const stockBeforeSr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const onHandBeforeSr = sumStockQty(stockBeforeSr, item.id, warehouse.id);

  const soLineUnitPrice = Number(reshipped.lines?.[0]?.unitPrice);
  const soShippedQty = Number(reshipped.lines?.[0]?.shippedQuantity);
  let negativeReturnUnitPriceBlocked = false;
  try {
    await req('/sales-returns', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        lines: [{ itemId: item.id, quantity: 1, unitPrice: -1 }],
      },
    });
  } catch (error) {
    negativeReturnUnitPriceBlocked = error.status === 400;
  }
  results.push({
    step: 'sales-return-negative-unit-price-blocked',
    ok: negativeReturnUnitPriceBlocked,
  });
  const salesReturnInvoiceDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: so.id, notes: 'smoke SR invoice' },
  });
  await submitAndApproveSalesInvoice(token, salesReturnInvoiceDraft.id);

  const salesReturn = await req('/sales-returns', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      salesOrderId: so.id,
      reason: 'smoke customer return',
      lines: [
        {
          itemId: item.id,
          quantity: 2,
          unitPrice: 18,
          salesOrderLineId: reshipped.lines?.[0]?.id,
        },
      ],
    },
  });
  results.push({
    step: 'create-sales-return',
    ok:
      salesReturn.status === 'DRAFT' &&
      salesReturn.salesOrderId === so.id &&
      Number(salesReturn.lines?.[0]?.unitPrice) === soLineUnitPrice,
    status: salesReturn.status,
    unitPrice: salesReturn.lines?.[0]?.unitPrice,
    sourceUnitPrice: soLineUnitPrice,
  });

  let linkedSrOverQtyBlocked = false;
  try {
    await req('/sales-returns', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        salesOrderId: so.id,
        lines: [
          {
            itemId: item.id,
            quantity: soShippedQty - 2 + 1,
            unitPrice: 1,
            salesOrderLineId: reshipped.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedSrOverQtyBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-sales-return-cumulative-qty-blocked',
    ok: linkedSrOverQtyBlocked,
  });

  let linkedSrDupLinesBlocked = false;
  try {
    await req('/sales-returns', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        salesOrderId: so.id,
        lines: [
          {
            itemId: item.id,
            quantity: 2,
            unitPrice: 1,
            salesOrderLineId: reshipped.lines?.[0]?.id,
          },
          {
            itemId: item.id,
            quantity: 2,
            unitPrice: 1,
            salesOrderLineId: reshipped.lines?.[0]?.id,
          },
        ],
      },
    });
  } catch (error) {
    linkedSrDupLinesBlocked = error.status === 400;
  }
  results.push({
    step: 'linked-sales-return-duplicate-source-lines-blocked',
    ok: linkedSrDupLinesBlocked,
  });

  const confirmedSr = await submitAndApproveSalesReturn(token, salesReturn.id, warehouse.id);
  results.push({
    step: 'confirm-sales-return',
    ok: confirmedSr.status === 'CONFIRMED' && confirmedSr.warehouseId === warehouse.id,
    status: confirmedSr.status,
  });

  const receivedSr = await req(`/sales-returns/${salesReturn.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterSr = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const movementsAfterSr = await reqPaged(
    `/stock-movements?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}&pageSize=50`,
    { token },
  );
  const srMovement = movementsAfterSr.items.find(
    (row) =>
      row.referenceType === 'sales_return' &&
      row.referenceId === salesReturn.id &&
      row.type === 'INBOUND',
  );
  const soAfterSr = await req(`/sales-orders/${so.id}`, { token });
  results.push({
    step: 'receive-sales-return',
    ok:
      receivedSr.status === 'RECEIVED' &&
      Number(receivedSr.lines?.[0]?.receivedQuantity) === 2 &&
      sumStockQty(stockAfterSr, item.id, warehouse.id) === onHandBeforeSr + 2 &&
      Boolean(srMovement) &&
      soAfterSr.lines?.every((line) => {
        const before = soShippedBeforeSr.find((row) => row.id === line.id);
        return before && Number(line.shippedQuantity) === before.shippedQuantity;
      }),
    status: receivedSr.status,
    quantity: sumStockQty(stockAfterSr, item.id, warehouse.id),
  });

  let cancelReceivedSrBlocked = false;
  try {
    await req(`/sales-returns/${salesReturn.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelReceivedSrBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-received-sales-return-blocked',
    ok: cancelReceivedSrBlocked,
  });

  const draftCnForUnreceive = await req('/sales-credit-notes', {
    method: 'POST',
    token,
    body: { salesReturnId: salesReturn.id, notes: 'smoke CN blocks unreceive' },
  });
  let unreceiveWithCnBlocked = false;
  try {
    await req(`/sales-returns/${salesReturn.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unreceiveWithCnBlocked = error.status === 400;
  }
  await req(`/sales-credit-notes/${draftCnForUnreceive.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'unreceive-sales-return-blocked-by-credit-note',
    ok: unreceiveWithCnBlocked,
  });

  const srLineId = receivedSr.lines?.[0]?.id ?? salesReturn.lines[0].id;
  const unreceivePartialSr = await req(`/sales-returns/${salesReturn.id}/unreceive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: srLineId, quantity: 1 }],
    },
  });
  results.push({
    step: 'unreceive-sales-return-partial',
    ok:
      unreceivePartialSr.status === 'PARTIALLY_RECEIVED' &&
      Number(unreceivePartialSr.lines?.[0]?.receivedQuantity) === 1,
    status: unreceivePartialSr.status,
    received: unreceivePartialSr.lines?.[0]?.receivedQuantity,
  });

  const unreceiveAllSr = await req(`/sales-returns/${salesReturn.id}/unreceive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const stockAfterUnreceiveSr = sumStockQty(
    await req(
      `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
      { token },
    ),
    item.id,
    warehouse.id,
  );
  const soAfterUnreceiveSr = await req(`/sales-orders/${so.id}`, { token });
  results.push({
    step: 'unreceive-sales-return-all',
    ok:
      unreceiveAllSr.status === 'CONFIRMED' &&
      Number(unreceiveAllSr.lines?.[0]?.receivedQuantity) === 0 &&
      unreceiveAllSr.warehouseId === warehouse.id &&
      stockAfterUnreceiveSr === onHandBeforeSr &&
      soAfterUnreceiveSr.lines?.every((line) => {
        const before = soShippedBeforeSr.find((row) => row.id === line.id);
        return before && Number(line.shippedQuantity) === before.shippedQuantity;
      }),
    status: unreceiveAllSr.status,
    stock: stockAfterUnreceiveSr,
  });

  // Re-receive so later credit-note smoke still has a RECEIVED source.
  await req(`/sales-returns/${salesReturn.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });

  const itemB = await req('/items', {
    method: 'POST',
    token,
    body: { sku: `SKU-B-${Date.now()}`, name: 'Smoke Yarn B', unit: 'kg' },
  });
  const multiPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [
        { itemId: item.id, quantity: 10, unitPrice: 1 },
        { itemId: itemB.id, quantity: 6, unitPrice: 2 },
      ],
    },
  });
  results.push({
    step: 'create-multi-line-po',
    ok: multiPo.status === 'DRAFT' && multiPo.lines?.length === 2,
    lines: multiPo.lines?.length,
  });
  await submitAndApprovePurchaseOrder(token, multiPo.id);
  const lineA = multiPo.lines[0];
  const lineB = multiPo.lines[1];
  const partialPo = await req(`/purchase-orders/${multiPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: lineA.id, quantity: 4 }],
    },
  });
  results.push({
    step: 'partial-receive-po',
    ok:
      partialPo.status === 'PARTIALLY_RECEIVED' &&
      Number(partialPo.lines?.find((l) => l.id === lineA.id)?.receivedQuantity) === 4,
    status: partialPo.status,
  });
  const completePo = await req(`/purchase-orders/${multiPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        { lineId: lineA.id, quantity: 6 },
        { lineId: lineB.id, quantity: 6 },
      ],
    },
  });
  results.push({
    step: 'complete-receive-po',
    ok: completePo.status === 'RECEIVED',
    status: completePo.status,
  });

  const multiSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [
        { itemId: item.id, quantity: 5, unitPrice: 1 },
        { itemId: itemB.id, quantity: 3, unitPrice: 2 },
      ],
    },
  });
  const confirmedMultiSo = await submitAndApproveSalesOrder(token, multiSo.id, warehouse.id);
  const soLineA = confirmedMultiSo.lines[0];
  const soLineB = confirmedMultiSo.lines[1];
  const partialSo = await req(`/sales-orders/${multiSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: soLineA.id, quantity: 2 }],
    },
  });
  results.push({
    step: 'partial-ship-so',
    ok:
      partialSo.status === 'PARTIALLY_SHIPPED' &&
      Number(partialSo.lines?.find((l) => l.id === soLineA.id)?.shippedQuantity) === 2,
    status: partialSo.status,
  });
  const completeSo = await req(`/sales-orders/${multiSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [
        { lineId: soLineA.id, quantity: 3 },
        { lineId: soLineB.id, quantity: 3 },
      ],
    },
  });
  results.push({
    step: 'complete-ship-so',
    ok: completeSo.status === 'SHIPPED',
    status: completeSo.status,
  });

  const expectedSalesInvoiceTotal = completeSo.lines.reduce(
    (sum, line) => sum + Number(line.shippedQuantity) * Number(line.unitPrice),
    0,
  );

  const smokeTaxRate = await req('/tax-rates', {
    method: 'POST',
    token,
    body: {
      code: `VAT13-${Date.now().toString(36)}`,
      name: 'Smoke VAT 13%',
      rate: 0.13,
      isDefault: true,
      isActive: true,
    },
  });
  results.push({
    step: 'create-default-tax-rate',
    ok:
      Number(smokeTaxRate.rate) === 0.13 &&
      smokeTaxRate.isDefault === true &&
      smokeTaxRate.isActive === true,
    code: smokeTaxRate.code,
  });

  const expectedSalesTax = splitInclusiveTax(expectedSalesInvoiceTotal, 0.13);

  const salesInvoiceDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: {
      salesOrderId: completeSo.id,
      notes: 'smoke AR',
      taxRateId: smokeTaxRate.id,
    },
  });
  results.push({
    step: 'create-sales-invoice-draft',
    ok:
      salesInvoiceDraft.status === 'DRAFT' &&
      salesInvoiceDraft.salesOrderId === completeSo.id &&
      Number(salesInvoiceDraft.totalAmount) === expectedSalesInvoiceTotal &&
      salesInvoiceDraft.taxRateId === smokeTaxRate.id,
    status: salesInvoiceDraft.status,
    totalAmount: salesInvoiceDraft.totalAmount,
  });

  const salesInvoiceDeleted = await req(`/sales-invoices/${salesInvoiceDraft.id}`, {
    method: 'DELETE',
    token,
  });
  results.push({
    step: 'delete-sales-invoice-draft',
    ok: salesInvoiceDeleted?.ok === true,
  });

  const salesInvoice = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: completeSo.id, taxRateId: smokeTaxRate.id },
  });
  results.push({
    step: 'sales-invoice-default-currency',
    ok: salesInvoice.currency === 'CNY' && Math.abs(Number(salesInvoice.exchangeRate) - 1) < 1e-8,
    currency: salesInvoice.currency,
    exchangeRate: salesInvoice.exchangeRate,
  });
  await req(`/customers/${customer.id}`, {
    method: 'PUT',
    token,
    body: { paymentTermsDays: 30 },
  });
  const issuedSalesInvoice = await submitAndApproveSalesInvoice(token, salesInvoice.id);
  const expectedSalesDueDate = addBusinessDays(issuedSalesInvoice.issuedAt, 30);
  results.push({
    step: 'issue-sales-invoice',
    ok:
      issuedSalesInvoice.status === 'ISSUED' &&
      Number(issuedSalesInvoice.totalAmount) === expectedSalesInvoiceTotal &&
      Number(issuedSalesInvoice.taxAmount) === expectedSalesTax.taxAmount &&
      Number(issuedSalesInvoice.netAmount) === expectedSalesTax.netAmount &&
      Boolean(issuedSalesInvoice.issuedAt) &&
      issuedSalesInvoice.dueDate === expectedSalesDueDate,
    status: issuedSalesInvoice.status,
    taxAmount: issuedSalesInvoice.taxAmount,
    netAmount: issuedSalesInvoice.netAmount,
    dueDate: issuedSalesInvoice.dueDate,
  });

  const glJournalsAfterIssue = await reqPaged(
    `/gl/journals?sourceType=sales_invoice&sourceId=${encodeURIComponent(salesInvoice.id)}`,
    { token },
  );
  const salesInvoiceJournal = glJournalsAfterIssue.items.find(
    (row) => row.sourceType === 'sales_invoice' && row.sourceId === salesInvoice.id,
  );
  const journalDebit = (salesInvoiceJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.debit),
    0,
  );
  const journalCredit = (salesInvoiceJournal?.lines ?? []).reduce(
    (sum, line) => sum + Number(line.credit),
    0,
  );
  results.push({
    step: 'gl-journal-after-sales-invoice-issue',
    ok:
      Boolean(salesInvoiceJournal) &&
      salesInvoiceJournal.status === 'POSTED' &&
      Math.abs(journalDebit - journalCredit) < 0.0001 &&
      Math.abs(journalDebit - expectedSalesInvoiceTotal) < 0.0001 &&
      (salesInvoiceJournal.lines?.length ?? 0) >= 2,
    number: salesInvoiceJournal?.number,
    debit: journalDebit,
    credit: journalCredit,
    lines: salesInvoiceJournal?.lines?.length,
  });

  const glBalancesAfterIssue = await req('/gl/account-balances?pageSize=100', { token });
  const balByCode = new Map(
    (Array.isArray(glBalancesAfterIssue) ? glBalancesAfterIssue : []).map((row) => [row.code, row]),
  );
  results.push({
    step: 'gl-balances-after-sales-invoice-issue',
    ok:
      Number(balByCode.get('1122')?.debitTotal ?? 0) >= expectedSalesInvoiceTotal &&
      Number(balByCode.get('6001')?.creditTotal ?? 0) >= expectedSalesTax.netAmount &&
      Number(balByCode.get('2221')?.creditTotal ?? 0) >= expectedSalesTax.taxAmount,
    arDebit: balByCode.get('1122')?.debitTotal,
    revenueCredit: balByCode.get('6001')?.creditTotal,
    outputTaxCredit: balByCode.get('2221')?.creditTotal,
  });

  let cancelIssuedWithJournalBlocked = false;
  try {
    await req(`/sales-invoices/${salesInvoice.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelIssuedWithJournalBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-issued-sales-invoice-with-journal-blocked',
    ok: cancelIssuedWithJournalBlocked,
  });

  const glAccounts = await req('/gl/accounts?pageSize=100', { token });
  const cashAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '1001',
  );
  const arAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '1122',
  );
  const journalEntryDate = new Date().toISOString().slice(0, 10);
  const periodYear = Number(journalEntryDate.slice(0, 4));
  const periodMonth = Number(journalEntryDate.slice(5, 7));
  const manualJournalDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke manual journal',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 1 },
        { accountId: arAccount.id, credit: 1 },
      ],
    },
  });
  results.push({
    step: 'create-manual-gl-journal-draft',
    ok:
      manualJournalDraft.status === 'DRAFT' &&
      !manualJournalDraft.sourceType &&
      manualJournalDraft.entryDate === journalEntryDate,
    status: manualJournalDraft.status,
    entryDate: manualJournalDraft.entryDate,
  });
  const manualJournalPosted = await submitAndApproveGlJournal(token, manualJournalDraft.id);
  results.push({
    step: 'post-manual-gl-journal',
    ok: manualJournalPosted.status === 'POSTED' && Boolean(manualJournalPosted.postedAt),
    status: manualJournalPosted.status,
  });

  const periods = await req('/accounting-periods/ensure-year', {
    method: 'POST',
    token,
    body: { year: periodYear },
  });
  const currentPeriod = (Array.isArray(periods) ? periods : []).find(
    (row) => row.year === periodYear && row.month === periodMonth,
  );
  results.push({
    step: 'accounting-periods-ensure-year',
    ok:
      Array.isArray(periods) &&
      periods.length === 12 &&
      Boolean(currentPeriod?.id) &&
      currentPeriod.status === 'OPEN',
    year: periodYear,
    month: periodMonth,
    status: currentPeriod?.status,
  });

  const closedPeriod = await req(`/accounting-periods/${currentPeriod.id}/close`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accounting-period-close',
    ok: closedPeriod.status === 'CLOSED' && Boolean(closedPeriod.closedAt),
    status: closedPeriod?.status,
  });

  const blockedPeriodDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke closed-period journal',
      entryDate: journalEntryDate,
      lines: [
        { accountId: cashAccount.id, debit: 2 },
        { accountId: arAccount.id, credit: 2 },
      ],
    },
  });
  let postInClosedPeriodBlocked = false;
  try {
    await req(`/gl/journals/${blockedPeriodDraft.id}/submit`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    postInClosedPeriodBlocked = error.status === 400;
  }
  results.push({
    step: 'post-journal-in-closed-period-blocked',
    ok: postInClosedPeriodBlocked,
  });

  const reopenedPeriod = await req(`/accounting-periods/${currentPeriod.id}/reopen`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'accounting-period-reopen',
    ok: reopenedPeriod.status === 'OPEN' && reopenedPeriod.closedAt == null,
    status: reopenedPeriod?.status,
  });

  const postedAfterReopen = await submitAndApproveGlJournal(token, blockedPeriodDraft.id);
  results.push({
    step: 'post-journal-after-period-reopen',
    ok: postedAfterReopen.status === 'POSTED',
    status: postedAfterReopen?.status,
  });

  const { bankAccount } = await runBankReconSuite({
    req,
    results,
    token,
    cashAccount,
    arAccount,
    journalEntryDate,
    manualJournalPosted,
    postedAfterReopen,
    submitAndApproveGlJournal,
  });

  const reversedJournal = await req(`/gl/journals/${postedAfterReopen.id}/reverse`, {
    method: 'POST',
    token,
    body: {},
  });
  results.push({
    step: 'reverse-gl-journal',
    ok:
      reversedJournal.status === 'POSTED' &&
      reversedJournal.reversesJournalId === postedAfterReopen.id &&
      Number(reversedJournal.lines?.find((l) => l.accountId === cashAccount.id)?.credit) === 2,
    status: reversedJournal?.status,
    reversesJournalId: reversedJournal?.reversesJournalId,
  });

  let reverseTwiceBlocked = false;
  try {
    await req(`/gl/journals/${postedAfterReopen.id}/reverse`, {
      method: 'POST',
      token,
      body: {},
    });
  } catch (error) {
    reverseTwiceBlocked = error.status === 400;
  }
  results.push({
    step: 'reverse-gl-journal-twice-blocked',
    ok: reverseTwiceBlocked,
  });

  const arAgingAfterIssue = await req('/finance/ar-aging', { token });
  const arLineAfterIssue = (arAgingAfterIssue.lines ?? []).find(
    (row) => row.docType === 'sales_invoice' && row.id === salesInvoice.id,
  );
  results.push({
    step: 'finance-ar-aging-after-issue',
    ok:
      Boolean(arLineAfterIssue) &&
      Number(arLineAfterIssue.openAmount) === expectedSalesInvoiceTotal &&
      arLineAfterIssue.dueDate === expectedSalesDueDate &&
      Number(arLineAfterIssue.daysOutstanding) === 0 &&
      arLineAfterIssue.bucket === '0_30' &&
      Number(arAgingAfterIssue.totalOpenAmount) >= expectedSalesInvoiceTotal,
    openAmount: arLineAfterIssue?.openAmount,
    dueDate: arLineAfterIssue?.dueDate,
    daysOutstanding: arLineAfterIssue?.daysOutstanding,
    bucket: arLineAfterIssue?.bucket,
  });

  const dashboardAfterAr = await req('/dashboard/summary', { token });
  results.push({
    step: 'dashboard-summary-ar-open',
    ok:
      Number(dashboardAfterAr.finance?.arOpenCount) >= 1 &&
      Number(dashboardAfterAr.finance?.arOpenAmount) >= expectedSalesInvoiceTotal &&
      typeof dashboardAfterAr.purchase?.submitted === 'number' &&
      typeof dashboardAfterAr.sales?.confirmed === 'number' &&
      typeof dashboardAfterAr.inventory?.reorderSuggestionCount === 'number',
    arOpenCount: dashboardAfterAr.finance?.arOpenCount,
    arOpenAmount: dashboardAfterAr.finance?.arOpenAmount,
  });

  let unshipWithActiveInvoiceBlocked = false;
  try {
    await req(`/sales-orders/${completeSo.id}/unship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unshipWithActiveInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'unship-with-active-invoice-blocked',
    ok: unshipWithActiveInvoiceBlocked,
  });

  let duplicateSalesInvoiceBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: completeSo.id },
    });
  } catch (error) {
    duplicateSalesInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-sales-invoice-blocked',
    ok: duplicateSalesInvoiceBlocked,
  });

  const partialArPayAmount = Number((expectedSalesInvoiceTotal / 2).toFixed(4));
  const remainderArPayAmount = Number((expectedSalesInvoiceTotal - partialArPayAmount).toFixed(4));
  const customerAdvance = await req('/customer-advances', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      amount: partialArPayAmount,
      bankAccountId: bankAccount.id,
      notes: 'smoke customer advance',
    },
  });
  results.push({
    step: 'create-customer-advance',
    ok:
      customerAdvance.status === 'POSTED' &&
      Number(customerAdvance.amount) === partialArPayAmount &&
      Number(customerAdvance.appliedAmount) === 0,
    status: customerAdvance.status,
    amount: customerAdvance.amount,
  });

  const customerAdvanceJournals = await reqPaged(
    `/gl/journals?sourceType=customer_advance&sourceId=${encodeURIComponent(customerAdvance.id)}`,
    { token },
  );
  const customerAdvanceJournal = customerAdvanceJournals.items.find(
    (row) => row.sourceType === 'customer_advance' && row.sourceId === customerAdvance.id,
  );
  const customerAdvanceAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '2203',
  );
  const advanceHas2203 = (customerAdvanceJournal?.lines ?? []).some(
    (line) => line.accountId === customerAdvanceAccount?.id && Number(line.credit) > 0,
  );
  results.push({
    step: 'gl-journal-customer-advance-2203',
    ok:
      Boolean(customerAdvanceJournal) &&
      customerAdvanceJournal.status === 'POSTED' &&
      advanceHas2203,
    number: customerAdvanceJournal?.number,
  });

  const appliedCustomerAdvance = await req(`/customer-advances/${customerAdvance.id}/apply`, {
    method: 'POST',
    token,
    body: {
      salesInvoiceId: salesInvoice.id,
      amount: partialArPayAmount,
    },
  });
  const partiallyPaidSalesInvoice = await req(`/sales-invoices/${salesInvoice.id}`, { token });
  results.push({
    step: 'apply-customer-advance-to-sales-invoice',
    ok:
      appliedCustomerAdvance.status === 'APPLIED' &&
      Number(appliedCustomerAdvance.appliedAmount) === partialArPayAmount &&
      partiallyPaidSalesInvoice.status === 'PARTIALLY_PAID' &&
      Number(partiallyPaidSalesInvoice.paidAmount) === partialArPayAmount,
    advanceStatus: appliedCustomerAdvance.status,
    invoiceStatus: partiallyPaidSalesInvoice.status,
    paidAmount: partiallyPaidSalesInvoice.paidAmount,
  });

  const arAgingAfterPartial = await req('/finance/ar-aging', { token });
  const arLineAfterPartial = (arAgingAfterPartial.lines ?? []).find(
    (row) => row.docType === 'sales_invoice' && row.id === salesInvoice.id,
  );
  results.push({
    step: 'finance-ar-aging-after-advance-apply',
    ok:
      Boolean(arLineAfterPartial) &&
      Number(arLineAfterPartial.paidAmount) === partialArPayAmount &&
      Number(arLineAfterPartial.openAmount) === remainderArPayAmount &&
      arLineAfterPartial.status === 'PARTIALLY_PAID',
    paidAmount: arLineAfterPartial?.paidAmount,
    openAmount: arLineAfterPartial?.openAmount,
  });

  let customerAdvanceOverApplyBlocked = false;
  const excessCustomerAdvance = await req('/customer-advances', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      amount: Number((remainderArPayAmount + 1).toFixed(4)),
      notes: 'smoke excess advance',
    },
  });
  try {
    await req(`/customer-advances/${excessCustomerAdvance.id}/apply`, {
      method: 'POST',
      token,
      body: {
        salesInvoiceId: salesInvoice.id,
        amount: Number((remainderArPayAmount + 1).toFixed(4)),
      },
    });
  } catch (error) {
    customerAdvanceOverApplyBlocked = error.status === 400;
  }
  await req(`/customer-advances/${excessCustomerAdvance.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'customer-advance-over-apply-blocked',
    ok: customerAdvanceOverApplyBlocked,
  });

  const paidSalesInvoice = await req(`/sales-invoices/${salesInvoice.id}/payments`, {
    method: 'POST',
    token,
    body: {
      amount: remainderArPayAmount,
      bankAccountId: bankAccount.id,
    },
  });
  results.push({
    step: 'pay-sales-invoice-with-bank',
    ok:
      paidSalesInvoice.status === 'PAID' &&
      Number(paidSalesInvoice.paidAmount) === expectedSalesInvoiceTotal &&
      paidSalesInvoice.payments?.some((row) => row.bankAccountId === bankAccount.id),
    status: paidSalesInvoice.status,
    paidAmount: paidSalesInvoice.paidAmount,
  });

  const salesCashPayment = (paidSalesInvoice.payments ?? []).find(
    (row) => row.bankAccountId === bankAccount.id && !row.reversedAt,
  );
  const reversedSalesPayment = await req(
    `/sales-invoices/${salesInvoice.id}/payments/${salesCashPayment.id}/reverse`,
    { method: 'POST', token },
  );
  const salesPaymentAfterReverse = (reversedSalesPayment.payments ?? []).find(
    (row) => row.id === salesCashPayment.id,
  );
  const salesPaymentReverseJournal = (
    await reqPaged(
      `/gl/journals?sourceType=sales_payment&sourceId=${encodeURIComponent(salesCashPayment.id)}`,
      { token },
    )
  ).items.find((row) => row.sourceType === 'sales_payment' && row.sourceId === salesCashPayment.id);
  const salesPaymentReversalJournal = salesPaymentReverseJournal
    ? (
        await reqPaged(
          `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(salesPaymentReverseJournal.id)}`,
          { token },
        )
      ).items.find(
        (row) =>
          row.sourceType === 'journal_reverse' &&
          row.sourceId === salesPaymentReverseJournal.id &&
          row.reversesJournalId === salesPaymentReverseJournal.id,
      )
    : undefined;
  results.push({
    step: 'reverse-sales-invoice-payment',
    ok:
      reversedSalesPayment.status === 'PARTIALLY_PAID' &&
      Number(reversedSalesPayment.paidAmount) === partialArPayAmount &&
      Boolean(salesPaymentAfterReverse?.reversedAt) &&
      Boolean(salesPaymentReverseJournal) &&
      Boolean(salesPaymentReversalJournal),
    status: reversedSalesPayment.status,
    paidAmount: reversedSalesPayment.paidAmount,
    reversedAt: salesPaymentAfterReverse?.reversedAt,
    reversalJournalId: salesPaymentReversalJournal?.id,
  });

  const arAgingAfterPaymentReverse = await req('/finance/ar-aging', { token });
  const arLineAfterPaymentReverse = (arAgingAfterPaymentReverse.lines ?? []).find(
    (row) => row.docType === 'sales_invoice' && row.id === salesInvoice.id,
  );
  results.push({
    step: 'finance-ar-aging-after-payment-reverse',
    ok:
      Boolean(arLineAfterPaymentReverse) &&
      Number(arLineAfterPaymentReverse.paidAmount) === partialArPayAmount &&
      Number(arLineAfterPaymentReverse.openAmount) === remainderArPayAmount,
    paidAmount: arLineAfterPaymentReverse?.paidAmount,
    openAmount: arLineAfterPaymentReverse?.openAmount,
  });

  const repaidSalesInvoice = await req(`/sales-invoices/${salesInvoice.id}/payments`, {
    method: 'POST',
    token,
    body: {
      amount: remainderArPayAmount,
      bankAccountId: bankAccount.id,
    },
  });
  results.push({
    step: 'repay-sales-invoice-after-reverse',
    ok:
      repaidSalesInvoice.status === 'PAID' &&
      Number(repaidSalesInvoice.paidAmount) === expectedSalesInvoiceTotal,
    status: repaidSalesInvoice.status,
  });

  const arAgingAfterPaid = await req('/finance/ar-aging', { token });
  const arLineAfterPaid = (arAgingAfterPaid.lines ?? []).find(
    (row) => row.docType === 'sales_invoice' && row.id === salesInvoice.id,
  );
  results.push({
    step: 'finance-ar-aging-after-paid-cleared',
    ok: !arLineAfterPaid,
  });

  let cancelPaidSalesInvoiceBlocked = false;
  try {
    await req(`/sales-invoices/${salesInvoice.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelPaidSalesInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-sales-invoice-blocked',
    ok: cancelPaidSalesInvoiceBlocked,
  });

  // P1: a partially shipped order can be invoiced in segments. The second
  // shipment must be invoiceable, while the first invoice total stays fixed.
  // The uninvoiced remainder still counts toward credit exposure.
  const splitInvoiceCustomer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `CUST-SPLIT-${Date.now()}`,
      name: 'Smoke Split Invoice',
      creditLimit: 100,
    },
  });
  const splitInvoiceSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: splitInvoiceCustomer.id,
      lines: [{ itemId: item.id, quantity: 4, unitPrice: 25 }],
    },
  });
  const confirmedSplitSo = await submitAndApproveSalesOrder(token, splitInvoiceSo.id, warehouse.id);
  const splitSoLineId = confirmedSplitSo.lines[0].id;
  const splitShipFirst = await req(`/sales-orders/${splitInvoiceSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: splitSoLineId, quantity: 1 }],
    },
  });
  results.push({
    step: 'ship-first-segment-for-split-invoice',
    ok: splitShipFirst.status === 'PARTIALLY_SHIPPED',
    status: splitShipFirst.status,
  });

  const splitFirstDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: splitInvoiceSo.id },
  });
  results.push({
    step: 'create-first-segment-invoice-draft',
    ok: splitFirstDraft.status === 'DRAFT' && Number(splitFirstDraft.totalAmount) === 25,
    totalAmount: splitFirstDraft.totalAmount,
  });

  let secondDraftBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: splitInvoiceSo.id },
    });
  } catch (error) {
    secondDraftBlocked = error.status === 400;
  }
  results.push({
    step: 'second-draft-invoice-blocked',
    ok: secondDraftBlocked,
  });

  const splitFirstIssued = await submitAndApproveSalesInvoice(token, splitFirstDraft.id);
  results.push({
    step: 'issue-first-segment-invoice',
    ok: splitFirstIssued.status === 'ISSUED' && Number(splitFirstIssued.totalAmount) === 25,
    totalAmount: splitFirstIssued.totalAmount,
  });

  const splitCreditProbe = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: splitInvoiceCustomer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 10 }],
    },
  });
  let splitCreditBlocked = false;
  let splitCreditMessage = '';
  try {
    await req(`/sales-orders/${splitCreditProbe.id}/submit`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
    await approveDocument(token, 'SALES_ORDER', splitCreditProbe.id);
  } catch (error) {
    splitCreditBlocked = error.status === 400;
    splitCreditMessage = apiErrorMessage(error);
  }
  await req(`/sales-orders/${splitCreditProbe.id}/cancel`, { method: 'POST', token });
  results.push({
    step: 'credit-counts-uninvoiced-remainder-after-partial-invoice',
    ok:
      splitCreditBlocked &&
      /credit limit|信用额度/i.test(splitCreditMessage) &&
      /open SO 75|未结销售单 75/i.test(splitCreditMessage),
    message: splitCreditMessage,
  });

  const splitShipRest = await req(`/sales-orders/${splitInvoiceSo.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: splitSoLineId, quantity: 3 }],
    },
  });
  results.push({
    step: 'ship-remaining-after-first-invoice',
    ok:
      splitShipRest.status === 'SHIPPED' && Number(splitShipRest.lines?.[0]?.shippedQuantity) === 4,
    status: splitShipRest.status,
  });

  const splitSecondDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: splitInvoiceSo.id },
  });
  results.push({
    step: 'create-second-segment-invoice-draft',
    ok: splitSecondDraft.status === 'DRAFT' && Number(splitSecondDraft.totalAmount) === 75,
    totalAmount: splitSecondDraft.totalAmount,
  });

  const splitSecondIssued = await submitAndApproveSalesInvoice(token, splitSecondDraft.id);
  results.push({
    step: 'issue-second-segment-invoice',
    ok: splitSecondIssued.status === 'ISSUED' && Number(splitSecondIssued.totalAmount) === 75,
    totalAmount: splitSecondIssued.totalAmount,
  });

  const splitFirstReloaded = await req(`/sales-invoices/${splitFirstDraft.id}`, {
    token,
  });
  results.push({
    step: 'first-invoice-total-unchanged',
    ok: Number(splitFirstReloaded.totalAmount) === 25,
    totalAmount: splitFirstReloaded.totalAmount,
  });

  let fullyInvoicedBlocked = false;
  try {
    await req('/sales-invoices', {
      method: 'POST',
      token,
      body: { salesOrderId: splitInvoiceSo.id },
    });
  } catch (error) {
    fullyInvoicedBlocked = error.status === 400;
  }
  results.push({
    step: 'fully-invoiced-no-extra-invoice',
    ok: fullyInvoicedBlocked,
  });

  const expectedCreditNoteTotal = receivedSr.lines.reduce(
    (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
    0,
  );
  const creditNoteDraft = await req('/sales-credit-notes', {
    method: 'POST',
    token,
    body: { salesReturnId: salesReturn.id, notes: 'smoke CN' },
  });
  results.push({
    step: 'create-sales-credit-note-draft',
    ok:
      creditNoteDraft.status === 'DRAFT' &&
      creditNoteDraft.salesReturnId === salesReturn.id &&
      Number(creditNoteDraft.totalAmount) === expectedCreditNoteTotal,
    status: creditNoteDraft.status,
    totalAmount: creditNoteDraft.totalAmount,
  });

  const issuedCreditNote = await submitAndApproveSalesCreditNote(token, creditNoteDraft.id);
  results.push({
    step: 'issue-sales-credit-note',
    ok:
      issuedCreditNote.status === 'ISSUED' &&
      Number(issuedCreditNote.totalAmount) === expectedCreditNoteTotal &&
      Boolean(issuedCreditNote.issuedAt),
    status: issuedCreditNote.status,
  });

  const arAgingWithCreditNote = await req('/finance/ar-aging', { token });
  const cnAgingLine = arAgingWithCreditNote.lines?.find(
    (line) => line.docType === 'sales_credit_note' && line.id === issuedCreditNote.id,
  );
  results.push({
    step: 'finance-ar-aging-credit-note-signed',
    ok:
      Boolean(cnAgingLine) &&
      Number(cnAgingLine.openAmount) === -expectedCreditNoteTotal &&
      Number(arAgingWithCreditNote.noteOpenAmount) >= expectedCreditNoteTotal - 1e-9 &&
      Number(arAgingWithCreditNote.totalOpenAmount) <=
        Number(arAgingWithCreditNote.invoiceOpenAmount) + 1e-9,
    openAmount: cnAgingLine?.openAmount,
    noteOpenAmount: arAgingWithCreditNote.noteOpenAmount,
    invoiceOpenAmount: arAgingWithCreditNote.invoiceOpenAmount,
    totalOpenAmount: arAgingWithCreditNote.totalOpenAmount,
  });

  const salesReturnInvoice = await req(`/sales-invoices/${salesReturnInvoiceDraft.id}`, { token });
  const srInvoiceOpen = round4(
    Number(salesReturnInvoice.totalAmount) - Number(salesReturnInvoice.paidAmount),
  );
  const cnApplyAmount = Number(Math.min(expectedCreditNoteTotal / 2, srInvoiceOpen).toFixed(4));
  const appliedCreditNote = await req(`/sales-credit-notes/${issuedCreditNote.id}/apply`, {
    method: 'POST',
    token,
    body: {
      salesInvoiceId: salesReturnInvoice.id,
      amount: cnApplyAmount,
    },
  });
  const srInvoiceAfterCnApply = await req(`/sales-invoices/${salesReturnInvoice.id}`, { token });
  results.push({
    step: 'apply-sales-credit-note-to-invoice',
    ok:
      Number(appliedCreditNote.paidAmount) === cnApplyAmount &&
      (appliedCreditNote.applications?.length ?? 0) >= 1 &&
      Number(srInvoiceAfterCnApply.paidAmount) ===
        round4(Number(salesReturnInvoice.paidAmount) + cnApplyAmount),
    cnPaidAmount: appliedCreditNote.paidAmount,
    invoicePaidAmount: srInvoiceAfterCnApply.paidAmount,
  });

  const arAgingAfterCnApply = await req('/finance/ar-aging', { token });
  const cnAgingAfterApply = (arAgingAfterCnApply.lines ?? []).find(
    (line) => line.docType === 'sales_credit_note' && line.id === issuedCreditNote.id,
  );
  const siAgingAfterCnApply = (arAgingAfterCnApply.lines ?? []).find(
    (line) => line.docType === 'sales_invoice' && line.id === salesReturnInvoice.id,
  );
  const expectedCnOpenAfterApply = round4(expectedCreditNoteTotal - cnApplyAmount);
  const expectedSiOpenAfterApply = round4(srInvoiceOpen - cnApplyAmount);
  results.push({
    step: 'finance-ar-aging-after-credit-note-apply',
    ok:
      Boolean(cnAgingAfterApply) &&
      Number(cnAgingAfterApply.openAmount) === -expectedCnOpenAfterApply &&
      (expectedSiOpenAfterApply < 1e-9
        ? !siAgingAfterCnApply
        : Boolean(siAgingAfterCnApply) &&
          Number(siAgingAfterCnApply.openAmount) === expectedSiOpenAfterApply),
    cnOpenAmount: cnAgingAfterApply?.openAmount,
    siOpenAmount: siAgingAfterCnApply?.openAmount,
  });

  let cnOverApplyBlocked = false;
  try {
    await req(`/sales-credit-notes/${issuedCreditNote.id}/apply`, {
      method: 'POST',
      token,
      body: {
        salesInvoiceId: salesReturnInvoice.id,
        amount: Number((expectedCnOpenAfterApply + 1).toFixed(4)),
      },
    });
  } catch (error) {
    cnOverApplyBlocked = error.status === 400;
  }
  results.push({
    step: 'sales-credit-note-over-apply-blocked',
    ok: cnOverApplyBlocked,
  });

  let duplicateCreditNoteBlocked = false;
  try {
    await req('/sales-credit-notes', {
      method: 'POST',
      token,
      body: { salesReturnId: salesReturn.id },
    });
  } catch (error) {
    duplicateCreditNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-sales-credit-note-blocked',
    ok: duplicateCreditNoteBlocked,
  });

  let cancelIssuedCreditNoteWithJournalBlocked = false;
  try {
    await req(`/sales-credit-notes/${creditNoteDraft.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelIssuedCreditNoteWithJournalBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-issued-sales-credit-note-with-journal-blocked',
    ok: cancelIssuedCreditNoteWithJournalBlocked,
  });

  const creditNote = appliedCreditNote;
  const cnOpenAfterApply = round4(expectedCreditNoteTotal - Number(creditNote.paidAmount));
  const partialCnRefund = Number((cnOpenAfterApply / 2).toFixed(4));
  const remainderCnRefund = Number((cnOpenAfterApply - partialCnRefund).toFixed(4));
  const partiallyRefundedCn = await req(`/sales-credit-notes/${creditNote.id}/payments`, {
    method: 'POST',
    token,
    body: { amount: partialCnRefund, notes: 'partial CN refund' },
  });
  results.push({
    step: 'partial-refund-sales-credit-note',
    ok:
      partiallyRefundedCn.status === 'PARTIALLY_PAID' &&
      Number(partiallyRefundedCn.paidAmount) ===
        round4(Number(creditNote.paidAmount) + partialCnRefund),
    status: partiallyRefundedCn.status,
    paidAmount: partiallyRefundedCn.paidAmount,
  });

  const paidCreditNote = await req(`/sales-credit-notes/${creditNote.id}/payments`, {
    method: 'POST',
    token,
    body: {
      amount: remainderCnRefund,
      bankAccountId: bankAccount.id,
    },
  });
  results.push({
    step: 'refund-sales-credit-note-with-bank',
    ok:
      paidCreditNote.status === 'PAID' &&
      Number(paidCreditNote.paidAmount) === expectedCreditNoteTotal &&
      paidCreditNote.payments?.some((row) => row.bankAccountId === bankAccount.id),
    status: paidCreditNote.status,
    paidAmount: paidCreditNote.paidAmount,
  });

  let cancelPaidCreditNoteBlocked = false;
  try {
    await req(`/sales-credit-notes/${creditNote.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelPaidCreditNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-sales-credit-note-blocked',
    ok: cancelPaidCreditNoteBlocked,
  });

  const expectedPurchaseInvoiceTotal = completePo.lines.reduce(
    (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
    0,
  );
  await req(`/vendors/${vendor.id}`, {
    method: 'PUT',
    token,
    body: { paymentTermsDays: 15 },
  });
  const purchaseInvoice = await req('/purchase-invoices', {
    method: 'POST',
    token,
    body: { purchaseOrderId: completePo.id, notes: 'smoke AP' },
  });
  results.push({
    step: 'purchase-invoice-lines-seeded',
    ok:
      Array.isArray(purchaseInvoice.lines) &&
      purchaseInvoice.lines.length > 0 &&
      Number(purchaseInvoice.totalAmount) === expectedPurchaseInvoiceTotal,
    lineCount: purchaseInvoice.lines?.length,
    totalAmount: purchaseInvoice.totalAmount,
  });

  let purchaseInvoiceMatchQtyBlocked = false;
  try {
    await req(`/purchase-invoices/${purchaseInvoice.id}`, {
      method: 'PUT',
      token,
      body: {
        lines: (purchaseInvoice.lines ?? []).map((line) => ({
          purchaseOrderLineId: line.purchaseOrderLineId,
          quantity: Number((Number(line.quantity) + 0.01).toFixed(4)),
          unitPrice: Number(line.unitPrice),
        })),
      },
    });
  } catch (error) {
    purchaseInvoiceMatchQtyBlocked = error.status === 400;
  }
  results.push({
    step: 'purchase-invoice-match-qty-blocked',
    ok: purchaseInvoiceMatchQtyBlocked,
  });

  let purchaseInvoiceMatchPriceBlocked = false;
  try {
    await req(`/purchase-invoices/${purchaseInvoice.id}`, {
      method: 'PUT',
      token,
      body: {
        lines: (purchaseInvoice.lines ?? []).map((line) => ({
          purchaseOrderLineId: line.purchaseOrderLineId,
          quantity: Number(line.quantity),
          unitPrice: Number((Number(line.unitPrice) * 1.1).toFixed(4)),
        })),
      },
    });
  } catch (error) {
    purchaseInvoiceMatchPriceBlocked = error.status === 400;
  }
  results.push({
    step: 'purchase-invoice-match-price-blocked',
    ok: purchaseInvoiceMatchPriceBlocked,
  });

  const priceWithinTol = await req(`/purchase-invoices/${purchaseInvoice.id}`, {
    method: 'PUT',
    token,
    body: {
      lines: (purchaseInvoice.lines ?? []).map((line) => ({
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantity: Number(line.quantity),
        unitPrice: Number((Number(line.unitPrice) * 1.01).toFixed(4)),
      })),
    },
  });
  results.push({
    step: 'purchase-invoice-match-price-within-tol',
    ok:
      priceWithinTol.status === 'DRAFT' &&
      Array.isArray(priceWithinTol.lines) &&
      priceWithinTol.lines.length === (purchaseInvoice.lines ?? []).length,
    totalAmount: priceWithinTol.totalAmount,
  });

  // Reset to exact PO prices so later aging/pay assertions stay on expected total.
  await req(`/purchase-invoices/${purchaseInvoice.id}`, {
    method: 'PUT',
    token,
    body: {
      lines: (purchaseInvoice.lines ?? []).map((line) => ({
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
      })),
    },
  });

  const issuedPurchaseInvoice = await submitAndApprovePurchaseInvoice(token, purchaseInvoice.id);
  const expectedPurchaseDueDate = addBusinessDays(issuedPurchaseInvoice.issuedAt, 15);
  results.push({
    step: 'issue-purchase-invoice',
    ok:
      issuedPurchaseInvoice.status === 'ISSUED' &&
      Number(issuedPurchaseInvoice.totalAmount) === expectedPurchaseInvoiceTotal &&
      Boolean(issuedPurchaseInvoice.issuedAt) &&
      issuedPurchaseInvoice.dueDate === expectedPurchaseDueDate,
    status: issuedPurchaseInvoice.status,
    totalAmount: issuedPurchaseInvoice.totalAmount,
    dueDate: issuedPurchaseInvoice.dueDate,
  });

  const apAgingAfterIssue = await req('/finance/ap-aging', { token });
  const apLineAfterIssue = (apAgingAfterIssue.lines ?? []).find(
    (row) => row.docType === 'purchase_invoice' && row.id === issuedPurchaseInvoice.id,
  );
  results.push({
    step: 'finance-ap-aging-after-issue',
    ok:
      Boolean(apLineAfterIssue) &&
      Number(apLineAfterIssue.openAmount) === expectedPurchaseInvoiceTotal &&
      apLineAfterIssue.dueDate === expectedPurchaseDueDate &&
      Number(apLineAfterIssue.daysOutstanding) === 0 &&
      apLineAfterIssue.bucket === '0_30',
    openAmount: apLineAfterIssue?.openAmount,
    dueDate: apLineAfterIssue?.dueDate,
    daysOutstanding: apLineAfterIssue?.daysOutstanding,
    bucket: apLineAfterIssue?.bucket,
  });

  let unreceiveWithActiveInvoiceBlocked = false;
  try {
    await req(`/purchase-orders/${completePo.id}/unreceive`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    unreceiveWithActiveInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'unreceive-with-active-invoice-blocked',
    ok: unreceiveWithActiveInvoiceBlocked,
  });

  let duplicatePurchaseInvoiceBlocked = false;
  try {
    await req('/purchase-invoices', {
      method: 'POST',
      token,
      body: { purchaseOrderId: completePo.id },
    });
  } catch (error) {
    duplicatePurchaseInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-purchase-invoice-blocked',
    ok: duplicatePurchaseInvoiceBlocked,
  });

  const partialApPayAmount = Number((expectedPurchaseInvoiceTotal / 2).toFixed(4));
  const remainderApPayAmount = Number(
    (expectedPurchaseInvoiceTotal - partialApPayAmount).toFixed(4),
  );
  const vendorAdvance = await req('/vendor-advances', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      amount: partialApPayAmount,
      bankAccountId: bankAccount.id,
      notes: 'smoke vendor advance',
    },
  });
  results.push({
    step: 'create-vendor-advance',
    ok:
      vendorAdvance.status === 'POSTED' &&
      Number(vendorAdvance.amount) === partialApPayAmount &&
      Number(vendorAdvance.appliedAmount) === 0,
    status: vendorAdvance.status,
    amount: vendorAdvance.amount,
  });

  const vendorAdvanceJournals = await reqPaged(
    `/gl/journals?sourceType=vendor_advance&sourceId=${encodeURIComponent(vendorAdvance.id)}`,
    { token },
  );
  const vendorAdvanceJournal = vendorAdvanceJournals.items.find(
    (row) => row.sourceType === 'vendor_advance' && row.sourceId === vendorAdvance.id,
  );
  const vendorAdvanceAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '1123',
  );
  const advanceHas1123 = (vendorAdvanceJournal?.lines ?? []).some(
    (line) => line.accountId === vendorAdvanceAccount?.id && Number(line.debit) > 0,
  );
  results.push({
    step: 'gl-journal-vendor-advance-1123',
    ok: Boolean(vendorAdvanceJournal) && vendorAdvanceJournal.status === 'POSTED' && advanceHas1123,
    number: vendorAdvanceJournal?.number,
  });

  const appliedVendorAdvance = await req(`/vendor-advances/${vendorAdvance.id}/apply`, {
    method: 'POST',
    token,
    body: {
      purchaseInvoiceId: purchaseInvoice.id,
      amount: partialApPayAmount,
    },
  });
  const partiallyPaidPurchaseInvoice = await req(`/purchase-invoices/${purchaseInvoice.id}`, {
    token,
  });
  results.push({
    step: 'apply-vendor-advance-to-purchase-invoice',
    ok:
      appliedVendorAdvance.status === 'APPLIED' &&
      Number(appliedVendorAdvance.appliedAmount) === partialApPayAmount &&
      partiallyPaidPurchaseInvoice.status === 'PARTIALLY_PAID' &&
      Number(partiallyPaidPurchaseInvoice.paidAmount) === partialApPayAmount,
    advanceStatus: appliedVendorAdvance.status,
    invoiceStatus: partiallyPaidPurchaseInvoice.status,
    paidAmount: partiallyPaidPurchaseInvoice.paidAmount,
  });

  const apAgingAfterPartialPay = await req('/finance/ap-aging', { token });
  const apLineAfterPartialPay = (apAgingAfterPartialPay.lines ?? []).find(
    (row) => row.docType === 'purchase_invoice' && row.id === issuedPurchaseInvoice.id,
  );
  results.push({
    step: 'finance-ap-aging-after-advance-apply',
    ok:
      Boolean(apLineAfterPartialPay) &&
      Number(apLineAfterPartialPay.paidAmount) === partialApPayAmount &&
      Number(apLineAfterPartialPay.openAmount) === remainderApPayAmount,
    paidAmount: apLineAfterPartialPay?.paidAmount,
    openAmount: apLineAfterPartialPay?.openAmount,
  });

  let vendorAdvanceOverApplyBlocked = false;
  const excessVendorAdvance = await req('/vendor-advances', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      amount: Number((remainderApPayAmount + 1).toFixed(4)),
      notes: 'smoke excess vendor advance',
    },
  });
  try {
    await req(`/vendor-advances/${excessVendorAdvance.id}/apply`, {
      method: 'POST',
      token,
      body: {
        purchaseInvoiceId: purchaseInvoice.id,
        amount: Number((remainderApPayAmount + 1).toFixed(4)),
      },
    });
  } catch (error) {
    vendorAdvanceOverApplyBlocked = error.status === 400;
  }
  await req(`/vendor-advances/${excessVendorAdvance.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'vendor-advance-over-apply-blocked',
    ok: vendorAdvanceOverApplyBlocked,
  });

  const paidPurchaseInvoice = await req(`/purchase-invoices/${purchaseInvoice.id}/payments`, {
    method: 'POST',
    token,
    body: {
      amount: remainderApPayAmount,
      bankAccountId: bankAccount.id,
    },
  });
  results.push({
    step: 'pay-purchase-invoice-with-bank',
    ok:
      paidPurchaseInvoice.status === 'PAID' &&
      Number(paidPurchaseInvoice.paidAmount) === expectedPurchaseInvoiceTotal &&
      paidPurchaseInvoice.payments?.some((row) => row.bankAccountId === bankAccount.id),
    status: paidPurchaseInvoice.status,
    paidAmount: paidPurchaseInvoice.paidAmount,
  });

  const purchaseCashPayment = (paidPurchaseInvoice.payments ?? []).find(
    (row) => row.bankAccountId === bankAccount.id && !row.reversedAt,
  );
  const reversedPurchasePayment = await req(
    `/purchase-invoices/${purchaseInvoice.id}/payments/${purchaseCashPayment.id}/reverse`,
    { method: 'POST', token },
  );
  const purchasePaymentAfterReverse = (reversedPurchasePayment.payments ?? []).find(
    (row) => row.id === purchaseCashPayment.id,
  );
  const purchasePaymentOriginalJournal = (
    await reqPaged(
      `/gl/journals?sourceType=purchase_payment&sourceId=${encodeURIComponent(purchaseCashPayment.id)}`,
      { token },
    )
  ).items.find(
    (row) => row.sourceType === 'purchase_payment' && row.sourceId === purchaseCashPayment.id,
  );
  const purchasePaymentReversalJournal = purchasePaymentOriginalJournal
    ? (
        await reqPaged(
          `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(purchasePaymentOriginalJournal.id)}`,
          { token },
        )
      ).items.find(
        (row) =>
          row.sourceType === 'journal_reverse' &&
          row.sourceId === purchasePaymentOriginalJournal.id &&
          row.reversesJournalId === purchasePaymentOriginalJournal.id,
      )
    : undefined;
  results.push({
    step: 'reverse-purchase-invoice-payment',
    ok:
      reversedPurchasePayment.status === 'PARTIALLY_PAID' &&
      Number(reversedPurchasePayment.paidAmount) === partialApPayAmount &&
      Boolean(purchasePaymentAfterReverse?.reversedAt) &&
      Boolean(purchasePaymentOriginalJournal) &&
      Boolean(purchasePaymentReversalJournal),
    status: reversedPurchasePayment.status,
    paidAmount: reversedPurchasePayment.paidAmount,
    reversedAt: purchasePaymentAfterReverse?.reversedAt,
    reversalJournalId: purchasePaymentReversalJournal?.id,
  });

  const apAgingAfterPaymentReverse = await req('/finance/ap-aging', { token });
  const apLineAfterPaymentReverse = (apAgingAfterPaymentReverse.lines ?? []).find(
    (row) => row.docType === 'purchase_invoice' && row.id === purchaseInvoice.id,
  );
  results.push({
    step: 'finance-ap-aging-after-payment-reverse',
    ok:
      Boolean(apLineAfterPaymentReverse) &&
      Number(apLineAfterPaymentReverse.paidAmount) === partialApPayAmount &&
      Number(apLineAfterPaymentReverse.openAmount) === remainderApPayAmount,
    paidAmount: apLineAfterPaymentReverse?.paidAmount,
    openAmount: apLineAfterPaymentReverse?.openAmount,
  });

  const repaidPurchaseInvoice = await req(`/purchase-invoices/${purchaseInvoice.id}/payments`, {
    method: 'POST',
    token,
    body: {
      amount: remainderApPayAmount,
      bankAccountId: bankAccount.id,
    },
  });
  results.push({
    step: 'repay-purchase-invoice-after-reverse',
    ok:
      repaidPurchaseInvoice.status === 'PAID' &&
      Number(repaidPurchaseInvoice.paidAmount) === expectedPurchaseInvoiceTotal,
    status: repaidPurchaseInvoice.status,
  });

  let cancelPaidPurchaseInvoiceBlocked = false;
  try {
    await req(`/purchase-invoices/${purchaseInvoice.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelPaidPurchaseInvoiceBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-purchase-invoice-blocked',
    ok: cancelPaidPurchaseInvoiceBlocked,
  });

  // Segment AP invoices: partial receive → bill → more receive → 2nd bill.
  const segPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 10, unitPrice: 5 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, segPo.id);
  const segLine = segPo.lines[0];
  await req(`/purchase-orders/${segPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: segLine.id, quantity: 4 }],
    },
  });
  const segInv1Draft = await req('/purchase-invoices', {
    method: 'POST',
    token,
    body: { purchaseOrderId: segPo.id, notes: 'smoke AP segment 1' },
  });
  await req(`/purchase-invoices/${segInv1Draft.id}/submit`, {
    method: 'POST',
    token,
  });
  let segmentPendingBlocksSecondDraft = false;
  try {
    await req('/purchase-invoices', {
      method: 'POST',
      token,
      body: { purchaseOrderId: segPo.id },
    });
  } catch (error) {
    segmentPendingBlocksSecondDraft = error.status === 400;
  }
  results.push({
    step: 'segment-pending-blocks-second-draft',
    ok: segmentPendingBlocksSecondDraft,
  });
  await approveDocument(token, 'PURCHASE_INVOICE', segInv1Draft.id);
  const segInv1 = await req(`/purchase-invoices/${segInv1Draft.id}`, { token });
  results.push({
    step: 'segment-purchase-invoice-1',
    ok: segInv1.status === 'ISSUED' && Number(segInv1.totalAmount) === 20,
    status: segInv1.status,
    totalAmount: segInv1.totalAmount,
  });
  await req(`/purchase-orders/${segPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: segLine.id, quantity: 6 }],
    },
  });
  const segInv2 = await submitAndApprovePurchaseInvoice(
    token,
    (
      await req('/purchase-invoices', {
        method: 'POST',
        token,
        body: { purchaseOrderId: segPo.id, notes: 'smoke AP segment 2' },
      })
    ).id,
  );
  results.push({
    step: 'segment-purchase-invoice-2',
    ok:
      segInv2.status === 'ISSUED' &&
      Number(segInv2.totalAmount) === 30 &&
      round4(Number(segInv1.totalAmount) + Number(segInv2.totalAmount)) === 50,
    status: segInv2.status,
    totalAmount: segInv2.totalAmount,
  });

  const expectedDebitNoteTotal = completePr.lines.reduce(
    (sum, line) => sum + Number(line.returnedQuantity) * Number(line.unitPrice),
    0,
  );
  const debitNote = await req('/purchase-debit-notes', {
    method: 'POST',
    token,
    body: { purchaseReturnId: purchaseReturn.id, notes: 'smoke DN' },
  });
  const issuedDebitNote = await submitAndApprovePurchaseDebitNote(token, debitNote.id);
  results.push({
    step: 'issue-purchase-debit-note',
    ok:
      issuedDebitNote.status === 'ISSUED' &&
      issuedDebitNote.purchaseReturnId === purchaseReturn.id &&
      Number(issuedDebitNote.totalAmount) === expectedDebitNoteTotal &&
      Boolean(issuedDebitNote.issuedAt),
    status: issuedDebitNote.status,
    totalAmount: issuedDebitNote.totalAmount,
  });

  // Open PI for DN apply (main smoke PI may already be settled).
  const dnApplyPo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 2, unitPrice: 8 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, dnApplyPo.id);
  await req(`/purchase-orders/${dnApplyPo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: dnApplyPo.lines[0].id, quantity: 2 }],
    },
  });
  const dnTargetInvoice = await submitAndApprovePurchaseInvoice(
    token,
    (
      await req('/purchase-invoices', {
        method: 'POST',
        token,
        body: { purchaseOrderId: dnApplyPo.id, notes: 'smoke DN apply target' },
      })
    ).id,
  );
  const dnTargetOpen = round4(
    Number(dnTargetInvoice.totalAmount) - Number(dnTargetInvoice.paidAmount),
  );
  const dnApplyAmount = Number(Math.min(expectedDebitNoteTotal / 2, dnTargetOpen).toFixed(4));
  const appliedDebitNote = await req(`/purchase-debit-notes/${issuedDebitNote.id}/apply`, {
    method: 'POST',
    token,
    body: {
      purchaseInvoiceId: dnTargetInvoice.id,
      amount: dnApplyAmount,
    },
  });
  const dnTargetAfterApply = await req(`/purchase-invoices/${dnTargetInvoice.id}`, { token });
  results.push({
    step: 'apply-purchase-debit-note-to-invoice',
    ok:
      Number(appliedDebitNote.paidAmount) === dnApplyAmount &&
      (appliedDebitNote.applications?.length ?? 0) >= 1 &&
      Number(dnTargetAfterApply.paidAmount) ===
        round4(Number(dnTargetInvoice.paidAmount) + dnApplyAmount),
    dnPaidAmount: appliedDebitNote.paidAmount,
    invoicePaidAmount: dnTargetAfterApply.paidAmount,
  });

  const apAgingAfterDnApply = await req('/finance/ap-aging', { token });
  const dnAgingAfterApply = (apAgingAfterDnApply.lines ?? []).find(
    (line) => line.docType === 'purchase_debit_note' && line.id === issuedDebitNote.id,
  );
  const piAgingAfterDnApply = (apAgingAfterDnApply.lines ?? []).find(
    (line) => line.docType === 'purchase_invoice' && line.id === dnTargetInvoice.id,
  );
  const expectedDnOpenAfterApply = round4(expectedDebitNoteTotal - dnApplyAmount);
  const expectedPiOpenAfterApply = round4(dnTargetOpen - dnApplyAmount);
  results.push({
    step: 'finance-ap-aging-after-debit-note-apply',
    ok:
      Boolean(dnAgingAfterApply) &&
      Number(dnAgingAfterApply.openAmount) === -expectedDnOpenAfterApply &&
      (expectedPiOpenAfterApply < 1e-9
        ? !piAgingAfterDnApply
        : Boolean(piAgingAfterDnApply) &&
          Number(piAgingAfterDnApply.openAmount) === expectedPiOpenAfterApply),
    dnOpenAmount: dnAgingAfterApply?.openAmount,
    piOpenAmount: piAgingAfterDnApply?.openAmount,
  });

  let dnOverApplyBlocked = false;
  try {
    await req(`/purchase-debit-notes/${issuedDebitNote.id}/apply`, {
      method: 'POST',
      token,
      body: {
        purchaseInvoiceId: dnTargetInvoice.id,
        amount: Number((expectedDnOpenAfterApply + 1).toFixed(4)),
      },
    });
  } catch (error) {
    dnOverApplyBlocked = error.status === 400;
  }
  results.push({
    step: 'purchase-debit-note-over-apply-blocked',
    ok: dnOverApplyBlocked,
  });

  const lockTenant = await req('/tenants/current', { token });
  const tenantAfterSameSourceOn = await req('/tenants/current', {
    method: 'PUT',
    token,
    body: {
      baseCurrency: lockTenant.baseCurrency || 'CNY',
      cnDnRequireSameSource: true,
    },
  });
  results.push({
    step: 'tenant-cn-dn-require-same-source-on',
    ok: tenantAfterSameSourceOn?.cnDnRequireSameSource === true,
    flag: tenantAfterSameSourceOn?.cnDnRequireSameSource,
  });

  let dnCrossSourceBlocked = false;
  try {
    await req(`/purchase-debit-notes/${issuedDebitNote.id}/apply`, {
      method: 'POST',
      token,
      body: {
        purchaseInvoiceId: dnTargetInvoice.id,
        amount: Number(Math.min(expectedDnOpenAfterApply, 0.01).toFixed(4)),
      },
    });
  } catch (error) {
    dnCrossSourceBlocked = error.status === 400;
  }
  results.push({
    step: 'purchase-debit-note-cross-source-blocked-when-required',
    ok: dnCrossSourceBlocked && expectedDnOpenAfterApply > 1e-9,
    remaining: expectedDnOpenAfterApply,
  });

  // Same-source apply under lock: dedicated PO → receive → PI → PR → DN → apply onto that PI.
  const sameSourcePo = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 12 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, sameSourcePo.id);
  await req(`/purchase-orders/${sameSourcePo.id}/receive`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: sameSourcePo.lines[0].id, quantity: 1 }],
    },
  });
  const sameSourcePi = await submitAndApprovePurchaseInvoice(
    token,
    (
      await req('/purchase-invoices', {
        method: 'POST',
        token,
        body: { purchaseOrderId: sameSourcePo.id, notes: 'smoke DN same-source PI' },
      })
    ).id,
  );
  const sameSourcePr = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      purchaseOrderId: sameSourcePo.id,
      reason: 'smoke DN same-source return',
      lines: [
        {
          itemId: item.id,
          quantity: 1,
          unitPrice: 12,
          purchaseOrderLineId: sameSourcePo.lines[0].id,
        },
      ],
    },
  });
  await submitAndApprovePurchaseReturn(token, sameSourcePr.id);
  await req(`/purchase-returns/${sameSourcePr.id}/return`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: sameSourcePr.lines[0].id, quantity: 1 }],
    },
  });
  const sameSourceDn = await submitAndApprovePurchaseDebitNote(
    token,
    (
      await req('/purchase-debit-notes', {
        method: 'POST',
        token,
        body: { purchaseReturnId: sameSourcePr.id, notes: 'smoke DN same-source' },
      })
    ).id,
  );
  const sameSourceApplied = await req(`/purchase-debit-notes/${sameSourceDn.id}/apply`, {
    method: 'POST',
    token,
    body: {
      purchaseInvoiceId: sameSourcePi.id,
      amount: Number(sameSourceDn.totalAmount),
    },
  });
  results.push({
    step: 'purchase-debit-note-same-source-allowed-when-required',
    ok:
      sameSourceDn.purchaseOrderId === sameSourcePo.id &&
      sameSourcePi.purchaseOrderId === sameSourcePo.id &&
      Number(sameSourceApplied.paidAmount) === Number(sameSourceDn.totalAmount) &&
      (sameSourceApplied.applications?.length ?? 0) >= 1,
    notePo: sameSourceDn.purchaseOrderId,
    invoicePo: sameSourcePi.purchaseOrderId,
    paidAmount: sameSourceApplied.paidAmount,
  });

  const tenantAfterSameSourceOff = await req('/tenants/current', {
    method: 'PUT',
    token,
    body: {
      baseCurrency: lockTenant.baseCurrency || 'CNY',
      cnDnRequireSameSource: false,
    },
  });
  results.push({
    step: 'tenant-cn-dn-require-same-source-off',
    ok: tenantAfterSameSourceOff?.cnDnRequireSameSource === false,
    flag: tenantAfterSameSourceOff?.cnDnRequireSameSource,
  });

  let duplicateDebitNoteBlocked = false;
  try {
    await req('/purchase-debit-notes', {
      method: 'POST',
      token,
      body: { purchaseReturnId: purchaseReturn.id },
    });
  } catch (error) {
    duplicateDebitNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-purchase-debit-note-blocked',
    ok: duplicateDebitNoteBlocked,
  });

  const paidDebitNote = await req(`/purchase-debit-notes/${debitNote.id}/payments`, {
    method: 'POST',
    token,
    body: { amount: expectedDnOpenAfterApply },
  });
  results.push({
    step: 'pay-purchase-debit-note',
    ok:
      paidDebitNote.status === 'PAID' &&
      Number(paidDebitNote.paidAmount) === expectedDebitNoteTotal,
    status: paidDebitNote.status,
    paidAmount: paidDebitNote.paidAmount,
  });

  let cancelPaidDebitNoteBlocked = false;
  try {
    await req(`/purchase-debit-notes/${debitNote.id}/cancel`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    cancelPaidDebitNoteBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-paid-purchase-debit-note-blocked',
    ok: cancelPaidDebitNoteBlocked,
  });

  const levelsBeforeShortage = await req(
    `/stock-levels?itemId=${encodeURIComponent(item.id)}&warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const availableBeforeShortage = sumStockAvailable(levelsBeforeShortage, item.id, warehouse.id);
  const shortageNeed = availableBeforeShortage + 3;
  const shortageSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: shortageNeed, unitPrice: 9 }],
    },
  });
  const shortagePreview = await req(
    `/sales-orders/${shortageSo.id}/purchase-shortage?warehouseId=${encodeURIComponent(warehouse.id)}`,
    { token },
  );
  const shortageLine = shortagePreview.lines?.find((line) => line.itemId === item.id);
  results.push({
    step: 'sales-order-purchase-shortage',
    ok:
      shortagePreview.salesOrderId === shortageSo.id &&
      Number(shortageLine?.shortageQuantity) === 3 &&
      Number(shortageLine?.openQuantity) === shortageNeed,
    shortageQuantity: shortageLine?.shortageQuantity,
    availableQuantity: shortageLine?.availableQuantity,
  });

  const linkedPo = await req(`/sales-orders/${shortageSo.id}/purchase-orders`, {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
    },
  });
  results.push({
    step: 'create-po-from-sales-shortage',
    ok:
      linkedPo.status === 'DRAFT' &&
      linkedPo.salesOrderId === shortageSo.id &&
      Number(linkedPo.lines?.[0]?.quantity) === 3,
    status: linkedPo.status,
    salesOrderId: linkedPo.salesOrderId,
    quantity: linkedPo.lines?.[0]?.quantity,
  });

  let duplicateShortagePoBlocked = false;
  try {
    await req(`/sales-orders/${shortageSo.id}/purchase-orders`, {
      method: 'POST',
      token,
      body: { vendorId: vendor.id, warehouseId: warehouse.id },
    });
  } catch (error) {
    duplicateShortagePoBlocked = error.status === 400;
  }
  results.push({
    step: 'duplicate-shortage-po-blocked',
    ok: duplicateShortagePoBlocked,
  });

  let cancelSoWithLinkedPoBlocked = false;
  try {
    await req(`/sales-orders/${shortageSo.id}/cancel`, { method: 'POST', token });
  } catch (error) {
    cancelSoWithLinkedPoBlocked = error.status === 400;
  }
  results.push({
    step: 'cancel-so-with-linked-po-blocked',
    ok: cancelSoWithLinkedPoBlocked,
  });

  await submitAndApprovePurchaseOrder(token, linkedPo.id);
  const receivedLinkedPo = await req(`/purchase-orders/${linkedPo.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  results.push({
    step: 'receive-po-from-sales-shortage',
    ok: receivedLinkedPo.status === 'RECEIVED',
    status: receivedLinkedPo.status,
  });

  const confirmedAfterPurchase = await submitAndApproveSalesOrder(
    token,
    shortageSo.id,
    warehouse.id,
  );
  results.push({
    step: 'confirm-so-after-shortage-purchase',
    ok:
      confirmedAfterPurchase.status === 'CONFIRMED' &&
      confirmedAfterPurchase.warehouseId === warehouse.id,
    status: confirmedAfterPurchase.status,
  });

  const cancelGuardSo = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: availableBeforeShortage + 5, unitPrice: 1 }],
    },
  });
  const cancelGuardPo = await req(`/sales-orders/${cancelGuardSo.id}/purchase-orders`, {
    method: 'POST',
    token,
    body: { vendorId: vendor.id, warehouseId: warehouse.id },
  });
  await req(`/purchase-orders/${cancelGuardPo.id}/cancel`, { method: 'POST', token });
  const cancelledGuardSo = await req(`/sales-orders/${cancelGuardSo.id}/cancel`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'cancel-so-after-linked-po-cancelled',
    ok: cancelledGuardSo.status === 'CANCELLED',
    status: cancelledGuardSo.status,
  });

  const { bom } = await runManufacturingSuite({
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
  });

  const { smokeEmployee, hrOrg, meForHr } = await runHrSuite({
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
  });
  await runShiftAnomalyPayrollSuite({
    req,
    reqPaged,
    results,
    token,
    organizationId: hrOrg.id,
    approveDocument,
  });
  const expenseAccount = (Array.isArray(glAccounts) ? glAccounts : []).find(
    (row) => row.code === '6401',
  );

  const monthEndMonth = periodMonth === 1 ? 2 : periodMonth - 1;
  const monthEndYear = periodYear;
  const monthEndMm = String(monthEndMonth).padStart(2, '0');
  const monthEndEntryDate = `${monthEndYear}-${monthEndMm}-15`;
  const monthEndPeriods = await req('/accounting-periods/ensure-year', {
    method: 'POST',
    token,
    body: { year: monthEndYear },
  });
  const monthEndPeriod = (Array.isArray(monthEndPeriods) ? monthEndPeriods : []).find(
    (row) => row.year === monthEndYear && row.month === monthEndMonth,
  );
  if (monthEndPeriod?.status === 'CLOSED') {
    await req(`/accounting-periods/${monthEndPeriod.id}/reopen`, {
      method: 'POST',
      token,
    });
  }
  const monthEndExpenseDraft = await req('/gl/journals', {
    method: 'POST',
    token,
    body: {
      memo: 'smoke month-end expense',
      entryDate: monthEndEntryDate,
      lines: [
        { accountId: expenseAccount.id, debit: 7 },
        { accountId: cashAccount.id, credit: 7 },
      ],
    },
  });
  await submitAndApproveGlJournal(token, monthEndExpenseDraft.id);
  const monthEndClose = await req('/gl/month-end-close', {
    method: 'POST',
    token,
    body: { year: monthEndYear, month: monthEndMonth },
  });
  const monthEndCloseAgain = await req('/gl/month-end-close', {
    method: 'POST',
    token,
    body: { year: monthEndYear, month: monthEndMonth },
  });
  const periodsAfterMonthEnd = await req(`/accounting-periods?year=${monthEndYear}`, { token });
  const periodAfterMonthEnd = (
    Array.isArray(periodsAfterMonthEnd) ? periodsAfterMonthEnd : []
  ).find((row) => row.month === monthEndMonth);
  results.push({
    step: 'gl-month-end-pl-close',
    ok:
      monthEndClose.status === 'POSTED' &&
      monthEndClose.sourceType === 'month_end_pl_close' &&
      monthEndClose.sourceId === `${monthEndYear}-${monthEndMm}` &&
      monthEndCloseAgain.id === monthEndClose.id &&
      periodAfterMonthEnd?.status === 'OPEN',
    number: monthEndClose?.number,
    entryDate: monthEndClose?.entryDate,
    periodStatus: periodAfterMonthEnd?.status,
  });
  const softClosedAfterMonthEnd = await req(`/accounting-periods/${periodAfterMonthEnd.id}/close`, {
    method: 'POST',
    token,
  });
  let postAfterMonthEndSoftCloseBlocked = false;
  try {
    const blockedDraft = await req('/gl/journals', {
      method: 'POST',
      token,
      body: {
        memo: 'smoke after month-end soft close',
        entryDate: monthEndEntryDate,
        lines: [
          { accountId: cashAccount.id, debit: 1 },
          { accountId: arAccount.id, credit: 1 },
        ],
      },
    });
    await req(`/gl/journals/${blockedDraft.id}/submit`, {
      method: 'POST',
      token,
    });
  } catch (error) {
    postAfterMonthEndSoftCloseBlocked = error.status === 400;
  }
  await req(`/accounting-periods/${periodAfterMonthEnd.id}/reopen`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'month-end-then-soft-close-blocks-post',
    ok: softClosedAfterMonthEnd.status === 'CLOSED' && postAfterMonthEndSoftCloseBlocked,
    periodStatus: softClosedAfterMonthEnd?.status,
  });

  const yearEndClose = await req('/gl/year-end-close', {
    method: 'POST',
    token,
    body: { year: 2026 },
  });
  const yearEndCloseAgain = await req('/gl/year-end-close', {
    method: 'POST',
    token,
    body: { year: 2026 },
  });
  const balancesAfterYearEnd = await req('/gl/account-balances?asOf=2026-12-31&pageSize=100', {
    token,
  });
  const balRows = Array.isArray(balancesAfterYearEnd) ? balancesAfterYearEnd : [];
  const plResidual = balRows
    .filter((row) => row.type === 'REVENUE' || row.type === 'EXPENSE')
    .reduce((sum, row) => sum + Math.abs(Number(row.balance)), 0);
  const currentYearProfit = balRows.find((row) => row.code === '3103');
  const retainedEarnings = balRows.find((row) => row.code === '3104');
  results.push({
    step: 'gl-year-end-pl-close',
    ok:
      yearEndClose.status === 'POSTED' &&
      yearEndClose.sourceType === 'year_end_to_retained' &&
      yearEndClose.sourceId === '2026' &&
      yearEndClose.entryDate === '2026-12-31' &&
      yearEndCloseAgain.id === yearEndClose.id &&
      plResidual < 0.0001 &&
      Boolean(currentYearProfit) &&
      Math.abs(Number(currentYearProfit.balance)) < 0.0001 &&
      Boolean(retainedEarnings) &&
      Math.abs(Number(retainedEarnings.balance)) > 0.0001,
    number: yearEndClose?.number,
    plResidual,
    currentYearProfitBalance: currentYearProfit?.balance,
    retainedBalance: retainedEarnings?.balance,
  });

  await runCashFlowSuite({
    req,
    results,
    token,
    submitAndApproveGlJournal,
  });

  const tenantCurrent = await req('/tenants/current', { token });
  results.push({
    step: 'tenant-base-currency',
    ok: tenantCurrent?.baseCurrency === 'CNY',
    baseCurrency: tenantCurrent?.baseCurrency,
  });

  await runFinanceFxSuite({
    req,
    reqPaged,
    results,
    token,
    item,
    warehouse,
    submitAndApproveSalesOrder,
    submitAndApproveSalesInvoice,
    submitAndApproveGlJournal,
  });

  await runNoteApplicationFxSuite({
    req,
    reqPaged,
    results,
    token,
    item,
    warehouse,
    submitAndApproveSalesOrder,
    submitAndApproveSalesInvoice,
    submitAndApproveSalesReturn,
    submitAndApproveSalesCreditNote,
    submitAndApprovePurchaseOrder,
    submitAndApprovePurchaseInvoice,
    submitAndApprovePurchaseReturn,
    submitAndApprovePurchaseDebitNote,
  });

  await runIssuedApLinesBackfillSuite({
    req,
    results,
    token,
    item,
    warehouse,
    submitAndApprovePurchaseOrder,
    submitAndApprovePurchaseInvoice,
    apiErrorMessage,
  });

  await req(`/employees/${smokeEmployee.id}`, { method: 'DELETE', token });
  const deletedEmployees = await req('/employees?deletedOnly=true', { token });
  const deletedEmp = (Array.isArray(deletedEmployees) ? deletedEmployees : []).find(
    (row) => row.id === smokeEmployee.id,
  );
  results.push({
    step: 'soft-delete-employee',
    ok: Boolean(deletedEmp) && deletedEmp.userId == null,
    userId: deletedEmp?.userId,
  });

  const reuseUserEmployee = await req('/employees', {
    method: 'POST',
    token,
    body: {
      code: `EMP-REUSE-${Date.now().toString(36)}`,
      name: 'Smoke Employee Reuse User',
      organizationId: hrOrg.id,
      userId: meForHr.id,
      status: 'ACTIVE',
    },
  });
  results.push({
    step: 'soft-delete-employee-releases-userId',
    ok: reuseUserEmployee.userId === meForHr.id,
    userId: reuseUserEmployee?.userId,
  });
  await req(`/employees/${reuseUserEmployee.id}`, { method: 'DELETE', token });

  const restoredEmployee = await req(`/employees/${smokeEmployee.id}/restore`, {
    method: 'POST',
    token,
  });
  results.push({
    step: 'restore-employee',
    ok:
      restoredEmployee.id === smokeEmployee.id &&
      restoredEmployee.code === smokeEmployee.code &&
      restoredEmployee.userId == null,
    code: restoredEmployee?.code,
  });

  const permissionCatalog = await req('/permissions', { token });
  const permissionKeys = new Set(
    (Array.isArray(permissionCatalog) ? permissionCatalog : []).map(
      (row) => `${row.resource}:${row.action}`,
    ),
  );
  results.push({
    step: 'hr-permissions-seeded',
    ok:
      permissionKeys.has('employee:read') &&
      permissionKeys.has('employee:create') &&
      permissionKeys.has('attendance_record:read') &&
      permissionKeys.has('attendance_record:create') &&
      permissionKeys.has('leave_request:read') &&
      permissionKeys.has('leave_request:create') &&
      permissionKeys.has('leave_policy:read') &&
      permissionKeys.has('leave_policy:create') &&
      permissionKeys.has('leave_balance:read') &&
      permissionKeys.has('overtime_request:read') &&
      permissionKeys.has('overtime_request:create') &&
      permissionKeys.has('payroll_run:read') &&
      permissionKeys.has('payroll_run:create'),
  });

  let overshipBlocked = false;
  try {
    const so2 = await req('/sales-orders', {
      method: 'POST',
      token,
      body: {
        customerId: customer.id,
        lines: [{ itemId: item.id, quantity: 100, unitPrice: 1 }],
      },
    });
    await submitAndApproveSalesOrder(token, so2.id, warehouse.id);
    await req(`/sales-orders/${so2.id}/ship`, {
      method: 'POST',
      token,
      body: { warehouseId: warehouse.id },
    });
  } catch (error) {
    overshipBlocked = error.status === 409 || error.status === 400;
    results.push({
      step: 'insufficient-stock',
      ok: overshipBlocked,
      status: error.status,
      code: error.body?.code,
    });
  }

  if (!results.some((row) => row.step === 'insufficient-stock')) {
    results.push({ step: 'insufficient-stock', ok: false });
  }

  const allOk = results.every((row) => row.ok);
  console.log(JSON.stringify({ ok: allOk, results }, null, 2));
  process.exit(allOk ? 0 : 1);
} catch (error) {
  console.log(
    JSON.stringify(
      {
        ok: false,
        error: error.message,
        status: error.status,
        body: error.body,
        results,
      },
      null,
      2,
    ),
  );
  process.exit(1);
}
