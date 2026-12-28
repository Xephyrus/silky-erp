import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { SalesOrderStatus, WorkOrderStatus } from '@silky/common';
import type {
  CreateMrpPurchaseOrderRequest,
  CreateMrpPurchaseOrderResultDto,
  CreateMrpWorkOrderRequest,
  CreateMrpWorkOrderResultDto,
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
import { businessTodayIsoDate } from '../../common/business-date.js';
import {
  isBlockedLotStatus,
  isExpiredLotDate,
} from '../inventory/lot-filter.util.js';
import {
  OPEN_PURCHASE_SUPPLY_STATUSES,
  openPurchaseRemaining,
} from '../purchase/open-purchase-supply.util.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { BomService } from './resources/bom.service.js';
import { parseBooleanFlag } from './wo/boolean-input.util.js';
import {
  ActiveBomGraph,
  BomExplodeError,
  explodeBomWithLevelNetting,
  roundBomQty,
} from './resources/bom-explode.util.js';
import { WorkOrderService } from './wo/work-order.service.js';
import {
  applySoFgCoverage,
  workOrderFgRemaining,
} from './wo/wo-so-peg.util.js';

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

/** Open WO component demand (issued path only). */
const FIRM_WORK_ORDER_STATUSES = [
  WorkOrderStatus.RELEASED,
  WorkOrderStatus.IN_PROGRESS,
] as const;

/** Planned FG supply for level-net / cover (mirrors DRAFT PO as open buy supply). */
const OPEN_WORK_ORDER_SUPPLY_STATUSES = [
  WorkOrderStatus.DRAFT,
  WorkOrderStatus.PENDING_APPROVAL,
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

function parseIncludeFlag(
  value: unknown,
  field: string,
  defaultValue: boolean,
): boolean {
  if (value === undefined || value === null) return defaultValue;
  return parseBooleanFlag(value, field);
}

/** All finished-good + component item ids present in the active BOM graph. */
function collectGraphItemIds(graph: ActiveBomGraph): string[] {
  const ids = new Set<string>();
  for (const [itemId, node] of graph) {
    ids.add(itemId);
    for (const line of node.lines) {
      ids.add(line.componentItemId);
    }
  }
  return [...ids];
}

@Injectable()
export class MrpService {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly purchaseService: PurchaseService,
    private readonly workOrderService: WorkOrderService,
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
    const supplyByItem = await this.buildLevelSupplyByItem(
      tenantId,
      warehouseId,
      collectGraphItemIds(graph),
    );
    let leaves: Array<{ itemId: string; quantity: number }>;
    try {
      leaves = explodeBomWithLevelNetting(
        graph,
        bom.itemId,
        quantity,
        bom.explosionMode,
        supplyByItem,
      );
    } catch (error) {
      rethrowBomExplode(error);
      throw error;
    }
    // Empty after level-net means intermediate supply covered all cascade.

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

    const includeWorkOrders = parseIncludeFlag(
      input.includeWorkOrders,
      'includeWorkOrders',
      true,
    );
    const includeSalesOrders = parseIncludeFlag(
      input.includeSalesOrders,
      'includeSalesOrders',
      true,
    );
    if (!includeWorkOrders && !includeSalesOrders) {
      throw new BadRequestException('manufacturing.mrp.includeSourceRequired');
    }

    const gross = new Map<string, number>();
    let workOrderCount = 0;
    let salesOrderCount = 0;
    /** Unpegged firm WO FG cover by item (covers any SO of that FG). */
    let woFgCoverByItem = new Map<string, number>();
    /** Pegged firm WO FG cover by sales order line id. */
    let woPeggedCoverByLine = new Map<string, number>();

    if (includeWorkOrders) {
      const { count, quantities } = await this.sumOpenWorkOrderDemand(
        tenantId,
        warehouseId,
      );
      workOrderCount = count;
      for (const [itemId, qty] of quantities) {
        gross.set(itemId, roundBomQty((gross.get(itemId) ?? 0) + qty));
      }
    }

    if (includeSalesOrders) {
      // Planned/firm WO output is a supply source for SO demand even when the
      // caller is not exploding the WOs' own component demand.
      woFgCoverByItem = await this.sumUnpeggedWorkOrderFgCover(
        tenantId,
        warehouseId,
      );
      woPeggedCoverByLine = await this.sumPeggedWorkOrderFgCover(
        tenantId,
        warehouseId,
      );
      const { count, quantities } = await this.sumOpenSalesOrderDemand(
        tenantId,
        warehouseId,
        includeWorkOrders ? woFgCoverByItem : undefined,
        includeWorkOrders ? woPeggedCoverByLine : undefined,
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

    const lines = await this.buildNetLines(
      tenantId,
      warehouseId,
      leaves,
      true,
    );

    return {
      warehouseId,
      includeWorkOrders,
      includeSalesOrders,
      workOrderCount,
      salesOrderCount,
      lines,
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
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException('manufacturing.mrp.warehouseIdRequired');
    }
    await this.inventoryService.assertFulfillmentWarehouse(
      tenantId,
      warehouseId,
    );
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
        warehouseId,
        lines: buyLines,
      },
    );
    return { purchaseOrder, skippedMakePartItemIds };
  }

  async createWorkOrders(
    tenantId: string,
    input: CreateMrpWorkOrderRequest,
  ): Promise<CreateMrpWorkOrderResultDto> {
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException('manufacturing.mrp.warehouseIdRequired');
    }
    await this.inventoryService.assertFulfillmentWarehouse(
      tenantId,
      warehouseId,
    );
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException('manufacturing.mrp.linesRequired');
    }
    const notes = input.notes == null ? undefined : String(input.notes).trim() || undefined;
    const parsed = input.lines.map((line, index) => {
      const label = `lines[${index}]`;
      const itemId = String(line?.itemId ?? '').trim();
      if (!itemId) {
        throw new BadRequestException({
          message: 'manufacturing.mrp.lineItemIdRequired',
          args: { label },
        });
      }
      const quantity = requirePositiveQty(line.quantity, `${label}.quantity`);
      const dueDate =
        line.dueDate === undefined || line.dueDate === null
          ? undefined
          : String(line.dueDate).trim() || undefined;
      return { itemId, quantity, dueDate };
    });

    const itemIds = [...new Set(parsed.map((line) => line.itemId))];
    const activeBoms = await this.boms.find({
      where: {
        tenantId,
        itemId: In(itemIds),
        isActive: true,
      },
      select: ['id', 'itemId'],
    });
    const bomByItemId = new Map(activeBoms.map((row) => [row.itemId, row.id]));
    const skippedBuyPartItemIds = [
      ...new Set(parsed.filter((line) => !bomByItemId.has(line.itemId)).map((l) => l.itemId)),
    ];
    const makeLines = parsed.filter((line) => bomByItemId.has(line.itemId));
    if (makeLines.length === 0) {
      throw new BadRequestException('manufacturing.mrp.allBuyParts');
    }

    const workOrders = [];
    for (const line of makeLines) {
      const bomId = bomByItemId.get(line.itemId)!;
      workOrders.push(
        await this.workOrderService.createWorkOrder(tenantId, {
          bomId,
          warehouseId,
          plannedQuantity: line.quantity,
          dueDate: line.dueDate,
          notes,
        }),
      );
    }
    return { workOrders, skippedBuyPartItemIds };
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
   * Unpegged planned WO unfinished FG by item — covers any open SO of that FG.
   * Includes DRAFT/PENDING (same idea as DRAFT PO open buy supply).
   */
  private async sumUnpeggedWorkOrderFgCover(
    tenantId: string,
    warehouseId: string,
  ): Promise<Map<string, number>> {
    const cover = new Map<string, number>();
    const orders = await this.workOrders.find({
      where: {
        tenantId,
        warehouseId,
        status: In([...OPEN_WORK_ORDER_SUPPLY_STATUSES]),
        salesOrderId: IsNull(),
      },
      select: ['itemId', 'plannedQuantity', 'completedQuantity'],
    });
    for (const row of orders) {
      const remaining = workOrderFgRemaining(
        row.plannedQuantity,
        row.completedQuantity,
      );
      if (remaining <= 0) continue;
      cover.set(
        row.itemId,
        roundBomQty((cover.get(row.itemId) ?? 0) + remaining),
      );
    }
    return cover;
  }

  /** Pegged planned WO unfinished FG keyed by salesOrderLineId. */
  private async sumPeggedWorkOrderFgCover(
    tenantId: string,
    warehouseId: string,
  ): Promise<Map<string, number>> {
    const cover = new Map<string, number>();
    const orders = await this.workOrders.find({
      where: {
        tenantId,
        warehouseId,
        status: In([...OPEN_WORK_ORDER_SUPPLY_STATUSES]),
        salesOrderLineId: Not(IsNull()),
      },
      select: ['salesOrderLineId', 'plannedQuantity', 'completedQuantity'],
    });
    for (const row of orders) {
      if (!row.salesOrderLineId) continue;
      const remaining = workOrderFgRemaining(
        row.plannedQuantity,
        row.completedQuantity,
      );
      if (remaining <= 0) continue;
      cover.set(
        row.salesOrderLineId,
        roundBomQty((cover.get(row.salesOrderLineId) ?? 0) + remaining),
      );
    }
    return cover;
  }

  private async sumOpenSalesOrderDemand(
    tenantId: string,
    warehouseId: string,
    /**
     * Unpegged WO FG cover by item (both sources on).
     */
    woFgCoverByItem?: Map<string, number>,
    /**
     * Pegged WO FG cover by sales order line id.
     */
    woPeggedCoverByLine?: Map<string, number>,
  ): Promise<{ count: number; quantities: Map<string, number> }> {
    const quantities = new Map<string, number>();
    const remainingCover = woFgCoverByItem
      ? new Map(woFgCoverByItem)
      : null;
    const peggedCover = woPeggedCoverByLine
      ? new Map(woPeggedCoverByLine)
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
      select: ['id', 'itemId', 'quantity', 'shippedQuantity'],
    });
    const graph = await this.bomService.loadActiveBomGraph(tenantId);
    const activeBoms = await this.boms.find({
      where: { tenantId, isActive: true },
      select: ['itemId', 'explosionMode'],
    });
    const explosionByItem = new Map(
      activeBoms.map((row) => [row.itemId, row.explosionMode]),
    );
    /** Shared across SO lines so intermediate supply is not double-counted. */
    const supplyByItem = await this.buildLevelSupplyByItem(
      tenantId,
      warehouseId,
      collectGraphItemIds(graph),
      true,
    );
    for (const line of lines) {
      const rawOpen = Number(line.quantity) - Number(line.shippedQuantity);
      if (!Number.isFinite(rawOpen) || rawOpen <= 1e-9) continue;
      const open = applySoFgCoverage({
        openQuantity: rawOpen,
        peggedCover: peggedCover?.get(line.id) ?? 0,
        unpeggedCoverByItem: remainingCover,
        itemId: line.itemId,
      });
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
        exploded = explodeBomWithLevelNetting(
          graph,
          line.itemId,
          open,
          explosionByItem.get(line.itemId),
          supplyByItem,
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

  /**
   * Intermediate supply for level-net explode: warehouse available + open PO
   * remaining + firm WO unfinished FG. Mutated by explodeBomWithLevelNetting.
   */
  private async buildLevelSupplyByItem(
    tenantId: string,
    warehouseId: string,
    itemIds: string[],
    ignoreReserved = false,
  ): Promise<Map<string, number>> {
    const supply = new Map<string, number>();
    if (itemIds.length === 0) return supply;
    const availableByItem = await this.sumAvailableByItem(
      tenantId,
      warehouseId,
      itemIds,
      ignoreReserved,
    );
    const openPoByItem = await this.sumOpenPurchaseByItem(
      tenantId,
      warehouseId,
      itemIds,
    );
    const woFgByItem = await this.sumFirmWorkOrderFgByItem(
      tenantId,
      warehouseId,
    );
    for (const itemId of itemIds) {
      const total = roundBomQty(
        (availableByItem.get(itemId) ?? 0) +
          (openPoByItem.get(itemId) ?? 0) +
          (woFgByItem.get(itemId) ?? 0),
      );
      if (total > 0) {
        supply.set(itemId, total);
      }
    }
    return supply;
  }

  /** Planned WO unfinished FG by finished-good item (any peg; incl. DRAFT). */
  private async sumFirmWorkOrderFgByItem(
    tenantId: string,
    warehouseId: string,
  ): Promise<Map<string, number>> {
    const cover = new Map<string, number>();
    const orders = await this.workOrders.find({
      where: {
        tenantId,
        warehouseId,
        status: In([...OPEN_WORK_ORDER_SUPPLY_STATUSES]),
      },
      select: ['itemId', 'plannedQuantity', 'completedQuantity'],
    });
    for (const row of orders) {
      const remaining = workOrderFgRemaining(
        row.plannedQuantity,
        row.completedQuantity,
      );
      if (remaining <= 0) continue;
      cover.set(
        row.itemId,
        roundBomQty((cover.get(row.itemId) ?? 0) + remaining),
      );
    }
    return cover;
  }

  private async buildNetLines(
    tenantId: string,
    warehouseId: string,
    leaves: Array<{ itemId: string; quantity: number }>,
    ignoreReserved = false,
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
      ignoreReserved,
    );
    const openPoByItem = await this.sumOpenPurchaseByItem(
      tenantId,
      warehouseId,
      itemIds,
    );
    const openWoByItem = await this.sumFirmWorkOrderFgByItem(
      tenantId,
      warehouseId,
    );
    const activeBomItemIds = await this.activeBomItemIdSet(tenantId, itemIds);

    return leaves.map((leaf) => {
      const item = itemMap.get(leaf.itemId);
      if (!item) {
        throw new NotFoundException({ message: 'manufacturing.mrp.itemNotFound', args: { itemId: leaf.itemId } });
      }
      const availableQuantity = availableByItem.get(leaf.itemId) ?? 0;
      const openPurchaseQuantity = openPoByItem.get(leaf.itemId) ?? 0;
      const openWorkOrderQuantity = openWoByItem.get(leaf.itemId) ?? 0;
      const netQuantity = roundBomQty(
        Math.max(
          0,
          leaf.quantity -
            availableQuantity -
            openPurchaseQuantity -
            openWorkOrderQuantity,
        ),
      );
      return {
        itemId: leaf.itemId,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        grossQuantity: leaf.quantity,
        availableQuantity: roundBomQty(availableQuantity),
        openPurchaseQuantity: roundBomQty(openPurchaseQuantity),
        openWorkOrderQuantity: roundBomQty(openWorkOrderQuantity),
        netQuantity,
        hasActiveBom: activeBomItemIds.has(leaf.itemId),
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
    ignoreReserved = false,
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
    const lotRows = await this.lots.find({
      where: {
        tenantId,
        itemId: In(itemIds),
      },
      select: ['itemId', 'code', 'status', 'expiryDate'],
    });
    const today = businessTodayIsoDate();
    const blockedKeys = new Set(
      lotRows
        .filter(
          (lot) =>
            isBlockedLotStatus(lot.status) ||
            isExpiredLotDate(lot.expiryDate, today),
        )
        .map((lot) => `${lot.itemId}::${lot.code}`),
    );
    for (const level of levels) {
      if (
        level.lotCode &&
        blockedKeys.has(`${level.itemId}::${level.lotCode}`)
      ) {
        continue;
      }
      const available =
        Number(level.quantity) -
        (ignoreReserved ? 0 : Number(level.reservedQuantity ?? 0));
      map.set(
        level.itemId,
        roundBomQty((map.get(level.itemId) ?? 0) + available),
      );
    }
    return map;
  }

  /**
   * Open PO remaining qty for a planning warehouse: DRAFT / PENDING_APPROVAL /
   * SUBMITTED / PARTIALLY_RECEIVED. Counts only POs locked to this warehouse
   * (unassigned POs are excluded to avoid multi-warehouse double-count).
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
        status: In(OPEN_PURCHASE_SUPPLY_STATUSES),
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
      const open = openPurchaseRemaining(line.quantity, line.receivedQuantity);
      if (open <= 0) continue;
      map.set(line.itemId, roundBomQty((map.get(line.itemId) ?? 0) + open));
    }
    return map;
  }
}
