import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import type {
  CreatePriceListRequest,
  PriceListDto,
  ResolveSalesPriceDto,
  ResolveSalesPriceRequest,
  UpdatePriceListRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  PriceListEntity,
  PriceListLineEntity,
} from '@silky/database';
import { InventoryService } from '../inventory/inventory.service.js';

@Injectable()
export class PriceListService {
  constructor(
    private readonly inventoryService: InventoryService,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(PriceListEntity)
    private readonly priceLists: Repository<PriceListEntity>,
    @InjectRepository(PriceListLineEntity)
    private readonly priceListLines: Repository<PriceListLineEntity>,
  ) {}

  async listPriceLists(tenantId: string): Promise<PriceListDto[]> {
    const rows = await this.priceLists.find({
      where: { tenantId },
      order: { code: 'ASC' },
    });
    return Promise.all(rows.map((row) => this.toPriceListDto(row)));
  }

  async getPriceList(tenantId: string, priceListId: string): Promise<PriceListDto> {
    const row = await this.priceLists.findOne({ where: { id: priceListId, tenantId } });
    if (!row) {
      throw new NotFoundException('Price list not found');
    }
    return this.toPriceListDto(row);
  }

  async createPriceList(
    tenantId: string,
    input: CreatePriceListRequest,
  ): Promise<PriceListDto> {
    const code = input.code.trim();
    const name = input.name.trim();
    if (!code || !name) {
      throw new BadRequestException('code and name are required');
    }
    await this.assertUniquePriceListCode(tenantId, code);
    const isDefault = Boolean(input.isDefault);
    if (isDefault) {
      await this.clearDefaultPriceLists(tenantId);
    }
    const saved = await this.priceLists.save(
      this.priceLists.create({
        tenantId,
        code,
        name,
        isDefault,
        isActive: input.isActive === undefined ? true : Boolean(input.isActive),
      }),
    );
    if (input.lines) {
      await this.replacePriceListLines(tenantId, saved.id, input.lines);
    }
    return this.toPriceListDto(saved);
  }

  async updatePriceList(
    tenantId: string,
    priceListId: string,
    input: UpdatePriceListRequest,
  ): Promise<PriceListDto> {
    const row = await this.priceLists.findOne({ where: { id: priceListId, tenantId } });
    if (!row) {
      throw new NotFoundException('Price list not found');
    }
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.isDefault === undefined &&
      input.isActive === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      await this.assertUniquePriceListCode(tenantId, code, priceListId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    if (input.isActive !== undefined) {
      row.isActive = Boolean(input.isActive);
    }
    if (input.isDefault !== undefined) {
      const nextDefault = Boolean(input.isDefault);
      if (nextDefault) {
        await this.clearDefaultPriceLists(tenantId, priceListId);
      }
      row.isDefault = nextDefault;
    }
    await this.priceLists.save(row);
    if (input.lines !== undefined) {
      await this.replacePriceListLines(tenantId, row.id, input.lines);
    }
    return this.toPriceListDto(row);
  }

  async deletePriceList(tenantId: string, priceListId: string): Promise<void> {
    const row = await this.priceLists.findOne({ where: { id: priceListId, tenantId } });
    if (!row) {
      throw new NotFoundException('Price list not found');
    }
    const bound = await this.customers.count({
      where: { tenantId, priceListId },
      withDeleted: true,
    });
    if (bound > 0) {
      throw new BadRequestException('Cannot delete price list bound to customers');
    }
    await this.priceListLines.delete({ tenantId, priceListId });
    await this.priceLists.softRemove(row);
  }

  async resolveSalesPrice(
    tenantId: string,
    input: ResolveSalesPriceRequest,
  ): Promise<ResolveSalesPriceDto> {
    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('Customer not found');
    }
    await this.inventoryService.assertItem(tenantId, input.itemId);

    const tryList = async (
      priceListId: string | null,
      source: 'customer' | 'default',
    ): Promise<ResolveSalesPriceDto | null> => {
      if (!priceListId) return null;
      const list = await this.priceLists.findOne({
        where: { id: priceListId, tenantId, isActive: true },
      });
      if (!list) return null;
      const line = await this.priceListLines.findOne({
        where: { tenantId, priceListId: list.id, itemId: input.itemId },
      });
      if (!line) return null;
      return {
        customerId: input.customerId,
        itemId: input.itemId,
        unitPrice: Number(line.unitPrice),
        source,
        priceListId: list.id,
      };
    };

    const fromCustomer = await tryList(customer.priceListId, 'customer');
    if (fromCustomer) return fromCustomer;

    const defaultList = await this.priceLists.findOne({
      where: { tenantId, isDefault: true, isActive: true },
    });
    const fromDefault = await tryList(defaultList?.id ?? null, 'default');
    if (fromDefault) return fromDefault;

    return {
      customerId: input.customerId,
      itemId: input.itemId,
      unitPrice: null,
      source: null,
      priceListId: null,
    };
  }

