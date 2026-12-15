import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@silky/common';
import type {
  CreatePriceListRequest,
  ListPriceListsQuery,
  Paginated,
  PriceListDto,
  ResolveSalesPriceDto,
  ResolveSalesPriceRequest,
  UpdatePriceListRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  PriceListEntity,
  PriceListLineEntity,
  TenantEntity,
} from '@silky/database';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { createReferenceCache } from '../../common/ttl-cache.js';
import { InventoryService } from '../inventory/inventory.service.js';

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({
      message: 'common.fieldRequired',
      args: { field },
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({
      message: 'common.fieldRequired',
      args: { field },
    });
  }
  return trimmed;
}

@Injectable()
export class PriceListService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(PriceListEntity)
    private readonly priceLists: Repository<PriceListEntity>,
    @InjectRepository(PriceListLineEntity)
    private readonly priceListLines: Repository<PriceListLineEntity>,
  ) {}

  private readonly referenceCache = createReferenceCache();

  async listPriceLists(
    tenantId: string,
    query: ListPriceListsQuery = {},
  ): Promise<Paginated<PriceListDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    return this.referenceCache.getOrLoad(
      `price-lists:${tenantId}:p${page}:s${pageSize}`,
      async () => {
        const [rows, total] = await this.priceLists.findAndCount({
          where: { tenantId },
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const listIds = rows.map((row) => row.id);
        const allLines =
          listIds.length === 0
            ? []
            : await this.priceListLines.find({
                where: { tenantId, priceListId: In(listIds) },
                order: { itemId: 'ASC' },
              });
        const linesByListId = new Map<string, typeof allLines>();
        for (const line of allLines) {
          const bucket = linesByListId.get(line.priceListId);
          if (bucket) {
            bucket.push(line);
          } else {
            linesByListId.set(line.priceListId, [line]);
          }
        }
        const items = await Promise.all(
          rows.map((row) =>
            this.toPriceListDto(
              row,
              this.priceListLines,
              linesByListId.get(row.id) ?? [],
            ),
          ),
        );
        return {
          items,
          meta: {
            page,
            pageSize,
            total,
            totalPages: Math.max(1, Math.ceil(total / pageSize)),
          },
        };
      },
    );
  }

  async getPriceList(tenantId: string, priceListId: string): Promise<PriceListDto> {
    const row = await this.priceLists.findOne({ where: { id: priceListId, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.priceList.notFound');
    }
    return this.toPriceListDto(row);
  }

  async createPriceList(
    tenantId: string,
    input: CreatePriceListRequest,
  ): Promise<PriceListDto> {
    const code = requireTrimmed(input.code, 'code');
    const name = requireTrimmed(input.name, 'name');
    if (input.lines) {
      await this.assertPriceListLines(tenantId, input.lines);
    }
    const isDefault = Boolean(input.isDefault);

    const savedDto = await this.dataSource.transaction(async (manager) => {
      const priceLists = manager.getRepository(PriceListEntity);
      const priceListLines = manager.getRepository(PriceListLineEntity);
      await this.assertUniquePriceListCode(tenantId, code, undefined, manager);
      if (isDefault) {
        await this.lockTenantForDefaultPriceList(tenantId, manager);
        await this.clearDefaultPriceLists(tenantId, undefined, manager);
      }
      const saved = await priceLists.save(
        priceLists.create({
          tenantId,
          code,
          name,
          isDefault,
          isActive: input.isActive === undefined ? true : Boolean(input.isActive),
        }),
      );
      if (input.lines) {
        await this.replacePriceListLines(
          tenantId,
          saved.id,
          input.lines,
          manager,
          { skipAssert: true },
        );
      }
      return this.toPriceListDto(saved, priceListLines);
    });
    this.referenceCache.deletePrefix(`price-lists:${tenantId}`);
    return savedDto;
  }

  async updatePriceList(
    tenantId: string,
    priceListId: string,
    input: UpdatePriceListRequest,
  ): Promise<PriceListDto> {
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.isDefault === undefined &&
      input.isActive === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.lines !== undefined) {
      await this.assertPriceListLines(tenantId, input.lines);
    }

    const savedDto = await this.dataSource.transaction(async (manager) => {
      const priceLists = manager.getRepository(PriceListEntity);
      const priceListLines = manager.getRepository(PriceListLineEntity);
      const row = await findOneForUpdate(manager, priceLists, {
        id: priceListId,
        tenantId,
      });
      if (!row) {
        throw new NotFoundException('sales.priceList.notFound');
      }
      if (input.code !== undefined) {
        const code = requireTrimmed(input.code, 'code');
        await this.assertUniquePriceListCode(tenantId, code, priceListId, manager);
        row.code = code;
      }
      if (input.name !== undefined) {
        row.name = requireTrimmed(input.name, 'name');
      }
      if (input.isActive !== undefined) {
        row.isActive = Boolean(input.isActive);
      }
      if (input.isDefault !== undefined) {
        const nextDefault = Boolean(input.isDefault);
        if (nextDefault) {
          await this.lockTenantForDefaultPriceList(tenantId, manager);
          await this.clearDefaultPriceLists(tenantId, priceListId, manager);
        }
        row.isDefault = nextDefault;
      }
      await priceLists.save(row);
      if (input.lines !== undefined) {
        await this.replacePriceListLines(
          tenantId,
          row.id,
          input.lines,
          manager,
          { skipAssert: true },
        );
      }
      return this.toPriceListDto(row, priceListLines);
    });
    this.referenceCache.deletePrefix(`price-lists:${tenantId}`);
    return savedDto;
  }

  async deletePriceList(tenantId: string, priceListId: string): Promise<void> {
    const row = await this.priceLists.findOne({ where: { id: priceListId, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.priceList.notFound');
    }
    const bound = await this.customers.count({
      where: { tenantId, priceListId },
      withDeleted: true,
    });
    if (bound > 0) {
      throw new BadRequestException('sales.priceList.cannotDeleteBoundToCustomers');
    }
    await this.priceListLines.delete({ tenantId, priceListId });
    await this.priceLists.softRemove(row);
    this.referenceCache.deletePrefix(`price-lists:${tenantId}`);
  }

  async resolveSalesPrice(
    tenantId: string,
    input: ResolveSalesPriceRequest,
  ): Promise<ResolveSalesPriceDto> {
    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('sales.customer.notFound');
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
    docKind: 'quote' | 'order',
  ): Promise<Array<{ itemId: string; quantity: number; unitPrice: number }>> {
    if (!lines?.length) {
      throw new BadRequestException(`sales.${docKind}.requiresAtLeastOneLine`);
    }
    const resolved: Array<{ itemId: string; quantity: number; unitPrice: number }> =
      [];
    for (const line of lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException(`sales.${docKind}.lineQtyMustBePositive`);
      }
      let unitPrice = line.unitPrice;
      if (unitPrice === undefined) {
        const hit = await this.resolveSalesPrice(tenantId, {
          customerId,
          itemId: line.itemId,
        });
        if (hit.unitPrice == null) {
          throw new BadRequestException({
            message: 'sales.pricedLines.noPriceForItem',
            args: { itemId: line.itemId },
          });
        }
        unitPrice = hit.unitPrice;
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new BadRequestException(`sales.${docKind}.lineUnitPriceNonNegative`);
      }
      resolved.push({ itemId: line.itemId, quantity: line.quantity, unitPrice });
    }
    return resolved;
  }

  private async lockTenantForDefaultPriceList(
    tenantId: string,
    manager: EntityManager,
  ): Promise<void> {
    const tenants = manager.getRepository(TenantEntity);
    const tenant = await findOneForUpdate(manager, tenants, { id: tenantId });
    if (!tenant) {
      throw new NotFoundException('common.tenantNotFound');
    }
  }

  private async clearDefaultPriceLists(
    tenantId: string,
    exceptId?: string,
    manager?: EntityManager,
  ): Promise<void> {
    const priceLists = manager
      ? manager.getRepository(PriceListEntity)
      : this.priceLists;
    const defaults = await priceLists.find({
      where: { tenantId, isDefault: true },
    });
    for (const row of defaults) {
      if (exceptId && row.id === exceptId) continue;
      const locked = manager
        ? await findOneForUpdate(manager, priceLists, {
            id: row.id,
            tenantId,
          })
        : row;
      if (!locked || (exceptId && locked.id === exceptId)) continue;
      locked.isDefault = false;
      await priceLists.save(locked);
    }
  }

  private async assertUniquePriceListCode(
    tenantId: string,
    code: string,
    excludeId?: string,
    manager?: EntityManager,
  ): Promise<void> {
    const priceLists = manager
      ? manager.getRepository(PriceListEntity)
      : this.priceLists;
    const existing = await priceLists.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException({
        message: 'sales.priceList.codeExists',
        args: { code },
      });
    }
  }

  private async toPriceListDto(
    row: PriceListEntity,
    linesRepo: Repository<PriceListLineEntity> = this.priceListLines,
    lines?: PriceListLineEntity[],
  ): Promise<PriceListDto> {
    const resolved =
      lines ??
      (await linesRepo.find({
        where: { priceListId: row.id, tenantId: row.tenantId },
        order: { itemId: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      isDefault: row.isDefault,
      isActive: row.isActive,
      lines: resolved.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        unitPrice: Number(line.unitPrice),
      })),
    };
  }

  private async assertPriceListLines(
    tenantId: string,
    lines: Array<{ itemId: string; unitPrice: number }>,
  ): Promise<void> {
    const seen = new Set<string>();
    for (const line of lines) {
      if (seen.has(line.itemId)) {
        throw new BadRequestException({
          message: 'sales.priceList.duplicateItem',
          args: { itemId: line.itemId },
        });
      }
      seen.add(line.itemId);
      if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
        throw new BadRequestException('sales.priceList.unitPriceNonNegative');
      }
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }
  }

  private async replacePriceListLines(
    tenantId: string,
    priceListId: string,
    lines: Array<{ itemId: string; unitPrice: number }>,
    manager?: EntityManager,
    options?: { skipAssert?: boolean },
  ): Promise<void> {
    if (!options?.skipAssert) {
      await this.assertPriceListLines(tenantId, lines);
    }
    const priceListLines = manager
      ? manager.getRepository(PriceListLineEntity)
      : this.priceListLines;
    await priceListLines.delete({ tenantId, priceListId });
    if (lines.length === 0) return;
    await priceListLines.save(
      lines.map((line) =>
        priceListLines.create({
          tenantId,
          priceListId,
          itemId: line.itemId,
          unitPrice: String(line.unitPrice),
        }),
      ),
    );
  }
}
