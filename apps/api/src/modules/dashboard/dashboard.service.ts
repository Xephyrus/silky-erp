import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PurchaseOrderStatus, SalesOrderStatus } from '@silky/common';
import type { DashboardSummaryDto } from '@silky/contracts';
import { PurchaseOrderEntity, SalesOrderEntity } from '@silky/database';
import { FinanceService } from '../finance/finance.service.js';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class DashboardService {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly financeService: FinanceService,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
  ) {}

  async getSummary(tenantId: string): Promise<DashboardSummaryDto> {
    const [
      submitted,
      partiallyReceived,
      confirmed,
      partiallyShipped,
      reorderSuggestions,
      arAging,
      apAging,
    ] = await Promise.all([
      this.purchaseOrders.count({
        where: { tenantId, status: PurchaseOrderStatus.SUBMITTED },
      }),
      this.purchaseOrders.count({
        where: { tenantId, status: PurchaseOrderStatus.PARTIALLY_RECEIVED },
      }),
      this.salesOrders.count({
        where: { tenantId, status: SalesOrderStatus.CONFIRMED },
      }),
      this.salesOrders.count({
        where: { tenantId, status: SalesOrderStatus.PARTIALLY_SHIPPED },
      }),
      this.inventoryService.listReorderSuggestions(tenantId),
      this.financeService.getArAging(tenantId),
      this.financeService.getApAging(tenantId),
    ]);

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
        reorderSuggestionCount: reorderSuggestions.length,
      },
      finance: {
        arOpenAmount: arAging.totalOpenAmount,
        arOpenCount: arAging.lines.length,
        apOpenAmount: apAging.totalOpenAmount,
        apOpenCount: apAging.lines.length,
      },
    };
  }
}