  async resolvePricedLines(
    tenantId: string,
    customerId: string,
    lines: Array<{ itemId: string; quantity: number; unitPrice?: number }>,
    label: string,
  ): Promise<Array<{ itemId: string; quantity: number; unitPrice: number }>> {
    if (!lines?.length) {
      throw new BadRequestException(`${label} requires at least one line`);
    }
    const resolved: Array<{ itemId: string; quantity: number; unitPrice: number }> =
      [];
    for (const line of lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException(`${label} line quantity must be positive`);
      }
      let unitPrice = line.unitPrice;
      if (unitPrice === undefined) {
        const hit = await this.resolveSalesPrice(tenantId, {
          customerId,
          itemId: line.itemId,
        });
        if (hit.unitPrice == null) {
          throw new BadRequestException(
            `No price for item ${line.itemId}; provide unitPrice or configure a price list`,
          );
        }
        unitPrice = hit.unitPrice;
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new BadRequestException(`${label} line unit price must be >= 0`);
      }
      resolved.push({ itemId: line.itemId, quantity: line.quantity, unitPrice });
    }
    return resolved;
  }

  private async clearDefaultPriceLists(
    tenantId: string,
    exceptId?: string,
  ): Promise<void> {
    const defaults = await this.priceLists.find({
      where: { tenantId, isDefault: true },
    });
    for (const row of defaults) {
      if (exceptId && row.id === exceptId) continue;
      row.isDefault = false;
      await this.priceLists.save(row);
    }
  }

  private async assertUniquePriceListCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.priceLists.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException(`Price list code already exists: ${code}`);
    }
  }

  private async toPriceListDto(row: PriceListEntity): Promise<PriceListDto> {
    const lines = await this.priceListLines.find({
      where: { priceListId: row.id, tenantId: row.tenantId },
      order: { itemId: 'ASC' },
    });
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      isDefault: row.isDefault,
      isActive: row.isActive,
      lines: lines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        unitPrice: Number(line.unitPrice),
      })),
    };
  }

  private async replacePriceListLines(
    tenantId: string,
    priceListId: string,
    lines: Array<{ itemId: string; unitPrice: number }>,
  ): Promise<void> {
    const seen = new Set<string>();
    for (const line of lines) {
      if (seen.has(line.itemId)) {
        throw new BadRequestException(`Duplicate price list item: ${line.itemId}`);
      }
      seen.add(line.itemId);
      if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
        throw new BadRequestException('Price list unit price must be >= 0');
      }
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }
    await this.priceListLines.delete({ tenantId, priceListId });
    if (lines.length === 0) return;
    await this.priceListLines.save(
      lines.map((line) =>
        this.priceListLines.create({
          tenantId,
          priceListId,
          itemId: line.itemId,
          unitPrice: String(line.unitPrice),
        }),
      ),
    );
  }
}
