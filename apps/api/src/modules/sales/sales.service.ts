import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  ConfirmSalesOrderRequest,
  ConfirmSalesReturnRequest,
  CreateCustomerRequest,
  CreatePriceListRequest,
  CreateSalesOrderPurchaseRequest,
  CreateSalesOrderRequest,
  CreateSalesQuoteRequest,
  CreateSalesReturnRequest,
  ListMasterQuery,
  ListSalesOrdersQuery,
  ListSalesQuotesQuery,
  ListSalesReturnsQuery,
  ReceiveSalesReturnRequest,
  ResolveSalesPriceRequest,
  ShipSalesOrderRequest,
  SubmitSalesOrderRequest,
  SubmitSalesReturnRequest,
  UnreceiveSalesReturnRequest,
  UnshipSalesOrderRequest,
  UpdateCustomerRequest,
  UpdatePriceListRequest,
  UpdateSalesOrderRequest,
  UpdateSalesQuoteRequest,
  UpdateSalesReturnRequest,
} from '@silky/contracts';
import { CustomerService } from './customer.service.js';
import { PriceListService } from './price-list.service.js';
import { SalesOrderFulfillmentService } from './sales-order-fulfillment.service.js';
import { SalesOrderService } from './sales-order.service.js';
import { SalesQuoteService } from './sales-quote.service.js';
import { SalesReturnService } from './sales-return.service.js';

@Injectable()
export class SalesService {
  constructor(
    private readonly customers: CustomerService,
    private readonly priceLists: PriceListService,
    private readonly orders: SalesOrderService,
    private readonly orderFulfillment: SalesOrderFulfillmentService,
    private readonly returns: SalesReturnService,
    private readonly quotes: SalesQuoteService,
  ) {}

  applyApprovedSalesOrder(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): ReturnType<SalesOrderService['applyApprovedSalesOrder']> {
    return this.orders.applyApprovedSalesOrder(tenantId, orderId, manager);
  }
  revertSalesOrderApproval(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): ReturnType<SalesOrderService['revertSalesOrderApproval']> {
    return this.orders.revertSalesOrderApproval(tenantId, orderId, manager);
  }
  applyApprovedSalesReturn(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): ReturnType<SalesReturnService['applyApprovedSalesReturn']> {
    return this.returns.applyApprovedSalesReturn(tenantId, returnId, manager);
  }
  revertSalesReturnApproval(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): ReturnType<SalesReturnService['revertSalesReturnApproval']> {
    return this.returns.revertSalesReturnApproval(tenantId, returnId, manager);
  }

  listCustomers(
    tenantId: string,
    query: ListMasterQuery = {},
  ): ReturnType<CustomerService['listCustomers']> {
    return this.customers.listCustomers(tenantId, query);
  }
  getCustomer(tenantId: string, customerId: string): ReturnType<CustomerService['getCustomer']> {
    return this.customers.getCustomer(tenantId, customerId);
  }
  createCustomer(
    tenantId: string,
    input: CreateCustomerRequest,
  ): ReturnType<CustomerService['createCustomer']> {
    return this.customers.createCustomer(tenantId, input);
  }
  updateCustomer(
    tenantId: string,
    customerId: string,
    input: UpdateCustomerRequest,
  ): ReturnType<CustomerService['updateCustomer']> {
    return this.customers.updateCustomer(tenantId, customerId, input);
  }
  deleteCustomer(
    tenantId: string,
    customerId: string,
  ): ReturnType<CustomerService['deleteCustomer']> {
    return this.customers.deleteCustomer(tenantId, customerId);
  }
  restoreCustomer(
    tenantId: string,
    customerId: string,
  ): ReturnType<CustomerService['restoreCustomer']> {
    return this.customers.restoreCustomer(tenantId, customerId);
  }

