import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  LotStatus,
  MAX_PAGE_SIZE,
} from '@silky/common';
import type {
  CreateLotRequest,
  ListLotsQuery,
  LotDto,
  Paginated,
  UpdateLotRequest,
} from '@silky/contracts';
import {
  LotEntity,
  StockLevelEntity,
} from '@silky/database';
import { InventoryItemService } from './inventory-item.service.js';

@Injectable()
export class InventoryLotService {
  constructor(
    private readonly items: InventoryItemService,
    @InjectRepository(LotEntity)
    private readonly lots: Repository<LotEntity>,
    @InjectRepository(StockLevelEntity)
    private readonly stockLevels: Repository<StockLevelEntity>,
  ) {}

  async listLots(
    tenantId: string,
    query: ListLotsQuery = {},
  ): Promise<Paginated<LotDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const where: Record<string, unknown> = { tenantId };
    if (query.itemId) where.itemId = query.itemId;
    if (query.status) where.status = query.status;
    if (query.code !== undefined) {
      where.code = this.normalizeLotCode(query.code);
    }
    if (query.deletedOnly) {
      where.deletedAt = Not(IsNull());
    }
    const [rows, total] = await this.lots.findAndCount({
      where,
      withDeleted: Boolean(query.deletedOnly),
      order: { itemId: 'ASC', code: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return {
      items: rows.map((row) => this.toLotDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getLot(tenantId: string, lotId: string): Promise<LotDto> {
    const row = await this.lots.findOne({ where: { id: lotId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    return this.toLotDto(row);
  }

  async createLot(tenantId: string, input: CreateLotRequest): Promise<LotDto> {
    await this.items.assertItem(tenantId, input.itemId);
    const code = this.normalizeLotCode(input.code);
    if (!code) {
      throw new BadRequestException('inventory.lot.codeRequired');
    }
    await this.assertUniqueLotCode(tenantId, input.itemId, code);
    const entity = this.lots.create({
      tenantId,
      itemId: input.itemId,
      code,
      expiryDate: this.normalizeExpiryDate(input.expiryDate),
      status: this.normalizeLotStatus(input.status),
      notes: this.normalizeOptionalText(input.notes, 500),
    });
    return this.toLotDto(await this.lots.save(entity));
  }

  async updateLot(
    tenantId: string,
    lotId: string,
    input: UpdateLotRequest,
  ): Promise<LotDto> {
    const row = await this.lots.findOne({ where: { id: lotId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    if (
      input.code === undefined &&
      input.expiryDate === undefined &&
      input.status === undefined &&
      input.notes === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) {
      const code = this.normalizeLotCode(input.code);
      if (!code) {
        throw new BadRequestException('inventory.lot.codeRequired');
      }
      await this.assertUniqueLotCode(tenantId, row.itemId, code, lotId);
      row.code = code;
    }
    if (input.expiryDate !== undefined) {
      row.expiryDate = this.normalizeExpiryDate(input.expiryDate);
    }
    if (input.status !== undefined) {
      row.status = this.normalizeLotStatus(input.status);
    }
    if (input.notes !== undefined) {
      row.notes = this.normalizeOptionalText(input.notes, 500);
    }
    return this.toLotDto(await this.lots.save(row));
  }

  async deleteLot(tenantId: string, lotId: string): Promise<void> {
    const row = await this.lots.findOne({ where: { id: lotId, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    const levels = await this.stockLevels.find({
      where: { tenantId, itemId: row.itemId, lotCode: row.code },
    });
    if (
      levels.some(
        (level) => Number(level.quantity) > 0 || Number(level.reservedQuantity) > 0,
      )
    ) {
      throw new BadRequestException('inventory.lot.cannotDeleteWithStock');
    }
    await this.lots.softRemove(row);
  }

  async restoreLot(tenantId: string, lotId: string): Promise<LotDto> {
    const row = await this.lots.findOne({
      where: { id: lotId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('inventory.lot.notFound');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('inventory.lot.notDeleted');
    }
    await this.assertUniqueLotCode(tenantId, row.itemId, row.code, lotId);
    await this.lots.recover(row);
    return this.toLotDto(row);
  }

  async ensureLot(
    tenantId: string,
    itemId: string,
    code: string | null | undefined,
    extras?: {
      expiryDate?: string | null;
      status?: LotStatus;
      notes?: string | null;
    },
    manager?: EntityManager,
  ): Promise<LotEntity | null> {
    const lotCode = this.normalizeLotCode(code);
    if (!lotCode) {
      return null;
    }
    await this.items.assertItem(tenantId, itemId);
    const lots = manager ? manager.getRepository(LotEntity) : this.lots;
    let row = await lots.findOne({
      where: { tenantId, itemId, code: lotCode },
    });
    if (!row) {
      const deleted = await lots.findOne({
        where: {
          tenantId,
          itemId,
          code: lotCode,
          deletedAt: Not(IsNull()),
        },
        withDeleted: true,
      });
      if (deleted) {
        await lots.recover(deleted);
        row = await lots.findOneOrFail({
          where: { id: deleted.id, tenantId },
        });
      }
    }
    if (!row) {
      row = lots.create({
        tenantId,
        itemId,
        code: lotCode,
        expiryDate:
          extras?.expiryDate !== undefined
            ? this.normalizeExpiryDate(extras.expiryDate)
            : null,
        status:
          extras?.status !== undefined
            ? this.normalizeLotStatus(extras.status)
            : LotStatus.ACTIVE,
        notes:
          extras?.notes !== undefined
            ? this.normalizeOptionalText(extras.notes, 500)
            : null,
      });
    } else {
      if (extras?.expiryDate !== undefined) {
        row.expiryDate = this.normalizeExpiryDate(extras.expiryDate);
      }
      if (extras?.status !== undefined) {
        row.status = this.normalizeLotStatus(extras.status);
      }
      if (extras?.notes !== undefined) {
        row.notes = this.normalizeOptionalText(extras.notes, 500);
      }
    }
    return lots.save(row);
  }

  normalizeLotCode(lotCode?: string | null): string {
    if (lotCode == null) return '';
    const trimmed = lotCode.trim();
    if (trimmed.length > 64) {
      throw new BadRequestException('inventory.lot.codeTooLong');
    }
    return trimmed;
  }

  private async assertUniqueLotCode(
    tenantId: string,
    itemId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.lots.findOne({
      where: excludeId
        ? { tenantId, itemId, code, id: Not(excludeId) }
        : { tenantId, itemId, code },
    });
    if (existing) {
      throw new BadRequestException('inventory.lot.codeExists');
    }
  }

  private normalizeLotStatus(status?: LotStatus): LotStatus {
    if (status == null) {
      return LotStatus.ACTIVE;
    }
    if (!Object.values(LotStatus).includes(status)) {
      throw new BadRequestException('inventory.lot.invalidStatus');
    }
    return status;
  }

  private normalizeExpiryDate(value?: string | null): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      throw new BadRequestException('inventory.lot.expiryDateFormat');
    }
    const parsed = new Date(`${trimmed}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('inventory.lot.expiryDateInvalid');
    }
    return trimmed;
  }

  private normalizeOptionalText(
    value: string | null | undefined,
    maxLen: number,
  ): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > maxLen) {
      throw new BadRequestException({ message: 'inventory.validation.textTooLong', args: { maxLen } });
    }
    return trimmed;
  }

  private toLotDto(row: LotEntity): LotDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      itemId: row.itemId,
      code: row.code,
      expiryDate: row.expiryDate,
      status: row.status,
      notes: row.notes,
    };
  }
}
