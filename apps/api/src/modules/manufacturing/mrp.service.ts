import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  LotStatus,
  PurchaseOrderStatus,
  SalesOrderStatus,
  WorkOrderStatus,
} from '@silky/common';
import type {
  CreateMrpPurchaseOrderRequest,
  CreateMrpPurchaseOrderResultDto,
  MrpDemandNetRequirementsDto,
  MrpDemandNetRequirementsRequest,
  MrpNetRequirementsDto,
  MrpNetRequirementsRequest,
} from '@silky/contracts';
import {
  BomEntity,
  ItemEntity,
  LotEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  StockLevelEntity,
  WorkOrderEntity,
  WorkOrderLineEntity,
} from '@silky/database';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { BomService } from './bom.service.js';
import {
  BomExplodeError,
  explodeBomToLeaves,
  roundBomQty,
} from './bom-explode.util.js';

function rethrowBomExplode(error: unknown): never {
  if (error instanceof BomExplodeError) {
    throw new BadRequestException(
      error.args
        ? { message: error.message, args: error.args }
        : error.message,
    );
  }
  throw error;
}

const FIRM_WORK_ORDER_STATUSES = [
  WorkOrderStatus.RELEASED,
  WorkOrderStatus.IN_PROGRESS,
] as const;

const FIRM_SALES_ORDER_STATUSES = [
  SalesOrderStatus.CONFIRMED,
  SalesOrderStatus.PARTIALLY_SHIPPED,
] as const;

function requirePositiveQty(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestException({ message: 'manufacturing.mrp.positiveNumber', args: { field } });
  }
  const rounded = roundBomQty(n);
  if (!(rounded > 0)) {
    throw new BadRequestException({ message: 'manufacturing.mrp.positiveNumber', args: { field } });
  }
  return rounded;
}

function parseIncludeFlag(value: unknown, defaultValue: boolean): boolean {
  if (value === undefined || value === null) return defaultValue;
  return Boolean(value);
}