  listPriceLists(
    tenantId: string,
    query?: Parameters<PriceListService['listPriceLists']>[1],
  ): ReturnType<PriceListService['listPriceLists']> {
    return this.priceLists.listPriceLists(tenantId, query);
  }
  getPriceList(
    tenantId: string,
    priceListId: string,
  ): ReturnType<PriceListService['getPriceList']> {
    return this.priceLists.getPriceList(tenantId, priceListId);
  }
  createPriceList(
    tenantId: string,
    input: CreatePriceListRequest,
  ): ReturnType<PriceListService['createPriceList']> {
    return this.priceLists.createPriceList(tenantId, input);
  }
  updatePriceList(
    tenantId: string,
    priceListId: string,
    input: UpdatePriceListRequest,
  ): ReturnType<PriceListService['updatePriceList']> {
    return this.priceLists.updatePriceList(tenantId, priceListId, input);
  }
  deletePriceList(
    tenantId: string,
    priceListId: string,
  ): ReturnType<PriceListService['deletePriceList']> {
    return this.priceLists.deletePriceList(tenantId, priceListId);
  }
  resolveSalesPrice(
    tenantId: string,
    input: ResolveSalesPriceRequest,
  ): ReturnType<PriceListService['resolveSalesPrice']> {
    return this.priceLists.resolveSalesPrice(tenantId, input);
  }

  listSalesOrders(
    tenantId: string,
    query: ListSalesOrdersQuery = {},
  ): ReturnType<SalesOrderService['listSalesOrders']> {
    return this.orders.listSalesOrders(tenantId, query);
  }
  getSalesOrder(tenantId: string, orderId: string): ReturnType<SalesOrderService['getSalesOrder']> {
    return this.orders.getSalesOrder(tenantId, orderId);
  }
  createSalesOrder(
    tenantId: string,
    input: CreateSalesOrderRequest,
  ): ReturnType<SalesOrderService['createSalesOrder']> {
    return this.orders.createSalesOrder(tenantId, input);
  }
  updateSalesOrder(
    tenantId: string,
    orderId: string,
    input: UpdateSalesOrderRequest,
  ): ReturnType<SalesOrderService['updateSalesOrder']> {
    return this.orders.updateSalesOrder(tenantId, orderId, input);
  }
  deleteSalesOrder(
    tenantId: string,
    orderId: string,
  ): ReturnType<SalesOrderService['deleteSalesOrder']> {
    return this.orders.deleteSalesOrder(tenantId, orderId);
  }
  submitSalesOrder(
    tenantId: string,
    orderId: string,
    input: SubmitSalesOrderRequest,
  ): ReturnType<SalesOrderService['submitSalesOrder']> {
    return this.orders.submitSalesOrder(tenantId, orderId, input);
  }
  confirmSalesOrder(
    tenantId: string,
    orderId: string,
    input: ConfirmSalesOrderRequest,
  ): ReturnType<SalesOrderService['confirmSalesOrder']> {
    return this.orders.confirmSalesOrder(tenantId, orderId, input);
  }
  cancelSalesOrder(
    tenantId: string,
    orderId: string,
  ): ReturnType<SalesOrderService['cancelSalesOrder']> {
    return this.orders.cancelSalesOrder(tenantId, orderId);
  }
  shipSalesOrder(
    tenantId: string,
    orderId: string,
    input: ShipSalesOrderRequest,
  ): ReturnType<SalesOrderFulfillmentService['shipSalesOrder']> {
    return this.orderFulfillment.shipSalesOrder(tenantId, orderId, input);
  }
  unshipSalesOrder(
    tenantId: string,
    orderId: string,
    input: UnshipSalesOrderRequest,
  ): ReturnType<SalesOrderFulfillmentService['unshipSalesOrder']> {
    return this.orderFulfillment.unshipSalesOrder(tenantId, orderId, input);
  }
  getSalesOrderPurchaseShortage(
    tenantId: string,
    orderId: string,
    warehouseId: string,
  ): ReturnType<SalesOrderService['getSalesOrderPurchaseShortage']> {
    return this.orders.getSalesOrderPurchaseShortage(tenantId, orderId, warehouseId);
  }
  createPurchaseOrderFromSalesOrder(
    tenantId: string,
    orderId: string,
    input: CreateSalesOrderPurchaseRequest,
  ): ReturnType<SalesOrderService['createPurchaseOrderFromSalesOrder']> {
    return this.orders.createPurchaseOrderFromSalesOrder(tenantId, orderId, input);
  }

