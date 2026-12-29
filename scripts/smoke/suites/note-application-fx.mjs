export async function runNoteApplicationFxSuite({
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
}) {
  const stamp = Date.now().toString(36);
  const accounts = await req('/gl/accounts?pageSize=100', { token });
  const findAccount = (code) => accounts.find((row) => row.code === code);
  const arAccount = findAccount('1122');
  const apAccount = findAccount('2202');
  const fxAccount = findAccount('6603');

  await req('/stock-adjustments', {
    method: 'POST',
    token,
    body: {
      itemId: item.id,
      warehouseId: warehouse.id,
      quantity: 10,
      reason: 'note application FX suite stock',
    },
  });

  // AR: invoice USD 15.625 @6.4 (base 100), credit note USD 12.5 @8 (base 100).
  // Applying the note removes 80 base from AR (invoice rate) after issue removed
  // 100 at the note rate -> debit AR 20 and credit FX gain 20.
  const customer = await req('/customers', {
    method: 'POST',
    token,
    body: {
      code: `CUST-NOTEFX-${stamp}`,
      name: 'Note FX review customer',
      creditLimit: 100000,
    },
  });
  const soDraft = await req('/sales-orders', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 100 }],
    },
  });
  const so = await submitAndApproveSalesOrder(token, soDraft.id, warehouse.id);
  await req(`/sales-orders/${so.id}/ship`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: so.lines[0].id, quantity: 1 }],
    },
  });
  const invoiceDraft = await req('/sales-invoices', {
    method: 'POST',
    token,
    body: { salesOrderId: so.id, currency: 'USD', exchangeRate: 6.4 },
  });
  await submitAndApproveSalesInvoice(token, invoiceDraft.id);
  const returnDraft = await req('/sales-returns', {
    method: 'POST',
    token,
    body: {
      customerId: customer.id,
      salesOrderId: so.id,
      reason: 'note FX return',
      lines: [
        {
          itemId: item.id,
          quantity: 1,
          unitPrice: 100,
          salesOrderLineId: so.lines[0].id,
        },
      ],
    },
  });
  await submitAndApproveSalesReturn(token, returnDraft.id, warehouse.id);
  await req(`/sales-returns/${returnDraft.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const noteDraft = await req('/sales-credit-notes', {
    method: 'POST',
    token,
    body: { salesReturnId: returnDraft.id, currency: 'USD', exchangeRate: 8 },
  });
  const note = await submitAndApproveSalesCreditNote(token, noteDraft.id);
  const appliedNote = await req(`/sales-credit-notes/${note.id}/apply`, {
    method: 'POST',
    token,
    body: { salesInvoiceId: invoiceDraft.id, amount: note.totalAmount },
  });
  const arApplicationId = appliedNote.applications?.[0]?.id;
  const arJournals = await reqPaged(
    `/gl/journals?sourceType=sales_credit_note_application&sourceId=${encodeURIComponent(arApplicationId)}`,
    { token },
  );
  const arJournal = arJournals.items.find(
    (row) => row.sourceType === 'sales_credit_note_application' && row.sourceId === arApplicationId,
  );
  const arDebit = arJournal?.lines.find(
    (line) => line.accountId === arAccount?.id && Number(line.debit) === 20,
  );
  const arFxCredit = arJournal?.lines.find(
    (line) => line.accountId === fxAccount?.id && Number(line.credit) === 20,
  );
  results.push({
    step: 'note-application-fx-ar-posts-fx-adjustment',
    ok:
      Number(note.totalAmount) === 12.5 &&
      Boolean(arApplicationId) &&
      arJournal?.status === 'POSTED' &&
      Boolean(arDebit) &&
      Boolean(arFxCredit),
    noteTotal: note.totalAmount,
    applicationId: arApplicationId,
    journalNumber: arJournal?.number,
  });

  const reversedCreditNote = await req(
    `/sales-credit-notes/${note.id}/applications/${arApplicationId}/reverse`,
    { method: 'POST', token, body: {} },
  );
  const arReversalJournals = await reqPaged(
    `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(arJournal?.id)}`,
    { token },
  );
  const arReversalJournal = arReversalJournals.items.find(
    (row) => row.sourceType === 'journal_reverse' && row.sourceId === arJournal?.id,
  );
  const arInvoiceAfterReverse = await req(`/sales-invoices/${invoiceDraft.id}`, { token });
  results.push({
    step: 'note-application-reverse-ar-restores-open',
    ok:
      reversedCreditNote.applications?.some(
        (row) => row.id === arApplicationId && Boolean(row.reversedAt),
      ) &&
      Number(reversedCreditNote.paidAmount) === 0 &&
      reversedCreditNote.status === 'ISSUED' &&
      Number(arInvoiceAfterReverse.paidAmount) === 0 &&
      arInvoiceAfterReverse.status === 'ISSUED' &&
      arReversalJournal?.status === 'POSTED',
    applicationId: arApplicationId,
    reversalJournalNumber: arReversalJournal?.number,
  });

  // Customer advance: apply USD 5 @7 to the restored USD invoice @6.4, then
  // reverse that application through the same audit-preserving path.
  const fxCustomerAdvance = await req('/customer-advances', {
    method: 'POST',
    token,
    body: { customerId: customer.id, amount: 5, currency: 'USD', exchangeRate: 7 },
  });
  const appliedCustomerAdvance = await req(`/customer-advances/${fxCustomerAdvance.id}/apply`, {
    method: 'POST',
    token,
    body: { salesInvoiceId: invoiceDraft.id, amount: 5 },
  });
  const customerAdvanceApplication = appliedCustomerAdvance.applications?.find(
    (row) => !row.reversedAt,
  );
  const reversedCustomerAdvance = await req(
    `/customer-advances/${fxCustomerAdvance.id}/applications/${customerAdvanceApplication?.id}/reverse`,
    { method: 'POST', token, body: {} },
  );
  const customerAdvanceJournals = await reqPaged(
    `/gl/journals?sourceType=customer_advance_application&sourceId=${encodeURIComponent(customerAdvanceApplication?.id)}`,
    { token },
  );
  const customerAdvanceJournal = customerAdvanceJournals.items.find(
    (row) =>
      row.sourceType === 'customer_advance_application' &&
      row.sourceId === customerAdvanceApplication?.id,
  );
  const customerAdvanceReversal = await reqPaged(
    `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(customerAdvanceJournal?.id)}`,
    { token },
  );
  results.push({
    step: 'customer-advance-application-reverse-restores-open',
    ok:
      Boolean(customerAdvanceApplication?.id) &&
      Number(reversedCustomerAdvance.appliedAmount) === 0 &&
      reversedCustomerAdvance.status === 'POSTED' &&
      reversedCustomerAdvance.applications?.some(
        (row) => row.id === customerAdvanceApplication?.id && Boolean(row.reversedAt),
      ) &&
      customerAdvanceReversal.items.some(
        (row) =>
          row.sourceType === 'journal_reverse' && row.sourceId === customerAdvanceJournal?.id,
      ),
    applicationId: customerAdvanceApplication?.id,
  });

  // AP: bill USD 15.625 @6.4 (base 100), debit note USD 12.5 @8 (base 100).
  // Applying the debit note revalues AP by the same 20 base difference:
  // debit FX loss 20 and credit AP 20.
  const vendor = await req('/vendors', {
    method: 'POST',
    token,
    body: { code: `V-NOTEFX-${stamp}`, name: 'Note FX review vendor' },
  });
  const poDraft = await req('/purchase-orders', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      warehouseId: warehouse.id,
      lines: [{ itemId: item.id, quantity: 1, unitPrice: 100 }],
    },
  });
  await submitAndApprovePurchaseOrder(token, poDraft.id);
  await req(`/purchase-orders/${poDraft.id}/receive`, {
    method: 'POST',
    token,
    body: { warehouseId: warehouse.id },
  });
  const billDraft = await req('/purchase-invoices', {
    method: 'POST',
    token,
    body: { purchaseOrderId: poDraft.id, currency: 'USD', exchangeRate: 6.4 },
  });
  await submitAndApprovePurchaseInvoice(token, billDraft.id);
  const purchaseReturnDraft = await req('/purchase-returns', {
    method: 'POST',
    token,
    body: {
      vendorId: vendor.id,
      purchaseOrderId: poDraft.id,
      reason: 'note FX purchase return',
      lines: [
        {
          itemId: item.id,
          quantity: 1,
          unitPrice: 100,
          purchaseOrderLineId: poDraft.lines[0].id,
        },
      ],
    },
  });
  await submitAndApprovePurchaseReturn(token, purchaseReturnDraft.id);
  await req(`/purchase-returns/${purchaseReturnDraft.id}/return`, {
    method: 'POST',
    token,
    body: {
      warehouseId: warehouse.id,
      lines: [{ lineId: purchaseReturnDraft.lines[0].id, quantity: 1 }],
    },
  });
  const debitDraft = await req('/purchase-debit-notes', {
    method: 'POST',
    token,
    body: { purchaseReturnId: purchaseReturnDraft.id, currency: 'USD', exchangeRate: 8 },
  });
  const debitNote = await submitAndApprovePurchaseDebitNote(token, debitDraft.id);
  const appliedDebit = await req(`/purchase-debit-notes/${debitNote.id}/apply`, {
    method: 'POST',
    token,
    body: { purchaseInvoiceId: billDraft.id, amount: debitNote.totalAmount },
  });
  const apApplicationId = appliedDebit.applications?.[0]?.id;
  const apJournals = await reqPaged(
    `/gl/journals?sourceType=purchase_debit_note_application&sourceId=${encodeURIComponent(apApplicationId)}`,
    { token },
  );
  const apJournal = apJournals.items.find(
    (row) =>
      row.sourceType === 'purchase_debit_note_application' && row.sourceId === apApplicationId,
  );
  const apFxDebit = apJournal?.lines.find(
    (line) => line.accountId === fxAccount?.id && Number(line.debit) === 20,
  );
  const apCredit = apJournal?.lines.find(
    (line) => line.accountId === apAccount?.id && Number(line.credit) === 20,
  );
  results.push({
    step: 'note-application-fx-ap-posts-fx-adjustment',
    ok:
      Number(debitNote.totalAmount) === 12.5 &&
      Boolean(apApplicationId) &&
      apJournal?.status === 'POSTED' &&
      Boolean(apFxDebit) &&
      Boolean(apCredit),
    noteTotal: debitNote.totalAmount,
    applicationId: apApplicationId,
    journalNumber: apJournal?.number,
  });

  const reversedDebitNote = await req(
    `/purchase-debit-notes/${debitNote.id}/applications/${apApplicationId}/reverse`,
    { method: 'POST', token, body: {} },
  );
  const apReversalJournals = await reqPaged(
    `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(apJournal?.id)}`,
    { token },
  );
  const apReversalJournal = apReversalJournals.items.find(
    (row) => row.sourceType === 'journal_reverse' && row.sourceId === apJournal?.id,
  );
  const apInvoiceAfterReverse = await req(`/purchase-invoices/${billDraft.id}`, { token });
  results.push({
    step: 'note-application-reverse-ap-restores-open',
    ok:
      reversedDebitNote.applications?.some(
        (row) => row.id === apApplicationId && Boolean(row.reversedAt),
      ) &&
      Number(reversedDebitNote.paidAmount) === 0 &&
      reversedDebitNote.status === 'ISSUED' &&
      Number(apInvoiceAfterReverse.paidAmount) === 0 &&
      apInvoiceAfterReverse.status === 'ISSUED' &&
      apReversalJournal?.status === 'POSTED',
    applicationId: apApplicationId,
    reversalJournalNumber: apReversalJournal?.number,
  });

  const fxVendorAdvance = await req('/vendor-advances', {
    method: 'POST',
    token,
    body: { vendorId: vendor.id, amount: 5, currency: 'USD', exchangeRate: 7 },
  });
  const appliedVendorAdvance = await req(`/vendor-advances/${fxVendorAdvance.id}/apply`, {
    method: 'POST',
    token,
    body: { purchaseInvoiceId: billDraft.id, amount: 5 },
  });
  const vendorAdvanceApplication = appliedVendorAdvance.applications?.find(
    (row) => !row.reversedAt,
  );
  const reversedVendorAdvance = await req(
    `/vendor-advances/${fxVendorAdvance.id}/applications/${vendorAdvanceApplication?.id}/reverse`,
    { method: 'POST', token, body: {} },
  );
  const vendorAdvanceJournals = await reqPaged(
    `/gl/journals?sourceType=vendor_advance_application&sourceId=${encodeURIComponent(vendorAdvanceApplication?.id)}`,
    { token },
  );
  const vendorAdvanceJournal = vendorAdvanceJournals.items.find(
    (row) =>
      row.sourceType === 'vendor_advance_application' &&
      row.sourceId === vendorAdvanceApplication?.id,
  );
  const vendorAdvanceReversal = await reqPaged(
    `/gl/journals?sourceType=journal_reverse&sourceId=${encodeURIComponent(vendorAdvanceJournal?.id)}`,
    { token },
  );
  results.push({
    step: 'vendor-advance-application-reverse-restores-open',
    ok:
      Boolean(vendorAdvanceApplication?.id) &&
      Number(reversedVendorAdvance.appliedAmount) === 0 &&
      reversedVendorAdvance.status === 'POSTED' &&
      reversedVendorAdvance.applications?.some(
        (row) => row.id === vendorAdvanceApplication?.id && Boolean(row.reversedAt),
      ) &&
      vendorAdvanceReversal.items.some(
        (row) => row.sourceType === 'journal_reverse' && row.sourceId === vendorAdvanceJournal?.id,
      ),
    applicationId: vendorAdvanceApplication?.id,
  });
}
