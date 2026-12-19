export function createApprovalHelpers({ req, reqPaged }) {
  async function findPendingApproval(token, documentType, documentId) {
    const listed = await reqPaged(
      `/approval-requests?status=PENDING&documentType=${encodeURIComponent(documentType)}&documentId=${encodeURIComponent(documentId)}&pageSize=10`,
      { token },
    );
    const pending = (listed.items ?? []).find(
      (row) =>
        row.documentType === documentType && row.documentId === documentId,
    );
    if (!pending) {
      throw new Error(`No PENDING approval for ${documentType} ${documentId}`);
    }
    return pending;
  }

  async function approveDocument(token, documentType, documentId, body = {}) {
    const pending = await findPendingApproval(
      token,
      documentType,
      documentId,
    );
    return req(`/approval-requests/${pending.id}/approve`, {
      method: 'POST',
      token,
      body,
    });
  }

  /** Reject leftover PENDING approvals so flow upsert is allowed. */
  async function clearPendingApprovals(token, documentType) {
    const listed = await reqPaged(
      `/approval-requests?status=PENDING&documentType=${encodeURIComponent(documentType)}&pageSize=50`,
      { token },
    );
    for (const row of listed.items ?? []) {
      await req(`/approval-requests/${row.id}/reject`, {
        method: 'POST',
        token,
        body: { decisionNote: 'smoke clear pending before flow change' },
      });
    }
  }

  async function submitThenApprove(
    token,
    path,
    documentType,
    documentId,
    body,
  ) {
    const submitted = await req(path, {
      method: 'POST',
      token,
      ...(body ? { body } : {}),
    });
    if (submitted.status !== 'PENDING_APPROVAL') {
      throw new Error(
        `Expected PENDING_APPROVAL after ${documentType} submit, got ${submitted.status}`,
      );
    }
    await approveDocument(token, documentType, documentId);
    return submitted;
  }

  const submitAndApprovePurchaseOrder = async (token, poId) => {
    await submitThenApprove(
      token,
      `/purchase-orders/${poId}/submit`,
      'PURCHASE_ORDER',
      poId,
    );
    return req(`/purchase-orders/${poId}`, { token });
  };

  const submitAndApproveSalesOrder = async (token, soId, warehouseId) => {
    await submitThenApprove(
      token,
      `/sales-orders/${soId}/submit`,
      'SALES_ORDER',
      soId,
      { warehouseId },
    );
    return req(`/sales-orders/${soId}`, { token });
  };

  const submitAndApprovePurchaseReturn = async (token, returnId) => {
    await submitThenApprove(
      token,
      `/purchase-returns/${returnId}/submit`,
      'PURCHASE_RETURN',
      returnId,
    );
    return req(`/purchase-returns/${returnId}`, { token });
  };

  const submitAndApproveSalesReturn = async (
    token,
    returnId,
    warehouseId,
  ) => {
    await submitThenApprove(
      token,
      `/sales-returns/${returnId}/submit`,
      'SALES_RETURN',
      returnId,
      { warehouseId },
    );
    return req(`/sales-returns/${returnId}`, { token });
  };

  const submitAndApproveStockTransfer = async (token, transferId) => {
    await submitThenApprove(
      token,
      `/stock-transfer-orders/${transferId}/submit`,
      'STOCK_TRANSFER',
      transferId,
    );
    return req(`/stock-transfer-orders/${transferId}`, { token });
  };

  const submitAndApproveWorkOrder = async (token, workOrderId) => {
    await submitThenApprove(
      token,
      `/work-orders/${workOrderId}/submit`,
      'WORK_ORDER',
      workOrderId,
    );
    return req(`/work-orders/${workOrderId}`, { token });
  };

  const submitAndApproveSubcontractOrder = async (token, subcontractOrderId) => {
    await submitThenApprove(
      token,
      `/subcontract-orders/${subcontractOrderId}/submit`,
      'SUBCONTRACT_ORDER',
      subcontractOrderId,
    );
    return req(`/subcontract-orders/${subcontractOrderId}`, { token });
  };

  const submitAndApproveGlJournal = async (token, journalId) => {
    await submitThenApprove(
      token,
      `/gl/journals/${journalId}/submit`,
      'GL_JOURNAL',
      journalId,
    );
    return req(`/gl/journals/${journalId}`, { token });
  };

  const submitAndApproveSalesInvoice = async (token, invoiceId) => {
    await submitThenApprove(
      token,
      `/sales-invoices/${invoiceId}/submit`,
      'SALES_INVOICE',
      invoiceId,
    );
    return req(`/sales-invoices/${invoiceId}`, { token });
  };

  const submitAndApprovePurchaseInvoice = async (token, invoiceId) => {
    await submitThenApprove(
      token,
      `/purchase-invoices/${invoiceId}/submit`,
      'PURCHASE_INVOICE',
      invoiceId,
    );
    return req(`/purchase-invoices/${invoiceId}`, { token });
  };

  const submitAndApproveSalesCreditNote = async (token, noteId) => {
    await submitThenApprove(
      token,
      `/sales-credit-notes/${noteId}/submit`,
      'SALES_CREDIT_NOTE',
      noteId,
    );
    return req(`/sales-credit-notes/${noteId}`, { token });
  };

  const submitAndApprovePurchaseDebitNote = async (token, noteId) => {
    await submitThenApprove(
      token,
      `/purchase-debit-notes/${noteId}/submit`,
      'PURCHASE_DEBIT_NOTE',
      noteId,
    );
    return req(`/purchase-debit-notes/${noteId}`, { token });
  };

  return {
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
  };
}
