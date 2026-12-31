import type {
  ConvertPurchaseRfqResult,
  CreatePurchaseOrderRequest,
  CreatePurchaseRfqRequest,
  CreatePurchaseReturnRequest,
  ApplyPurchaseDebitNoteRequest,
  CreatePurchaseDebitNoteRequest,
  CreatePurchaseInvoiceRequest,
  ListPurchaseDebitNotesQuery,
  ListPurchaseInvoicesQuery,
  ListPurchaseReturnsQuery,
  PostPurchaseReturnRequest,
  PurchaseDebitNoteDto,
  PurchaseInvoiceDto,
  PurchaseReturnDto,
  UnreturnPurchaseReturnRequest,
  RecordPurchaseDebitNotePaymentRequest,
  RecordPurchasePaymentRequest,
  UpdatePurchaseDebitNoteRequest,
  UpdatePurchaseInvoiceRequest,
  CreateVendorRequest,
  ListMasterQuery,
  ListPurchaseOrdersQuery,
  ListPurchaseRfqsQuery,
  PurchaseOrderDto,
  PurchaseRfqDto,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
  UpdatePurchaseOrderRequest,
  UpdatePurchaseRfqRequest,
  UpdateVendorRequest,
  VendorDto,
} from '@silky/contracts';
import { apiDelete, apiGet, apiPost, apiPut, requestPaged } from './client';

