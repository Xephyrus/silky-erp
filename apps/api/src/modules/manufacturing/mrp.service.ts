import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PurchaseOrderStatus } from '@silky/common';
import type {
  CreateMrpPurchaseOrderRequest,
  MrpNetRequirementsDto,
  MrpNetRequirementsRequest,
  PurchaseOrderDto,
} from '@silky/contracts';
import {
  BomEntity,
  ItemEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  StockLevelEntity,
} from '@silky/database';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseService } from '../purchase/purchase.service.js';
import { BomService } from './bom.service.js';
import {
  BomExplodeError,
  explodeBomToLeaves,
  roundBomQty,
} from './bom-explode.util.js';

function requirePositiveQty(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestException(`${field} must be a positive number`);
  }
  const rounded = roundBomQty(n);
  if (!(rounded > 0)) {
    throw new BadRequestException(`${field} must be a positive number`);
  }
  return rounded;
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
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
  ) {}

  async netRequirements(
    tenantId: string,
    input: MrpNetRequirementsRequest,
  ): Promise<MrpNetRequirementsDto> {
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException('warehouseId is required');
    }
    const quantity = requirePositiveQty(input.quantity, 'quantity');
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);

    const bom = await this.resolveActiveBom(tenantId, input);
    const graph = await this.bomService.loadActiveBomGraph(tenantId);
    let leaves: Array<{ itemId: string; quantity: number }>;
    try {
      leaves = explodeBomToLeaves(graph, bom.itemId, quantity);
    } catch (error) {
      if (error instanceof BomExplodeError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
    if (leaves.length === 0) {
      throw new BadRequestException('BOM explode produced no leaf components');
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

    return {
      bomId: bom.id,
      itemId: bom.itemId,
      warehouseId,
      quantity,
      lines: leaves.map((leaf) => {
        const item = itemMap.get(leaf.itemId);
        if (!item) {
          throw new NotFoundException(`Item not found: ${leaf.itemId}`);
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
      }),
    };
  }

  async createPurchaseOrder(
    tenantId: string,
    input: CreateMrpPurchaseOrderRequest,
  ): Promise<PurchaseOrderDto> {
    const vendorId = String(input.vendorId ?? '').trim();
    if (!vendorId) {
      throw new BadRequestException('vendorId is required');
    }
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new BadRequestException('lines are required');
    }
    const lines = input.lines.map((line, index) => {
      const label = `lines[${index}]`;
      const itemId = String(line?.itemId ?? '').trim();
      if (!itemId) {
        throw new BadRequestException(`${label}.itemId is required`);
      }
      const quantity = requirePositiveQty(line.quantity, `${label}.quantity`);
      const unitPrice = Number(line.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new BadRequestException(
          `${label}.unitPrice must be a non-negative number`,
        );
      }
      return {
        itemId,
        quantity,
        unitPrice: roundBomQty(unitPrice),
      };
    });
    return this.purchaseService.createPurchaseOrder(tenantId, {
      vendorId,
      lines,
    });
  }

  private async resolveActiveBom(
    tenantId: string,
    input: MrpNetRequirementsRequest,
  ): Promise<BomEntity> {
    const bomId = input.bomId?.trim();
    if (bomId) {
      const bom = await this.boms.findOne({ where: { id: bomId, tenantId } });
      if (!bom) {
        throw new NotFoundException('BOM not found');
      }
      if (!bom.isActive) {
        throw new BadRequestException('BOM is not active');
      }
      return bom;
    }
    const itemId = input.itemId?.trim();
    if (!itemId) {
      throw new BadRequestException('bomId or itemId is required');
    }
    const bom = await this.boms.findOne({
      where: { tenantId, itemId, isActive: true },
    });
    if (!bom) {
      throw new BadRequestException('Item has no active BOM');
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
    for (const level of levels) {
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
   * Open PO remaining qty excluding DRAFT, scoped to the MRP warehouse.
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