  listSalesReturns(
    tenantId: string,
    query: ListSalesReturnsQuery = {},
  ): ReturnType<SalesReturnService['listSalesReturns']> {
    return this.returns.listSalesReturns(tenantId, query);
  }
  getSalesReturn(
    tenantId: string,
    returnId: string,
  ): ReturnType<SalesReturnService['getSalesReturn']> {
    return this.returns.getSalesReturn(tenantId, returnId);
  }
  createSalesReturn(
    tenantId: string,
    input: CreateSalesReturnRequest,
  ): ReturnType<SalesReturnService['createSalesReturn']> {
    return this.returns.createSalesReturn(tenantId, input);
  }
  updateSalesReturn(
    tenantId: string,
    returnId: string,
    input: UpdateSalesReturnRequest,
  ): ReturnType<SalesReturnService['updateSalesReturn']> {
    return this.returns.updateSalesReturn(tenantId, returnId, input);
  }
  deleteSalesReturn(
    tenantId: string,
    returnId: string,
  ): ReturnType<SalesReturnService['deleteSalesReturn']> {
    return this.returns.deleteSalesReturn(tenantId, returnId);
  }
  submitSalesReturn(
    tenantId: string,
    returnId: string,
    input: SubmitSalesReturnRequest,
  ): ReturnType<SalesReturnService['submitSalesReturn']> {
    return this.returns.submitSalesReturn(tenantId, returnId, input);
  }
  confirmSalesReturn(
    tenantId: string,
    returnId: string,
    input: ConfirmSalesReturnRequest,
  ): ReturnType<SalesReturnService['confirmSalesReturn']> {
    return this.returns.confirmSalesReturn(tenantId, returnId, input);
  }
  cancelSalesReturn(
    tenantId: string,
    returnId: string,
  ): ReturnType<SalesReturnService['cancelSalesReturn']> {
    return this.returns.cancelSalesReturn(tenantId, returnId);
  }
  receiveSalesReturn(
    tenantId: string,
    returnId: string,
    input: ReceiveSalesReturnRequest,
  ): ReturnType<SalesReturnService['receiveSalesReturn']> {
    return this.returns.receiveSalesReturn(tenantId, returnId, input);
  }
  unreceiveSalesReturn(
    tenantId: string,
    returnId: string,
    input: UnreceiveSalesReturnRequest,
  ): ReturnType<SalesReturnService['unreceiveSalesReturn']> {
    return this.returns.unreceiveSalesReturn(tenantId, returnId, input);
  }

  listSalesQuotes(
    tenantId: string,
    query: ListSalesQuotesQuery = {},
  ): ReturnType<SalesQuoteService['listSalesQuotes']> {
    return this.quotes.listSalesQuotes(tenantId, query);
  }
  getSalesQuote(tenantId: string, quoteId: string): ReturnType<SalesQuoteService['getSalesQuote']> {
    return this.quotes.getSalesQuote(tenantId, quoteId);
  }
  createSalesQuote(
    tenantId: string,
    input: CreateSalesQuoteRequest,
  ): ReturnType<SalesQuoteService['createSalesQuote']> {
    return this.quotes.createSalesQuote(tenantId, input);
  }
  updateSalesQuote(
    tenantId: string,
    quoteId: string,
    input: UpdateSalesQuoteRequest,
  ): ReturnType<SalesQuoteService['updateSalesQuote']> {
    return this.quotes.updateSalesQuote(tenantId, quoteId, input);
  }
  deleteSalesQuote(
    tenantId: string,
    quoteId: string,
  ): ReturnType<SalesQuoteService['deleteSalesQuote']> {
    return this.quotes.deleteSalesQuote(tenantId, quoteId);
  }
  sendSalesQuote(
    tenantId: string,
    quoteId: string,
  ): ReturnType<SalesQuoteService['sendSalesQuote']> {
    return this.quotes.sendSalesQuote(tenantId, quoteId);
  }
  acceptSalesQuote(
    tenantId: string,
    quoteId: string,
  ): ReturnType<SalesQuoteService['acceptSalesQuote']> {
    return this.quotes.acceptSalesQuote(tenantId, quoteId);
  }
  rejectSalesQuote(
    tenantId: string,
    quoteId: string,
  ): ReturnType<SalesQuoteService['rejectSalesQuote']> {
    return this.quotes.rejectSalesQuote(tenantId, quoteId);
  }
  cancelSalesQuote(
    tenantId: string,
    quoteId: string,
  ): ReturnType<SalesQuoteService['cancelSalesQuote']> {
    return this.quotes.cancelSalesQuote(tenantId, quoteId);
  }
  convertSalesQuote(
    tenantId: string,
    quoteId: string,
  ): ReturnType<SalesQuoteService['convertSalesQuote']> {
    return this.quotes.convertSalesQuote(tenantId, quoteId);
  }
}