function masterListQuery(params?: ListMasterQuery): string {
  const q = new URLSearchParams();
  if (params?.deletedOnly) q.set('deletedOnly', 'true');
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function purchaseOrderListQuery(params?: ListPurchaseOrdersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.vendorId) q.set('vendorId', params.vendorId);
  if (params?.salesOrderId) q.set('salesOrderId', params.salesOrderId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function purchaseRfqListQuery(params?: ListPurchaseRfqsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function purchaseReturnListQuery(params?: ListPurchaseReturnsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.purchaseOrderId) q.set('purchaseOrderId', params.purchaseOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function purchaseInvoiceListQuery(params?: ListPurchaseInvoicesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.purchaseOrderId) q.set('purchaseOrderId', params.purchaseOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function purchaseDebitNoteListQuery(params?: ListPurchaseDebitNotesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.vendorId) q.set('vendorId', params.vendorId);
  if (params.purchaseReturnId) q.set('purchaseReturnId', params.purchaseReturnId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const purchaseApi = {
  listVendors: (params?: ListMasterQuery) =>
    requestPaged<VendorDto>(`/vendors${masterListQuery(params)}`),
  getVendor: (id: string) => apiGet<VendorDto>(`/vendors/${id}`),
  createVendor: (body: CreateVendorRequest) => apiPost<VendorDto>('/vendors', body),
  updateVendor: (id: string, body: UpdateVendorRequest) =>
    apiPut<VendorDto>(`/vendors/${id}`, body),
  deleteVendor: (id: string) => apiDelete(`/vendors/${id}`),
  restoreVendor: (id: string) => apiPost<VendorDto>(`/vendors/${id}/restore`, {}),
  listOrders: (params?: ListPurchaseOrdersQuery) =>
    requestPaged<PurchaseOrderDto>(`/purchase-orders${purchaseOrderListQuery(params)}`),
  createOrder: (body: CreatePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>('/purchase-orders', body),
  updateOrder: (id: string, body: UpdatePurchaseOrderRequest) =>
    apiPut<PurchaseOrderDto>(`/purchase-orders/${id}`, body),
  deleteOrder: (id: string) => apiDelete(`/purchase-orders/${id}`),
  submitOrder: (id: string) => apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/submit`, {}),
  cancelOrder: (id: string) => apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/cancel`, {}),
  receiveOrder: (id: string, body: ReceivePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/receive`, body),
  unreceiveOrder: (id: string, body: UnreceivePurchaseOrderRequest) =>
    apiPost<PurchaseOrderDto>(`/purchase-orders/${id}/unreceive`, body),
};

export const purchaseRfqApi = {
  list: (params?: ListPurchaseRfqsQuery) =>
    requestPaged<PurchaseRfqDto>(`/purchase-rfqs${purchaseRfqListQuery(params)}`),
  create: (body: CreatePurchaseRfqRequest) => apiPost<PurchaseRfqDto>('/purchase-rfqs', body),
  update: (id: string, body: UpdatePurchaseRfqRequest) =>
    apiPut<PurchaseRfqDto>(`/purchase-rfqs/${id}`, body),
  delete: (id: string) => apiDelete(`/purchase-rfqs/${id}`),
  send: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/send`, {}),
  accept: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/accept`, {}),
  reject: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/reject`, {}),
  cancel: (id: string) => apiPost<PurchaseRfqDto>(`/purchase-rfqs/${id}/cancel`, {}),
  convert: (id: string) => apiPost<ConvertPurchaseRfqResult>(`/purchase-rfqs/${id}/convert`, {}),
};

export const purchaseReturnApi = {
  list: (params?: ListPurchaseReturnsQuery) =>
    requestPaged<PurchaseReturnDto>(`/purchase-returns${purchaseReturnListQuery(params)}`),
  create: (body: CreatePurchaseReturnRequest) =>
    apiPost<PurchaseReturnDto>('/purchase-returns', body),
  submit: (id: string) => apiPost<PurchaseReturnDto>(`/purchase-returns/${id}/submit`, {}),
  cancel: (id: string) => apiPost<PurchaseReturnDto>(`/purchase-returns/${id}/cancel`, {}),
  delete: (id: string) => apiDelete(`/purchase-returns/${id}`),
  postReturn: (id: string, body: PostPurchaseReturnRequest) =>
    apiPost<PurchaseReturnDto>(`/purchase-returns/${id}/return`, body),
  unreturn: (id: string, body: UnreturnPurchaseReturnRequest) =>
    apiPost<PurchaseReturnDto>(`/purchase-returns/${id}/unreturn`, body),
};

export const purchaseInvoiceApi = {
  list: (params?: ListPurchaseInvoicesQuery) =>
    requestPaged<PurchaseInvoiceDto>(`/purchase-invoices${purchaseInvoiceListQuery(params)}`),
  create: (body: CreatePurchaseInvoiceRequest) =>
    apiPost<PurchaseInvoiceDto>('/purchase-invoices', body),
  update: (id: string, body: UpdatePurchaseInvoiceRequest) =>
    apiPut<PurchaseInvoiceDto>(`/purchase-invoices/${id}`, body),
  delete: (id: string) => apiDelete(`/purchase-invoices/${id}`),
  issue: (id: string) => apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/issue`, {}),
  submit: (id: string) => apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/submit`, {}),
  cancel: (id: string) => apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/cancel`, {}),
  recordPayment: (id: string, body: RecordPurchasePaymentRequest) =>
    apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/payments`, body),
  reversePayment: (id: string, paymentId: string) =>
    apiPost<PurchaseInvoiceDto>(`/purchase-invoices/${id}/payments/${paymentId}/reverse`, {}),
};

export const purchaseDebitNoteApi = {
  list: (params?: ListPurchaseDebitNotesQuery) =>
    requestPaged<PurchaseDebitNoteDto>(
      `/purchase-debit-notes${purchaseDebitNoteListQuery(params)}`,
    ),
  create: (body: CreatePurchaseDebitNoteRequest) =>
    apiPost<PurchaseDebitNoteDto>('/purchase-debit-notes', body),
  update: (id: string, body: UpdatePurchaseDebitNoteRequest) =>
    apiPut<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}`, body),
  delete: (id: string) => apiDelete(`/purchase-debit-notes/${id}`),
  issue: (id: string) => apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/issue`, {}),
  submit: (id: string) => apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/submit`, {}),
  cancel: (id: string) => apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/cancel`, {}),
  apply: (id: string, body: ApplyPurchaseDebitNoteRequest) =>
    apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/apply`, body),
  reverseApplication: (id: string, applicationId: string) =>
    apiPost<PurchaseDebitNoteDto>(
      `/purchase-debit-notes/${id}/applications/${applicationId}/reverse`,
      {},
    ),
  recordPayment: (id: string, body: RecordPurchaseDebitNotePaymentRequest) =>
    apiPost<PurchaseDebitNoteDto>(`/purchase-debit-notes/${id}/payments`, body),
};
