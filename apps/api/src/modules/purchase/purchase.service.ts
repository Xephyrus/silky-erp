import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  CreatePurchaseOrderRequest,
  CreatePurchaseReturnRequest,
  CreatePurchaseRfqRequest,
  CreateVendorRequest,
  ListMasterQuery,
  ListPurchaseOrdersQuery,
  ListPurchaseReturnsQuery,
  ListPurchaseRfqsQuery,
  PostPurchaseReturnRequest,
  ReceivePurchaseOrderRequest,
  UnreceivePurchaseOrderRequest,
  UnreturnPurchaseReturnRequest,
  UpdatePurchaseOrderRequest,
  UpdatePurchaseReturnRequest,
  UpdatePurchaseRfqRequest,
  UpdateVendorRequest,
} from '@silky/contracts';
import { PurchaseOrderFulfillmentService } from './purchase-order-fulfillment.service.js';
import { PurchaseOrderService } from './purchase-order.service.js';
import { PurchaseReturnService } from './purchase-return.service.js';
import { PurchaseRfqService } from './purchase-rfq.service.js';
import { VendorService } from './vendor.service.js';

@Injectable()
export class PurchaseService {
  constructor(
    private readonly vendors: VendorService,
    private readonly orders: PurchaseOrderService,
    private readonly orderFulfillment: PurchaseOrderFulfillmentService,
    private readonly rfqs: PurchaseRfqService,
    private readonly returns: PurchaseReturnService,
  ) {}

  applyApprovedPurchaseOrder(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): ReturnType<PurchaseOrderService['applyApprovedPurchaseOrder']> {
    return this.orders.applyApprovedPurchaseOrder(tenantId, orderId, manager);
  }
  revertPurchaseOrderApproval(
    tenantId: string,
    orderId: string,
    manager: EntityManager,
  ): ReturnType<PurchaseOrderService['revertPurchaseOrderApproval']> {
    return this.orders.revertPurchaseOrderApproval(tenantId, orderId, manager);
  }
  applyApprovedPurchaseReturn(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): ReturnType<PurchaseReturnService['applyApprovedPurchaseReturn']> {
    return this.returns.applyApprovedPurchaseReturn(tenantId, returnId, manager);
  }
  revertPurchaseReturnApproval(
    tenantId: string,
    returnId: string,
    manager: EntityManager,
  ): ReturnType<PurchaseReturnService['revertPurchaseReturnApproval']> {
    return this.returns.revertPurchaseReturnApproval(tenantId, returnId, manager);
  }

  listVendors(
    tenantId: string,
    query: ListMasterQuery = {},
  ): ReturnType<VendorService['listVendors']> {
    return this.vendors.listVendors(tenantId, query);
  }
  getVendor(tenantId: string, vendorId: string): ReturnType<VendorService['getVendor']> {
    return this.vendors.getVendor(tenantId, vendorId);
  }
  createVendor(
    tenantId: string,
    input: CreateVendorRequest,
  ): ReturnType<VendorService['createVendor']> {
    return this.vendors.createVendor(tenantId, input);
  }
  updateVendor(
    tenantId: string,
    vendorId: string,
    input: UpdateVendorRequest,
  ): ReturnType<VendorService['updateVendor']> {
    return this.vendors.updateVendor(tenantId, vendorId, input);
  }
  deleteVendor(tenantId: string, vendorId: string): ReturnType<VendorService['deleteVendor']> {
    return this.vendors.deleteVendor(tenantId, vendorId);
  }
  restoreVendor(tenantId: string, vendorId: string): ReturnType<VendorService['restoreVendor']> {
    return this.vendors.restoreVendor(tenantId, vendorId);
  }

