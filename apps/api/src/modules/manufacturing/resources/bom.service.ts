import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import { BomExplosionMode, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@silky/common';
import type {
  BomDto,
  BomLineDto,
  BomLineInput,
  CreateBomRequest,
  ListBomsQuery,
  Paginated,
  UpdateBomRequest,
} from '@silky/contracts';
import { BomEntity, BomLineEntity, ItemEntity } from '@silky/database';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import {
  ActiveBomGraph,
  assertBomSaveAcyclic,
  BomExplodeError,
  BomGraphNode,
  requireBomExplosionMode,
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

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({
      message: 'manufacturing.bom.fieldRequired',
      args: { field },
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({
      message: 'manufacturing.bom.fieldRequired',
      args: { field },
    });
  }
  return trimmed;
}

function requirePositiveQty(value: unknown, field: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new BadRequestException({
      message: 'manufacturing.bom.positiveNumber',
      args: { field },
    });
  }
  const rounded = roundBomQty(n);
  if (!(rounded > 0)) {
    throw new BadRequestException({
      message: 'manufacturing.bom.positiveNumber',
      args: { field },
    });
  }
  return rounded;
}

function parseExplosionMode(value: unknown): BomExplosionMode {
  try {
    return requireBomExplosionMode(value);
  } catch (error) {
    rethrowBomExplode(error);
  }
}

@Injectable()
export class BomService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    @InjectRepository(BomEntity)
    private readonly boms: Repository<BomEntity>,
    @InjectRepository(BomLineEntity)
    private readonly bomLines: Repository<BomLineEntity>,
  ) {}

  async listBoms(
    tenantId: string,
    query: ListBomsQuery = {},
  ): Promise<Paginated<BomDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const [rows, total] = await this.boms.findAndCount({
      where: { tenantId },
      order: { code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const bomIds = rows.map((row) => row.id);
    const allLines =
      bomIds.length === 0
        ? []
        : await this.bomLines.find({
            where: { tenantId, bomId: In(bomIds) },
            order: { createdAt: 'ASC' },
          });
    const linesByBomId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByBomId.get(line.bomId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByBomId.set(line.bomId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toBomDto(row, undefined, linesByBomId.get(row.id) ?? []),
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
  }

  async getBom(tenantId: string, bomId: string): Promise<BomDto> {
    const row = await this.boms.findOne({ where: { id: bomId, tenantId } });
    if (!row) {
      throw new NotFoundException('manufacturing.bom.notFound');
    }
    return this.toBomDto(row);
  }

  async createBom(tenantId: string, input: CreateBomRequest): Promise<BomDto> {
    const code = requireTrimmed(input.code, 'code');
    const name = requireTrimmed(input.name, 'name');
    const itemId = requireTrimmed(input.itemId, 'itemId');
    const outputQuantity = requirePositiveQty(
      input.outputQuantity ?? 1,
      'outputQuantity',
    );
    const isActive = input.isActive === undefined ? true : Boolean(input.isActive);
    const explosionMode = parseExplosionMode(input.explosionMode);
    const lines = this.normalizeLines(input.lines, itemId);
    await this.inventoryService.assertItem(tenantId, itemId);
    for (const line of lines) {
      await this.inventoryService.assertItem(tenantId, line.componentItemId);
    }

    return this.dataSource.transaction(async (manager) => {
      const boms = manager.getRepository(BomEntity);
      const bomLines = manager.getRepository(BomLineEntity);
      await this.assertUniqueCode(tenantId, code, undefined, manager);
      if (isActive) {
        await this.lockItemAndClearActiveBoms(tenantId, itemId, undefined, manager);
        await this.assertProposedBomAcyclic(
          tenantId,
          {
            itemId,
            outputQuantity,
            lines,
          },
          undefined,
          manager,
        );
      }
      const saved = await boms.save(
        boms.create({
          tenantId,
          code,
          name,
          itemId,
          outputQuantity: String(outputQuantity),
          isActive,
          explosionMode,
        }),
      );
      await bomLines.save(
        lines.map((line) =>
          bomLines.create({
            tenantId,
            bomId: saved.id,
            componentItemId: line.componentItemId,
            quantity: String(line.quantity),
          }),
        ),
      );
      return this.toBomDto(saved, bomLines);
    });
  }

  async updateBom(
    tenantId: string,
    bomId: string,
    input: UpdateBomRequest,
  ): Promise<BomDto> {
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.itemId === undefined &&
      input.outputQuantity === undefined &&
      input.isActive === undefined &&
      input.explosionMode === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }

    return this.dataSource.transaction(async (manager) => {
      const boms = manager.getRepository(BomEntity);
      const bomLines = manager.getRepository(BomLineEntity);
      const row = await findOneForUpdate(manager, boms, { id: bomId, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.bom.notFound');
      }

      if (input.code !== undefined) {
        const code = requireTrimmed(input.code, 'code');
        await this.assertUniqueCode(tenantId, code, bomId, manager);
        row.code = code;
      }
      if (input.name !== undefined) {
        row.name = requireTrimmed(input.name, 'name');
      }
      if (input.itemId !== undefined) {
        const itemId = requireTrimmed(input.itemId, 'itemId');
        await this.inventoryService.assertItem(tenantId, itemId);
        row.itemId = itemId;
      }
      if (input.outputQuantity !== undefined) {
        row.outputQuantity = String(
          requirePositiveQty(input.outputQuantity, 'outputQuantity'),
        );
      }
      if (input.explosionMode !== undefined) {
        row.explosionMode = parseExplosionMode(input.explosionMode);
      }

      const nextActive =
        input.isActive === undefined ? row.isActive : Boolean(input.isActive);
      if (nextActive) {
        await this.lockItemAndClearActiveBoms(
          tenantId,
          row.itemId,
          bomId,
          manager,
        );
      }
      row.isActive = nextActive;

      if (input.lines !== undefined) {
        const lines = this.normalizeLines(input.lines, row.itemId);
        for (const line of lines) {
          await this.inventoryService.assertItem(tenantId, line.componentItemId);
        }
        await bomLines.delete({ bomId: row.id, tenantId });
        await bomLines.save(
          lines.map((line) =>
            bomLines.create({
              tenantId,
              bomId: row.id,
              componentItemId: line.componentItemId,
              quantity: String(line.quantity),
            }),
          ),
        );
      }

      if (nextActive) {
        const lineRows = await bomLines.find({
          where: { bomId: row.id, tenantId },
        });
        await this.assertProposedBomAcyclic(
          tenantId,
          {
            itemId: row.itemId,
            outputQuantity: Number(row.outputQuantity),
            lines: lineRows.map((line) => ({
              componentItemId: line.componentItemId,
              quantity: Number(line.quantity),
            })),
          },
          bomId,
          manager,
        );
      }

      const saved = await boms.save(row);
      return this.toBomDto(saved, bomLines);
    });
  }

  /**
   * Active BOM graph keyed by finished-good item id (for explode / MRP / WO).
   */
  async loadActiveBomGraph(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<ActiveBomGraph> {
    const boms = manager
      ? manager.getRepository(BomEntity)
      : this.boms;
    const bomLines = manager
      ? manager.getRepository(BomLineEntity)
      : this.bomLines;
    const active = await boms.find({ where: { tenantId, isActive: true } });
    const graph: ActiveBomGraph = new Map();
    for (const bom of active) {
      const lines = await bomLines.find({
        where: { bomId: bom.id, tenantId },
        order: { createdAt: 'ASC' },
      });
      graph.set(bom.itemId, {
        itemId: bom.itemId,
        outputQuantity: Number(bom.outputQuantity),
        lines: lines.map((line) => ({
          componentItemId: line.componentItemId,
          quantity: Number(line.quantity),
        })),
      });
    }
    return graph;
  }

  async deleteBom(tenantId: string, bomId: string): Promise<void> {
    const row = await this.boms.findOne({ where: { id: bomId, tenantId } });
    if (!row) {
      throw new NotFoundException('manufacturing.bom.notFound');
    }
    await this.dataSource.transaction(async (manager) => {
      const boms = manager.getRepository(BomEntity);
      const bomLines = manager.getRepository(BomLineEntity);
      await bomLines.delete({ bomId, tenantId });
      await boms.remove(row);
    });
  }

  private async assertProposedBomAcyclic(
    tenantId: string,
    proposed: BomGraphNode,
    excludeBomId: string | undefined,
    manager: EntityManager,
  ): Promise<void> {
    const graph = await this.loadActiveBomGraph(tenantId, manager);
    if (excludeBomId) {
      const excluded = await manager.getRepository(BomEntity).findOne({
        where: { id: excludeBomId, tenantId },
      });
      // Drop this BOM's prior FG key so assertBomSaveAcyclic can apply `proposed`.
      if (excluded) {
        graph.delete(excluded.itemId);
      }
    }
    try {
      assertBomSaveAcyclic(graph, proposed);
    } catch (error) {
      rethrowBomExplode(error);
    }
  }

  private normalizeLines(
    lines: BomLineInput[] | undefined,
    finishedItemId: string,
  ): Array<{ componentItemId: string; quantity: number }> {
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new BadRequestException('manufacturing.bom.minOneLine');
    }
    const seen = new Set<string>();
    const normalized: Array<{ componentItemId: string; quantity: number }> = [];
    for (const [index, line] of lines.entries()) {
      const label = `lines[${index}]`;
      const componentItemId = requireTrimmed(
        line?.componentItemId,
        `${label}.componentItemId`,
      );
      if (componentItemId === finishedItemId) {
        throw new BadRequestException('manufacturing.bom.componentIsFinished');
      }
      if (seen.has(componentItemId)) {
        throw new BadRequestException({
          message: 'manufacturing.bom.duplicateComponent',
          args: { componentItemId },
        });
      }
      seen.add(componentItemId);
      normalized.push({
        componentItemId,
        quantity: requirePositiveQty(line.quantity, `${label}.quantity`),
      });
    }
    return normalized;
  }

  private async assertUniqueCode(
    tenantId: string,
    code: string,
    excludeId: string | undefined,
    manager: EntityManager,
  ): Promise<void> {
    const boms = manager.getRepository(BomEntity);
    const existing = await boms.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
    });
    if (existing) {
      throw new BadRequestException({
        message: 'manufacturing.bom.codeExists',
        args: { code },
      });
    }
  }

  private async lockItemAndClearActiveBoms(
    tenantId: string,
    itemId: string,
    exceptId: string | undefined,
    manager: EntityManager,
  ): Promise<void> {
    const items = manager.getRepository(ItemEntity);
    const item = await findOneForUpdate(manager, items, { id: itemId, tenantId });
    if (!item) {
      throw new NotFoundException('manufacturing.bom.itemNotFound');
    }
    const boms = manager.getRepository(BomEntity);
    const actives = await boms.find({
      where: { tenantId, itemId, isActive: true },
    });
    for (const row of actives) {
      if (exceptId && row.id === exceptId) continue;
      const locked = await findOneForUpdate(manager, boms, {
        id: row.id,
        tenantId,
      });
      if (!locked || (exceptId && locked.id === exceptId)) continue;
      locked.isActive = false;
      await boms.save(locked);
    }
  }

  private async toBomDto(
    row: BomEntity,
    linesRepo?: Repository<BomLineEntity>,
    lines?: BomLineEntity[],
  ): Promise<BomDto> {
    const resolved =
      lines ??
      (await (linesRepo ?? this.bomLines).find({
        where: { bomId: row.id, tenantId: row.tenantId },
        order: { createdAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      itemId: row.itemId,
      outputQuantity: Number(row.outputQuantity),
      isActive: row.isActive,
      explosionMode: row.explosionMode ?? BomExplosionMode.LEAF,
      lines: resolved.map((line) => this.toBomLineDto(line)),
    };
  }

  private toBomLineDto(line: BomLineEntity): BomLineDto {
    return {
      id: line.id,
      componentItemId: line.componentItemId,
      quantity: Number(line.quantity),
    };
  }
}
