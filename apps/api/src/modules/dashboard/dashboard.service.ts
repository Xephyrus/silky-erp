import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import {
  ApprovalRequestStatus,
  PurchaseOrderStatus,
  SalesOrderStatus,
} from '@silky/common';
import type {
  DashboardApprovalStatsDto,
  DashboardRecentOrderDto,
  DashboardSummaryDto,
  DashboardTrendPointDto,
} from '@silky/contracts';
import {
  ApprovalRequestEntity,
  CustomerEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  VendorEntity,
} from '@silky/database';
import { round4 } from '../finance/gl/gl-math.util.js';
import { FinanceService } from '../finance/finance.service.js';
import { InventoryService } from '../inventory/inventory.service.js';

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

@Injectable()
export class DashboardService {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly financeService: FinanceService,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseLines: Repository<PurchaseOrderLineEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesLines: Repository<SalesOrderLineEntity>,
    @InjectRepository(ApprovalRequestEntity)
    private readonly approvals: Repository<ApprovalRequestEntity>,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
  ) {}

  private async purchaseAmounts(
    tenantId: string,
    orderIds: string[],
  ): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    if (orderIds.length === 0) return totals;
    const lines = await this.purchaseLines.find({
      where: { tenantId, purchaseOrderId: In(orderIds) },
    });
    for (const line of lines) {
      const amount = round4(Number(line.quantity) * Number(line.unitPrice));
      totals.set(
        line.purchaseOrderId,
        round4((totals.get(line.purchaseOrderId) ?? 0) + amount),
      );
    }
    return totals;
  }

  private async salesAmounts(
    tenantId: string,
    orderIds: string[],
  ): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    if (orderIds.length === 0) return totals;
    const lines = await this.salesLines.find({
      where: { tenantId, salesOrderId: In(orderIds) },
    });
    for (const line of lines) {
      const amount = round4(Number(line.quantity) * Number(line.unitPrice));
      totals.set(
        line.salesOrderId,
        round4((totals.get(line.salesOrderId) ?? 0) + amount),
      );
    }
    return totals;
  }

  async getSummary(tenantId: string): Promise<DashboardSummaryDto> {
    const now = new Date();
    const monthStarts = Array.from({ length: 6 }, (_, index) => {
      return new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (5 - index), 1),
      );
    });
    const trendStart = monthStarts[0]!;

    const [
      submitted,
      partiallyReceived,
      confirmed,
      partiallyShipped,
      reorderSuggestionCount,
      arTotals,
      apTotals,
      purchaseTrendOrders,
      salesTrendOrders,
      recentPurchaseOrders,
      recentSalesOrders,
      approvalRows,
    ] = await Promise.all([
      this.purchaseOrders.count({
        where: { tenantId, status: PurchaseOrderStatus.SUBMITTED },
      }),
      this.purchaseOrders.count({
        where: {
          tenantId,
          status: PurchaseOrderStatus.PARTIALLY_RECEIVED,
        },
      }),
      this.salesOrders.count({
        where: { tenantId, status: SalesOrderStatus.CONFIRMED },
      }),
      this.salesOrders.count({
        where: { tenantId, status: SalesOrderStatus.PARTIALLY_SHIPPED },
      }),
      this.inventoryService.countReorderSuggestions(tenantId),
      this.financeService.getArAgingTotals(tenantId),
      this.financeService.getApAgingTotals(tenantId),
      this.purchaseOrders.find({
        where: { tenantId, createdAt: MoreThanOrEqual(trendStart) },
        order: { createdAt: 'ASC' },
      }),
      this.salesOrders.find({
        where: { tenantId, createdAt: MoreThanOrEqual(trendStart) },
        order: { createdAt: 'ASC' },
      }),
      this.purchaseOrders.find({
        where: { tenantId },
        order: { createdAt: 'DESC' },
        take: 6,
      }),
      this.salesOrders.find({
        where: { tenantId },
        order: { createdAt: 'DESC' },
        take: 6,
      }),
      this.approvals
        .createQueryBuilder('approval')
        .select('approval.status', 'status')
        .addSelect('COUNT(*)', 'count')
        .where('approval.tenantId = :tenantId', { tenantId })
        .groupBy('approval.status')
        .getRawMany<{ status: string; count: string | number }>(),
    ]);

    const purchaseOrderIds = [
      ...new Set([
        ...purchaseTrendOrders.map((order) => order.id),
        ...recentPurchaseOrders.map((order) => order.id),
      ]),
    ];
    const salesOrderIds = [
      ...new Set([
        ...salesTrendOrders.map((order) => order.id),
        ...recentSalesOrders.map((order) => order.id),
      ]),
    ];
    const [purchaseAmounts, salesAmounts, vendorRows, customerRows] =
      await Promise.all([
        this.purchaseAmounts(tenantId, purchaseOrderIds),
        this.salesAmounts(tenantId, salesOrderIds),
        recentPurchaseOrders.length > 0
          ? this.vendors.find({
              where: {
                tenantId,
                id: In([...new Set(recentPurchaseOrders.map((o) => o.vendorId))]),
              },
            })
          : [],
        recentSalesOrders.length > 0
          ? this.customers.find({
              where: {
                tenantId,
                id: In([...new Set(recentSalesOrders.map((o) => o.customerId))]),
              },
            })
          : [],
      ]);
    const vendorNames = new Map(vendorRows.map((vendor) => [vendor.id, vendor.name]));
    const customerNames = new Map(
      customerRows.map((customer) => [customer.id, customer.name]),
    );

    const buckets = new Map<string, DashboardTrendPointDto>();
    for (const month of monthStarts) {
      buckets.set(monthKey(month), {
        month: monthKey(month),
        purchaseCount: 0,
        salesCount: 0,
        purchaseAmount: 0,
        salesAmount: 0,
      });
    }
    for (const order of purchaseTrendOrders) {
      const point = buckets.get(monthKey(order.createdAt));
      if (!point) continue;
      point.purchaseCount += 1;
      point.purchaseAmount += purchaseAmounts.get(order.id) ?? 0;
    }
    for (const order of salesTrendOrders) {
      const point = buckets.get(monthKey(order.createdAt));
      if (!point) continue;
      point.salesCount += 1;
      point.salesAmount += salesAmounts.get(order.id) ?? 0;
    }

    const recentOrders: DashboardRecentOrderDto[] = [
      ...recentPurchaseOrders.map((order) => ({
        id: order.id,
        type: 'purchase' as const,
        number: order.number,
        status: order.status,
        partnerName: vendorNames.get(order.vendorId) ?? null,
        amount: purchaseAmounts.get(order.id) ?? 0,
        createdAt: order.createdAt.toISOString(),
        href: '/purchase/orders',
      })),
      ...recentSalesOrders.map((order) => ({
        id: order.id,
        type: 'sales' as const,
        number: order.number,
        status: order.status,
        partnerName: customerNames.get(order.customerId) ?? null,
        amount: salesAmounts.get(order.id) ?? 0,
        createdAt: order.createdAt.toISOString(),
        href: '/sales/orders',
      })),
    ]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 7);

    const approvalStats: DashboardApprovalStatsDto = {
      pending: 0,
      approved: 0,
      rejected: 0,
      cancelled: 0,
      total: 0,
    };
    for (const row of approvalRows) {
      const count = Number(row.count);
      approvalStats.total += count;
      if (row.status === ApprovalRequestStatus.PENDING) {
        approvalStats.pending = count;
      } else if (row.status === ApprovalRequestStatus.APPROVED) {
        approvalStats.approved = count;
      } else if (row.status === ApprovalRequestStatus.REJECTED) {
        approvalStats.rejected = count;
      } else if (row.status === ApprovalRequestStatus.CANCELLED) {
        approvalStats.cancelled = count;
      }
    }

    return {
      purchase: {
        submitted,
        partiallyReceived,
      },
      sales: {
        confirmed,
        partiallyShipped,
      },
      inventory: {
        reorderSuggestionCount,
      },
      finance: {
        arOpenAmount: arTotals.totalOpenAmount,
        arOpenCount: arTotals.openCount,
        apOpenAmount: apTotals.totalOpenAmount,
        apOpenCount: apTotals.openCount,
      },
      trend: [...buckets.values()],
      approvalStats,
      recentOrders,
      todos: [
        {
          key: 'pendingApprovals',
          count: approvalStats.pending,
          href: '/approvals',
        },
        {
          key: 'purchaseSubmitted',
          count: submitted,
          href: '/purchase/orders',
        },
        {
          key: 'salesConfirmed',
          count: confirmed,
          href: '/sales/orders',
        },
        {
          key: 'reorderSuggestions',
          count: reorderSuggestionCount,
          href: '/inventory/stock',
        },
      ],
    };
  }
}