  listPurchaseOrders(
    tenantId: string,
    query: ListPurchaseOrdersQuery = {},
  ): ReturnType<PurchaseOrderService['listPurchaseOrders']> {
    return this.orders.listPurchaseOrders(tenantId, query);
  }
  getPurchaseOrder(
    tenantId: string,
    orderId: string,
  ): ReturnType<PurchaseOrderService['getPurchaseOrder']> {
    return this.orders.getPurchaseOrder(tenantId, orderId);
  }
  createPurchaseOrder(
    tenantId: string,
    input: CreatePurchaseOrderRequest,
  ): ReturnType<PurchaseOrderService['createPurchaseOrder']> {
    return this.orders.createPurchaseOrder(tenantId, input);
  }
  createLinkedSubcontractPo(
    tenantId: string,
    input: {
      subcontractOrderId: string;
      vendorId: string;
      warehouseId: string;
      itemId: string;
      quantity: number;
      unitPrice: number;
    },
    manager: EntityManager,
  ): ReturnType<PurchaseOrderService['createLinkedSubcontractPo']> {
    return this.orders.createLinkedSubcontractPo(tenantId, input, manager);
  }
  cancelLinkedSubcontractPo(
    tenantId: string,
    purchaseOrderId: string,
    manager: EntityManager,
  ): ReturnType<PurchaseOrderService['cancelLinkedSubcontractPo']> {
    return this.orders.cancelLinkedSubcontractPo(tenantId, purchaseOrderId, manager);
  }
  markReceivedFromSubcontract(
    tenantId: string,
    purchaseOrderId: string,
    quantity: number,
    manager: EntityManager,
  ): ReturnType<PurchaseOrderFulfillmentService['markReceivedFromSubcontract']> {
    return this.orderFulfillment.markReceivedFromSubcontract(
      tenantId,
      purchaseOrderId,
      quantity,
      manager,
    );
  }
  markUnreceivedFromSubcontract(
    tenantId: string,
    purchaseOrderId: string,
    quantity: number,
    manager: EntityManager,
  ): ReturnType<PurchaseOrderFulfillmentService['markUnreceivedFromSubcontract']> {
    return this.orderFulfillment.markUnreceivedFromSubcontract(
      tenantId,
      purchaseOrderId,
      quantity,
      manager,
    );
  }
  updatePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: UpdatePurchaseOrderRequest,
  ): ReturnType<PurchaseOrderService['updatePurchaseOrder']> {
    return this.orders.updatePurchaseOrder(tenantId, orderId, input);
  }
  deletePurchaseOrder(
    tenantId: string,
    orderId: string,
  ): ReturnType<PurchaseOrderService['deletePurchaseOrder']> {
    return this.orders.deletePurchaseOrder(tenantId, orderId);
  }
  submitPurchaseOrder(
    tenantId: string,
    orderId: string,
  ): ReturnType<PurchaseOrderService['submitPurchaseOrder']> {
    return this.orders.submitPurchaseOrder(tenantId, orderId);
  }
  cancelPurchaseOrder(
    tenantId: string,
    orderId: string,
  ): ReturnType<PurchaseOrderService['cancelPurchaseOrder']> {
    return this.orders.cancelPurchaseOrder(tenantId, orderId);
  }
  receivePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: ReceivePurchaseOrderRequest,
  ): ReturnType<PurchaseOrderFulfillmentService['receivePurchaseOrder']> {
    return this.orderFulfillment.receivePurchaseOrder(tenantId, orderId, input);
  }
  unreceivePurchaseOrder(
    tenantId: string,
    orderId: string,
    input: UnreceivePurchaseOrderRequest,
  ): ReturnType<PurchaseOrderFulfillmentService['unreceivePurchaseOrder']> {
    return this.orderFulfillment.unreceivePurchaseOrder(tenantId, orderId, input);
  }
  createPurchaseOrderFromSalesOrder(
    tenantId: string,
    input: Parameters<PurchaseOrderService['createPurchaseOrderFromSalesOrder']>[1],
  ): ReturnType<PurchaseOrderService['createPurchaseOrderFromSalesOrder']> {
    return this.orders.createPurchaseOrderFromSalesOrder(tenantId, input);
  }
  listLinkedPurchaseOrderIds(
    tenantId: string,
    salesOrderId: string,
  ): ReturnType<PurchaseOrderService['listLinkedPurchaseOrderIds']> {
    return this.orders.listLinkedPurchaseOrderIds(tenantId, salesOrderId);
  }
  listLinkedPurchaseOrderIdsBySalesOrders(
    tenantId: string,
    salesOrderIds: string[],
  ): ReturnType<PurchaseOrderService['listLinkedPurchaseOrderIdsBySalesOrders']> {
    return this.orders.listLinkedPurchaseOrderIdsBySalesOrders(tenantId, salesOrderIds);
  }
  hasActiveLinkedPurchaseOrders(
    tenantId: string,
    salesOrderId: string,
  ): ReturnType<PurchaseOrderService['hasActiveLinkedPurchaseOrders']> {
    return this.orders.hasActiveLinkedPurchaseOrders(tenantId, salesOrderId);
  }
  sumCoveredQuantityByItem(
    tenantId: string,
    salesOrderId: string,
  ): ReturnType<PurchaseOrderService['sumCoveredQuantityByItem']> {
    return this.orders.sumCoveredQuantityByItem(tenantId, salesOrderId);
  }

  listPurchaseRfqs(
    tenantId: string,
    query: ListPurchaseRfqsQuery = {},
  ): ReturnType<PurchaseRfqService['listPurchaseRfqs']> {
    return this.rfqs.listPurchaseRfqs(tenantId, query);
  }
  getPurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): ReturnType<PurchaseRfqService['getPurchaseRfq']> {
    return this.rfqs.getPurchaseRfq(tenantId, rfqId);
  }
  createPurchaseRfq(
    tenantId: string,
    input: CreatePurchaseRfqRequest,
  ): ReturnType<PurchaseRfqService['createPurchaseRfq']> {
    return this.rfqs.createPurchaseRfq(tenantId, input);
  }
  updatePurchaseRfq(
    tenantId: string,
    rfqId: string,
    input: UpdatePurchaseRfqRequest,
  ): ReturnType<PurchaseRfqService['updatePurchaseRfq']> {
    return this.rfqs.updatePurchaseRfq(tenantId, rfqId, input);
  }
  deletePurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): ReturnType<PurchaseRfqService['deletePurchaseRfq']> {
    return this.rfqs.deletePurchaseRfq(tenantId, rfqId);
  }
  sendPurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): ReturnType<PurchaseRfqService['sendPurchaseRfq']> {
    return this.rfqs.sendPurchaseRfq(tenantId, rfqId);
  }
  acceptPurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): ReturnType<PurchaseRfqService['acceptPurchaseRfq']> {
    return this.rfqs.acceptPurchaseRfq(tenantId, rfqId);
  }
  rejectPurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): ReturnType<PurchaseRfqService['rejectPurchaseRfq']> {
    return this.rfqs.rejectPurchaseRfq(tenantId, rfqId);
  }
  cancelPurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): ReturnType<PurchaseRfqService['cancelPurchaseRfq']> {
    return this.rfqs.cancelPurchaseRfq(tenantId, rfqId);
  }
  convertPurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): ReturnType<PurchaseRfqService['convertPurchaseRfq']> {
    return this.rfqs.convertPurchaseRfq(tenantId, rfqId);
  }

  listPurchaseReturns(
    tenantId: string,
    query: ListPurchaseReturnsQuery = {},
  ): ReturnType<PurchaseReturnService['listPurchaseReturns']> {
    return this.returns.listPurchaseReturns(tenantId, query);
  }
  getPurchaseReturn(
    tenantId: string,
    returnId: string,
  ): ReturnType<PurchaseReturnService['getPurchaseReturn']> {
    return this.returns.getPurchaseReturn(tenantId, returnId);
  }
  createPurchaseReturn(
    tenantId: string,
    input: CreatePurchaseReturnRequest,
  ): ReturnType<PurchaseReturnService['createPurchaseReturn']> {
    return this.returns.createPurchaseReturn(tenantId, input);
  }
  updatePurchaseReturn(
    tenantId: string,
    returnId: string,
    input: UpdatePurchaseReturnRequest,
  ): ReturnType<PurchaseReturnService['updatePurchaseReturn']> {
    return this.returns.updatePurchaseReturn(tenantId, returnId, input);
  }
  deletePurchaseReturn(
    tenantId: string,
    returnId: string,
  ): ReturnType<PurchaseReturnService['deletePurchaseReturn']> {
    return this.returns.deletePurchaseReturn(tenantId, returnId);
  }
  submitPurchaseReturn(
    tenantId: string,
    returnId: string,
  ): ReturnType<PurchaseReturnService['submitPurchaseReturn']> {
    return this.returns.submitPurchaseReturn(tenantId, returnId);
  }
  cancelPurchaseReturn(
    tenantId: string,
    returnId: string,
  ): ReturnType<PurchaseReturnService['cancelPurchaseReturn']> {
    return this.returns.cancelPurchaseReturn(tenantId, returnId);
  }
  postPurchaseReturn(
    tenantId: string,
    returnId: string,
    input: PostPurchaseReturnRequest,
  ): ReturnType<PurchaseReturnService['postPurchaseReturn']> {
    return this.returns.postPurchaseReturn(tenantId, returnId, input);
  }
  unreturnPurchaseReturn(
    tenantId: string,
    returnId: string,
    input: UnreturnPurchaseReturnRequest,
  ): ReturnType<PurchaseReturnService['unreturnPurchaseReturn']> {
    return this.returns.unreturnPurchaseReturn(tenantId, returnId, input);
  }
}