@Injectable()
export class MrpService {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly purchaseService: PurchaseService,
    private readonly bomService: BomService,
    @InjectRepository(BomEntity)
    private readonly boms: Repository<BomEntity>,
    @InjectRepository(ItemEntity)
    private readonly items: Repository<ItemEntity>,
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
    @InjectRepository(LotEntity)
    private readonly lots: Repository<LotEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
    @InjectRepository(WorkOrderEntity)
    private readonly workOrders: Repository<WorkOrderEntity>,
    @InjectRepository(WorkOrderLineEntity)
    private readonly workOrderLines: Repository<WorkOrderLineEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
  ) {}

  async netRequirements(
    tenantId: string,
    input: MrpNetRequirementsRequest,
  ): Promise<MrpNetRequirementsDto> {
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException('manufacturing.mrp.warehouseIdRequired');
    }
    const quantity = requirePositiveQty(input.quantity, 'quantity');
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const bom = await this.resolveActiveBom(tenantId, input);
    const graph = await this.bomService.loadActiveBomGraph(tenantId);
    let leaves: Array<{ itemId: string; quantity: number }>;
    try {
      leaves = explodeBomToLeaves(
        graph,
        bom.itemId,
        quantity,
        bom.explosionMode,
      );
    } catch (error) {
      rethrowBomExplode(error);
      throw error;
    }
    if (leaves.length === 0) {
      throw new BadRequestException('manufacturing.bom.explodeEmpty');
    }

    const lines = await this.buildNetLines(tenantId, warehouseId, leaves);
    return {
      bomId: bom.id,
      itemId: bom.itemId,
      warehouseId,
      quantity,
      lines,
    };
  }

  async demandNetRequirements(
    tenantId: string,
    input: MrpDemandNetRequirementsRequest,
  ): Promise<MrpDemandNetRequirementsDto> {
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException('manufacturing.mrp.warehouseIdRequired');
    }
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const includeWorkOrders = parseIncludeFlag(input.includeWorkOrders, true);
    const includeSalesOrders = parseIncludeFlag(input.includeSalesOrders, true);
    if (!includeWorkOrders && !includeSalesOrders) {
      throw new BadRequestException('manufacturing.mrp.includeSourceRequired');
    }

    const gross = new Map<string, number>();
    let workOrderCount = 0;
    let salesOrderCount = 0;
    /** Same-warehouse FG coverage from firm WOs; used to avoid double-count with SO explode. */
    let woFgCoverByItem = new Map<string, number>();

    if (includeWorkOrders) {
      const { count, quantities } = await this.sumOpenWorkOrderDemand(
        tenantId,
        warehouseId,
      );
      workOrderCount = count;
      for (const [itemId, qty] of quantities) {
        gross.set(itemId, roundBomQty((gross.get(itemId) ?? 0) + qty));
      }
      if (includeSalesOrders) {
        woFgCoverByItem = await this.sumOpenWorkOrderFgCover(
          tenantId,
          warehouseId,
        );
      }
    }

    if (includeSalesOrders) {
      const { count, quantities } = await this.sumOpenSalesOrderDemand(
        tenantId,
        warehouseId,
        includeWorkOrders ? woFgCoverByItem : undefined,
      );
      salesOrderCount = count;
      for (const [itemId, qty] of quantities) {
        gross.set(itemId, roundBomQty((gross.get(itemId) ?? 0) + qty));
      }
    }

    const leaves = [...gross.entries()]
      .map(([itemId, quantity]) => ({ itemId, quantity: roundBomQty(quantity) }))
      .filter((row) => row.quantity > 1e-9)
      .sort((a, b) => a.itemId.localeCompare(b.itemId));

    const baseLines = await this.buildNetLines(tenantId, warehouseId, leaves);
    const activeBomItemIds = await this.activeBomItemIdSet(
      tenantId,
      baseLines.map((line) => line.itemId),
    );

    return {
      warehouseId,
      includeWorkOrders,
      includeSalesOrders,
      workOrderCount,
      salesOrderCount,
      lines: baseLines.map((line) => ({
        ...line,
        hasActiveBom: activeBomItemIds.has(line.itemId),
      })),
    };
  }

  async createPurchaseOrder(
    tenantId: string,
    input: CreateMrpPurchaseOrderRequest,
  ): Promise<CreateMrpPurchaseOrderResultDto> {
    const vendorId = String(input.vendorId ?? '').trim();
    if (!vendorId) {
      throw new BadRequestException('manufacturing.mrp.vendorIdRequired');
    }
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException('manufacturing.mrp.linesRequired');
    }
    const parsed = input.lines.map((line, index) => {
      const label = `lines[${index}]`;
      const itemId = String(line?.itemId ?? '').trim();
      if (!itemId) {
        throw new BadRequestException({ message: 'manufacturing.mrp.lineItemIdRequired', args: { label } });
      }
      const quantity = requirePositiveQty(line.quantity, `${label}.quantity`);
      const unitPrice = Number(line.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new BadRequestException({ message: 'manufacturing.mrp.unitPriceNonNegative', args: { label } });
      }
      return {
        itemId,
        quantity,
        unitPrice: roundBomQty(unitPrice),
      };
    });

    const activeBomItemIds = await this.activeBomItemIdSet(
      tenantId,
      parsed.map((line) => line.itemId),
    );
    const skippedMakePartItemIds = [
      ...new Set(
        parsed
          .filter((line) => activeBomItemIds.has(line.itemId))
          .map((line) => line.itemId),
      ),
    ];
    const buyLines = parsed.filter((line) => !activeBomItemIds.has(line.itemId));
    if (buyLines.length === 0) {
      throw new BadRequestException('manufacturing.mrp.allMakeParts');
    }

    const purchaseOrder = await this.purchaseService.createPurchaseOrder(
      tenantId,
      {
        vendorId,
        lines: buyLines,
      },
    );
    return { purchaseOrder, skippedMakePartItemIds };
  }

  private async sumOpenWorkOrderDemand(
    tenantId: string,
    warehouseId: string,
  ): Promise<{ count: number; quantities: Map<string, number> }> {
    const quantities = new Map<string, number>();
    const orders = await this.workOrders.find({
      where: {
        tenantId,
        warehouseId,
        status: In([...FIRM_WORK_ORDER_STATUSES]),
      },
      select: ['id'],
    });
    if (orders.length === 0) {
      return { count: 0, quantities };
    }
    const lines = await this.workOrderLines.find({
      where: {
        tenantId,
        workOrderId: In(orders.map((row) => row.id)),
      },
      select: ['componentItemId', 'requiredQuantity', 'issuedQuantity'],
    });
    for (const line of lines) {
      const remaining =
        Number(line.requiredQuantity) - Number(line.issuedQuantity);
      if (!Number.isFinite(remaining) || remaining <= 1e-9) continue;
      quantities.set(
        line.componentItemId,
        roundBomQty((quantities.get(line.componentItemId) ?? 0) + remaining),
      );
    }
    return { count: orders.length, quantities };
  }

  /**
   * Firm WO unfinished FG qty by item (planned − completed), same warehouse.
   * Used to cover open SO FG before BOM explode when both demand sources are on.
   */
  private async sumOpenWorkOrderFgCover(
    tenantId: string,
    warehouseId: string,
  ): Promise<Map<string, number>> {
    const cover = new Map<string, number>();
    const orders = await this.workOrders.find({
      where: {
        tenantId,
        warehouseId,
        status: In([...FIRM_WORK_ORDER_STATUSES]),
      },
      select: ['itemId', 'plannedQuantity', 'completedQuantity'],
    });
    for (const row of orders) {
      const remaining =
        Number(row.plannedQuantity) - Number(row.completedQuantity);
      if (!Number.isFinite(remaining) || remaining <= 1e-9) continue;
      cover.set(
        row.itemId,
        roundBomQty((cover.get(row.itemId) ?? 0) + remaining),
      );
    }
    return cover;
  }

  private async sumOpenSalesOrderDemand(
    tenantId: string,
    warehouseId: string,
    /**
     * When set (both WO+SO included), consume this FG cover against SO open qty
     * before explode so WO component demand is not double-counted.
     */
    woFgCoverByItem?: Map<string, number>,
  ): Promise<{ count: number; quantities: Map<string, number> }> {
    const quantities = new Map<string, number>();
    const remainingCover = woFgCoverByItem
      ? new Map(woFgCoverByItem)
      : null;
    const orders = await this.salesOrders.find({
      where: {
        tenantId,
        warehouseId,
        status: In([...FIRM_SALES_ORDER_STATUSES]),
      },
      select: ['id'],
    });
    if (orders.length === 0) {
      return { count: 0, quantities };
    }
    const lines = await this.salesOrderLines.find({
      where: {
        tenantId,
        salesOrderId: In(orders.map((row) => row.id)),
      },
      select: ['itemId', 'quantity', 'shippedQuantity'],
    });
    const graph = await this.bomService.loadActiveBomGraph(tenantId);
    const activeBoms = await this.boms.find({
      where: { tenantId, isActive: true },
      select: ['itemId', 'explosionMode'],
    });
    const explosionByItem = new Map(
      activeBoms.map((row) => [row.itemId, row.explosionMode]),
    );
    for (const line of lines) {
      let open = Number(line.quantity) - Number(line.shippedQuantity);
      if (!Number.isFinite(open) || open <= 1e-9) continue;
      if (remainingCover) {
        const covered = remainingCover.get(line.itemId) ?? 0;
        if (covered > 1e-9) {
          const applied = Math.min(open, covered);
          open = roundBomQty(open - applied);
          remainingCover.set(
            line.itemId,
            roundBomQty(covered - applied),
          );
        }
      }
      if (open <= 1e-9) continue;
      if (!graph.has(line.itemId)) {
        quantities.set(
          line.itemId,
          roundBomQty((quantities.get(line.itemId) ?? 0) + open),
        );
        continue;
      }
      let exploded: Array<{ itemId: string; quantity: number }>;
      try {
        exploded = explodeBomToLeaves(
          graph,
          line.itemId,
          open,
          explosionByItem.get(line.itemId),
        );
      } catch (error) {
        rethrowBomExplode(error);
        throw error;
      }
      for (const leaf of exploded) {
        quantities.set(
          leaf.itemId,
          roundBomQty((quantities.get(leaf.itemId) ?? 0) + leaf.quantity),
        );
      }
    }
    return { count: orders.length, quantities };
  }

  private async buildNetLines(
    tenantId: string,
    warehouseId: string,
    leaves: Array<{ itemId: string; quantity: number }>,
  ) {
    if (leaves.length === 0) {
      return [];
    }
    const itemIds = leaves.map((leaf) => leaf.itemId);
    const itemRows = await this.items.find({
      where: { tenantId, id: In(itemIds) },
    });
    const itemMap = new Map(itemRows.map((row) => [row.id, row]));
    const availableByItem = await this.sumAvailableByItem(
      tenantId,
      warehouseId,
      itemIds,
    );
    const openPoByItem = await this.sumOpenPurchaseByItem(
      tenantId,
      warehouseId,
      itemIds,
    );

    return leaves.map((leaf) => {
      const item = itemMap.get(leaf.itemId);
      if (!item) {
        throw new NotFoundException({ message: 'manufacturing.mrp.itemNotFound', args: { itemId: leaf.itemId } });
      }
      const availableQuantity = availableByItem.get(leaf.itemId) ?? 0;
      const openPurchaseQuantity = openPoByItem.get(leaf.itemId) ?? 0;
      const netQuantity = roundBomQty(
        Math.max(0, leaf.quantity - availableQuantity - openPurchaseQuantity),
      );
      return {
        itemId: leaf.itemId,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        grossQuantity: leaf.quantity,
        availableQuantity: roundBomQty(availableQuantity),
        openPurchaseQuantity: roundBomQty(openPurchaseQuantity),
        netQuantity,
      };
    });
  }

  private async activeBomItemIdSet(
    tenantId: string,
    itemIds: string[],
  ): Promise<Set<string>> {
    const set = new Set<string>();
    if (itemIds.length === 0) return set;
    const rows = await this.boms.find({
      where: {
        tenantId,
        itemId: In(itemIds),
        isActive: true,
      },
      select: ['itemId'],
    });
    for (const row of rows) {
      set.add(row.itemId);
    }
    return set;
  }

  private async resolveActiveBom(
    tenantId: string,
    input: MrpNetRequirementsRequest,
  ): Promise<BomEntity> {
    const bomId = input.bomId?.trim();
    if (bomId) {
      const bom = await this.boms.findOne({ where: { id: bomId, tenantId } });
      if (!bom) {
        throw new NotFoundException('manufacturing.bom.notFound');
      }
      if (!bom.isActive) {
        throw new BadRequestException('manufacturing.bom.notActive');
      }
      return bom;
    }
    const itemId = input.itemId?.trim();
    if (!itemId) {
      throw new BadRequestException('manufacturing.mrp.bomOrItemRequired');
    }
    const bom = await this.boms.findOne({
      where: { tenantId, itemId, isActive: true },
    });
    if (!bom) {
      throw new BadRequestException('manufacturing.mrp.itemNoActiveBom');
    }
    return bom;
  }

  private async sumAvailableByItem(
    tenantId: string,
    warehouseId: string,
    itemIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (itemIds.length === 0) return map;
    const levels = await this.stockLevels.find({
      where: {
        tenantId,
        warehouseId,
        itemId: In(itemIds),
      },
    });
    const closedLots = await this.lots.find({
      where: {
        tenantId,
        itemId: In(itemIds),
        status: LotStatus.CLOSED,
      },
      select: ['itemId', 'code'],
    });
    const closedKeys = new Set(
      closedLots.map((lot) => `${lot.itemId}::${lot.code}`),
    );
    for (const level of levels) {
      if (
        level.lotCode &&
        closedKeys.has(`${level.itemId}::${level.lotCode}`)
      ) {
        continue;
      }
      const available =
        Number(level.quantity) - Number(level.reservedQuantity ?? 0);
      map.set(
        level.itemId,
        roundBomQty((map.get(level.itemId) ?? 0) + available),
      );
    }
    return map;
  }

  /**
   * Open PO remaining qty including DRAFT, scoped to the MRP warehouse.
   * DRAFT is included so repeated MRP runs do not suggest the same supply
   * again before the generated draft is submitted.
   * Only orders with warehouseId locked (after first receive) count; unassigned
   * SUBMITTED POs are excluded so the same inbound is not deducted at every WH
   * (aligned with reorder suggestions when warehouseId is set).
   */
  private async sumOpenPurchaseByItem(
    tenantId: string,
    warehouseId: string,
    itemIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (itemIds.length === 0) return map;
    const openOrders = await this.purchaseOrders.find({
      where: {
        tenantId,
        warehouseId,
        status: In([
          PurchaseOrderStatus.DRAFT,
          PurchaseOrderStatus.SUBMITTED,
          PurchaseOrderStatus.PARTIALLY_RECEIVED,
        ]),
      },
      select: ['id'],
    });
    if (openOrders.length === 0) return map;
    const lines = await this.purchaseOrderLines.find({
      where: {
        tenantId,
        purchaseOrderId: In(openOrders.map((row) => row.id)),
        itemId: In(itemIds),
      },
      select: ['itemId', 'quantity', 'receivedQuantity'],
    });
    for (const line of lines) {
      const open = Number(line.quantity) - Number(line.receivedQuantity);
      if (!Number.isFinite(open) || open <= 1e-9) continue;
      map.set(line.itemId, roundBomQty((map.get(line.itemId) ?? 0) + open));
    }
    return map;
  }
}
