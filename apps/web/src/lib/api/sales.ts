import type {
  CreateCustomerRequest,
  CreatePriceListRequest,
  ListPriceListsQuery,
  ConfirmSalesOrderRequest,
  ConfirmSalesReturnRequest,
  ConvertSalesQuoteResult,
  CreateSalesOrderPurchaseRequest,
  CreateSalesOrderRequest,
  CreateSalesQuoteRequest,
  CreateSalesReturnRequest,
  ApplySalesCreditNoteRequest,
  CreateSalesCreditNoteRequest,
  CreateSalesInvoiceRequest,
  ListSalesCreditNotesQuery,
  ListSalesInvoicesQuery,
  ListSalesQuotesQuery,
  ListSalesReturnsQuery,
  RecordSalesCreditNotePaymentRequest,
  RecordSalesPaymentRequest,
  ReceiveSalesReturnRequest,
  UnreceiveSalesReturnRequest,
  SalesCreditNoteDto,
  SalesInvoiceDto,
  SalesOrderPurchaseShortageDto,
  SalesQuoteDto,
  SalesReturnDto,
  UpdateSalesCreditNoteRequest,
  UpdateSalesInvoiceRequest,
  UpdateSalesQuoteRequest,
  CustomerDto,
  PriceListDto,
  ResolveSalesPriceDto,
  ResolveSalesPriceRequest,
  ListMasterQuery,
  ListSalesOrdersQuery,
  PurchaseOrderDto,
  SalesOrderDto,
  ShipSalesOrderRequest,
  UnshipSalesOrderRequest,
  UpdateCustomerRequest,
  UpdatePriceListRequest,
  UpdateSalesOrderRequest,
  SubmitSalesOrderRequest,
  SubmitSalesReturnRequest,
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

function priceListListQuery(params?: ListPriceListsQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  const s = q.toString();
  return s ? `?${s}` : '';
}

function salesOrderListQuery(params?: ListSalesOrdersQuery): string {
  const q = new URLSearchParams();
  if (params?.page != null) q.set('page', String(params.page));
  if (params?.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params?.status) q.set('status', params.status);
  if (params?.number) q.set('number', params.number);
  if (params?.customerId) q.set('customerId', params.customerId);
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function salesReturnListQuery(params?: ListSalesReturnsQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.salesOrderId) q.set('salesOrderId', params.salesOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function salesQuoteListQuery(params?: ListSalesQuotesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function salesInvoiceListQuery(params?: ListSalesInvoicesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.salesOrderId) q.set('salesOrderId', params.salesOrderId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

function salesCreditNoteListQuery(params?: ListSalesCreditNotesQuery): string {
  if (!params) return '';
  const q = new URLSearchParams();
  if (params.page != null) q.set('page', String(params.page));
  if (params.pageSize != null) q.set('pageSize', String(params.pageSize));
  if (params.status) q.set('status', params.status);
  if (params.number) q.set('number', params.number);
  if (params.customerId) q.set('customerId', params.customerId);
  if (params.salesReturnId) q.set('salesReturnId', params.salesReturnId);
  if (params.from) q.set('from', params.from);
  if (params.to) q.set('to', params.to);
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const salesReturnApi = {
  list: (params?: ListSalesReturnsQuery) =>
    requestPaged<SalesReturnDto>(`/sales-returns${salesReturnListQuery(params)}`),
  create: (body: CreateSalesReturnRequest) => apiPost<SalesReturnDto>('/sales-returns', body),
  submit: (id: string, body: SubmitSalesReturnRequest) =>
    apiPost<SalesReturnDto>(`/sales-returns/${id}/submit`, body),
  confirm: (id: string, body: ConfirmSalesReturnRequest) =>
    apiPost<SalesReturnDto>(`/sales-returns/${id}/confirm`, body),
  cancel: (id: string) => apiPost<SalesReturnDto>(`/sales-returns/${id}/cancel`, {}),
  delete: (id: string) => apiDelete(`/sales-returns/${id}`),
  receive: (id: string, body: ReceiveSalesReturnRequest) =>
    apiPost<SalesReturnDto>(`/sales-returns/${id}/receive`, body),
  unreceive: (id: string, body: UnreceiveSalesReturnRequest) =>
    apiPost<SalesReturnDto>(`/sales-returns/${id}/unreceive`, body),
};

export const salesQuoteApi = {
  list: (params?: ListSalesQuotesQuery) =>
    requestPaged<SalesQuoteDto>(`/sales-quotes${salesQuoteListQuery(params)}`),
  create: (body: CreateSalesQuoteRequest) => apiPost<SalesQuoteDto>('/sales-quotes', body),
  update: (id: string, body: UpdateSalesQuoteRequest) =>
    apiPut<SalesQuoteDto>(`/sales-quotes/${id}`, body),
  delete: (id: string) => apiDelete(`/sales-quotes/${id}`),
  send: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/send`, {}),
  accept: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/accept`, {}),
  reject: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/reject`, {}),
  cancel: (id: string) => apiPost<SalesQuoteDto>(`/sales-quotes/${id}/cancel`, {}),
  convert: (id: string) => apiPost<ConvertSalesQuoteResult>(`/sales-quotes/${id}/convert`, {}),
};

export const salesInvoiceApi = {
  list: (params?: ListSalesInvoicesQuery) =>
    requestPaged<SalesInvoiceDto>(`/sales-invoices${salesInvoiceListQuery(params)}`),
  create: (body: CreateSalesInvoiceRequest) => apiPost<SalesInvoiceDto>('/sales-invoices', body),
  update: (id: string, body: UpdateSalesInvoiceRequest) =>
    apiPut<SalesInvoiceDto>(`/sales-invoices/${id}`, body),
  delete: (id: string) => apiDelete(`/sales-invoices/${id}`),
  issue: (id: string) => apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/issue`, {}),
  submit: (id: string) => apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/submit`, {}),
  cancel: (id: string) => apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/cancel`, {}),
  recordPayment: (id: string, body: RecordSalesPaymentRequest) =>
    apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/payments`, body),
  reversePayment: (id: string, paymentId: string) =>
    apiPost<SalesInvoiceDto>(`/sales-invoices/${id}/payments/${paymentId}/reverse`, {}),
};

export const salesCreditNoteApi = {
  list: (params?: ListSalesCreditNotesQuery) =>
    requestPaged<SalesCreditNoteDto>(`/sales-credit-notes${salesCreditNoteListQuery(params)}`),
  create: (body: CreateSalesCreditNoteRequest) =>
    apiPost<SalesCreditNoteDto>('/sales-credit-notes', body),
  update: (id: string, body: UpdateSalesCreditNoteRequest) =>
    apiPut<SalesCreditNoteDto>(`/sales-credit-notes/${id}`, body),
  delete: (id: string) => apiDelete(`/sales-credit-notes/${id}`),
  issue: (id: string) => apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/issue`, {}),
  submit: (id: string) => apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/submit`, {}),
  cancel: (id: string) => apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/cancel`, {}),
  apply: (id: string, body: ApplySalesCreditNoteRequest) =>
    apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/apply`, body),
  reverseApplication: (id: string, applicationId: string) =>
    apiPost<SalesCreditNoteDto>(
      `/sales-credit-notes/${id}/applications/${applicationId}/reverse`,
      {},
    ),
  recordPayment: (id: string, body: RecordSalesCreditNotePaymentRequest) =>
    apiPost<SalesCreditNoteDto>(`/sales-credit-notes/${id}/payments`, body),
};

export const salesApi = {
  listCustomers: (params?: ListMasterQuery) =>
    requestPaged<CustomerDto>(`/customers${masterListQuery(params)}`),
  getCustomer: (id: string) => apiGet<CustomerDto>(`/customers/${id}`),
  createCustomer: (body: CreateCustomerRequest) => apiPost<CustomerDto>('/customers', body),
  updateCustomer: (id: string, body: UpdateCustomerRequest) =>
    apiPut<CustomerDto>(`/customers/${id}`, body),
  deleteCustomer: (id: string) => apiDelete(`/customers/${id}`),
  restoreCustomer: (id: string) => apiPost<CustomerDto>(`/customers/${id}/restore`, {}),
  listPriceLists: (params?: ListPriceListsQuery) =>
    requestPaged<PriceListDto>(`/price-lists${priceListListQuery(params)}`),
  getPriceList: (id: string) => apiGet<PriceListDto>(`/price-lists/${id}`),
  createPriceList: (body: CreatePriceListRequest) => apiPost<PriceListDto>('/price-lists', body),
  updatePriceList: (id: string, body: UpdatePriceListRequest) =>
    apiPut<PriceListDto>(`/price-lists/${id}`, body),
  deletePriceList: (id: string) => apiDelete(`/price-lists/${id}`),
  resolvePrice: (body: ResolveSalesPriceRequest) =>
    apiPost<ResolveSalesPriceDto>('/sales-prices/resolve', body),
  listOrders: (params?: ListSalesOrdersQuery) =>
    requestPaged<SalesOrderDto>(`/sales-orders${salesOrderListQuery(params)}`),
  createOrder: (body: CreateSalesOrderRequest) => apiPost<SalesOrderDto>('/sales-orders', body),
  updateOrder: (id: string, body: UpdateSalesOrderRequest) =>
    apiPut<SalesOrderDto>(`/sales-orders/${id}`, body),
  deleteOrder: (id: string) => apiDelete(`/sales-orders/${id}`),
  submitOrder: (id: string, body: SubmitSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/submit`, body),
  confirmOrder: (id: string, body: ConfirmSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/confirm`, body),
  cancelOrder: (id: string) => apiPost<SalesOrderDto>(`/sales-orders/${id}/cancel`, {}),
  shipOrder: (id: string, body: ShipSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/ship`, body),
  unshipOrder: (id: string, body: UnshipSalesOrderRequest) =>
    apiPost<SalesOrderDto>(`/sales-orders/${id}/unship`, body),
  getPurchaseShortage: (id: string, warehouseId: string) =>
    apiGet<SalesOrderPurchaseShortageDto>(
      `/sales-orders/${id}/purchase-shortage?warehouseId=${encodeURIComponent(warehouseId)}`,
    ),
  createPurchaseFromOrder: (id: string, body: CreateSalesOrderPurchaseRequest) =>
    apiPost<PurchaseOrderDto>(`/sales-orders/${id}/purchase-orders`, body),
};
