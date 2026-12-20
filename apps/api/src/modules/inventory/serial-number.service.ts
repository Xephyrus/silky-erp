import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SerialNumberSourceType,
  SerialNumberStatus,
} from '@silky/common';
import type {
  ListSerialNumbersQuery,
  PageMeta,
  SerialNumberDto,
} from '@silky/contracts';
import { ItemEntity, SerialNumberEntity } from '@silky/database';

export type SerialInboundInput = {
  itemId: string;
  warehouseId: string;
  binId: string;
  lotCode: string;
  quantity: number;
  serialNumbers?: string[];
  sourceType: SerialNumberSourceType;
  sourceId: string;
  sourceLineId?: string | null;
  manager: EntityManager;
};

export type SerialOutboundInput = {
  itemId: string;
  warehouseId: string;
  quantity: number;
  serialNumbers?: string[];
  /** Optional expected pick slice for consumeOutbound; mismatch rejects. */
  binId?: string;
  lotCode?: string;
  /** Required for consume/restoreOutbound; optional for voidInbound (inbound match). */
  sourceType?: SerialNumberSourceType;
  sourceId?: string;
  sourceLineId?: string | null;
  manager: EntityManager;
};

export type SerialOutboundAllocation = {
  binId: string;
  lotCode: string;
  quantity: number;
};

/** Sales-return restore with optional outbound-source binding. */
export type SerialRestoreConsumedInput = {
  itemId: string;
  warehouseId: string;
  binId: string;
  lotCode?: string;
  quantity: number;
  serialNumbers?: string[];
  outboundSourceType?: SerialNumberSourceType;
  outboundSourceId?: string;
  manager: EntityManager;
};

export type SerialRelocateInput = {
  itemId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  toBinId: string;
  quantity: number;
  serialNumbers?: string[];
  /** When set, overwrite lotCode on each row; otherwise keep existing. */
  toLotCode?: string;
  manager: EntityManager;
};

@Injectable()
export class SerialNumberService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(SerialNumberEntity)
    private readonly serials: Repository<SerialNumberEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListSerialNumbersQuery = {},
  ): Promise<{ items: SerialNumberDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.serials
      .createQueryBuilder('sn')
      .where('sn.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SerialNumberStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'inventory.serial.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('sn.status = :status', { status: query.status });
    }
    if (query.itemId?.trim()) {
      qb.andWhere('sn.itemId = :itemId', { itemId: query.itemId.trim() });
    }
    if (query.warehouseId?.trim()) {
      qb.andWhere('sn.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId.trim(),
      });
    }
    if (query.code?.trim()) {
      qb.andWhere('LOWER(sn.code) LIKE :code', {
        code: `%${query.code.trim().toLowerCase()}%`,
      });
    }

    qb.orderBy('sn.createdAt', 'DESC');
    const total = await qb.getCount();
    const rows = await qb
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();

    return {
      items: rows.map((row) => this.toDto(row)),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async get(tenantId: string, id: string): Promise<SerialNumberDto> {
    const row = await this.serials.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.serial.notFound');
    }
    return this.toDto(row);
  }

  /**
   * When item is serial-tracked, require integer qty + unique codes and
   * register AVAILABLE rows. Non-tracked items reject stray serialNumbers.
   */
  async registerInbound(
    tenantId: string,
    input: SerialInboundInput,
  ): Promise<void> {
    const item = await this.loadItem(tenantId, input.itemId, input.manager);
    const codes = this.normalizeCodes(input.serialNumbers);
    if (!item.serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return;
    }

    const qty = this.requireIntegerQty(
      input.quantity,
      'inventory.serial.qtyMustBeInteger',
    );
    this.requireCodeCount(codes, qty);

    const repo = input.manager.getRepository(SerialNumberEntity);
    await this.assertCodesUnused(tenantId, codes, repo);

    const entities = codes.map((code) =>
      repo.create({
        tenantId,
        code,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        binId: input.binId,
        lotCode: input.lotCode || '',
        status: SerialNumberStatus.AVAILABLE,
        inboundSourceType: input.sourceType,
        inboundSourceId: input.sourceId,
        inboundSourceLineId: input.sourceLineId ?? null,
        outboundSourceType: null,
        outboundSourceId: null,
        outboundSourceLineId: null,
      }),
    );
    await repo.save(entities);
  }

  /**
   * Reverse inbound: soft-remove AVAILABLE serials matching codes for the item.
   */
  async voidInbound(
    tenantId: string,
    input: SerialOutboundInput,
  ): Promise<void> {
    const item = await this.loadItem(tenantId, input.itemId, input.manager);
    const codes = this.normalizeCodes(input.serialNumbers);
    if (!item.serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return;
    }

    const qty = this.requireIntegerQty(
      input.quantity,
      'inventory.serial.qtyMustBeInteger',
    );
    this.requireCodeCount(codes, qty);

    const repo = input.manager.getRepository(SerialNumberEntity);
    const where: {
      tenantId: string;
      itemId: string;
      warehouseId: string;
      code: ReturnType<typeof In>;
      status: SerialNumberStatus;
      inboundSourceType?: SerialNumberSourceType;
      inboundSourceId?: string;
      inboundSourceLineId?: string;
    } = {
      tenantId,
      itemId: input.itemId,
      warehouseId: input.warehouseId,
      code: In(codes),
      status: SerialNumberStatus.AVAILABLE,
    };
    if (input.sourceType) {
      where.inboundSourceType = input.sourceType;
    }
    if (input.sourceId) {
      where.inboundSourceId = input.sourceId;
    }
    if (input.sourceLineId) {
      where.inboundSourceLineId = input.sourceLineId;
    }
    const rows = await repo.find({ where });
    if (rows.length !== codes.length) {
      const found = new Set(rows.map((r) => r.code));
      const missing = codes.filter((c) => !found.has(c));
      throw new BadRequestException({
        message: 'inventory.serial.notAvailable',
        args: { codes: missing.join(', ') },
      });
    }
    await repo.remove(rows);
  }

  /** Consume AVAILABLE → CONSUMED for ship / negative adjust. */
  async consumeOutbound(
    tenantId: string,
    input: SerialOutboundInput,
  ): Promise<SerialOutboundAllocation[]> {
    const item = await this.loadItem(tenantId, input.itemId, input.manager);
    const codes = this.normalizeCodes(input.serialNumbers);
    if (!item.serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return [];
    }

    const qty = this.requireIntegerQty(
      input.quantity,
      'inventory.serial.qtyMustBeInteger',
    );
    this.requireCodeCount(codes, qty);
    if (!input.sourceType || !input.sourceId) {
      throw new BadRequestException('inventory.serial.codesRequired');
    }

    const repo = input.manager.getRepository(SerialNumberEntity);
    const expectedBinId = input.binId?.trim();
    const expectedLotCode =
      input.lotCode !== undefined ? input.lotCode.trim() : undefined;
    const rows = await repo.find({
      where: {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.warehouseId,
        code: In(codes),
        status: SerialNumberStatus.AVAILABLE,
        ...(expectedBinId ? { binId: expectedBinId } : {}),
        ...(expectedLotCode !== undefined ? { lotCode: expectedLotCode } : {}),
      },
    });
    if (rows.length !== codes.length) {
      const found = new Set(rows.map((r) => r.code));
      const missing = codes.filter((c) => !found.has(c));
      throw new BadRequestException({
        message: 'inventory.serial.notAvailable',
        args: { codes: missing.join(', ') },
      });
    }

    for (const row of rows) {
      row.status = SerialNumberStatus.CONSUMED;
      row.outboundSourceType = input.sourceType;
      row.outboundSourceId = input.sourceId;
      row.outboundSourceLineId = input.sourceLineId ?? null;
    }
    await repo.save(rows);
    return this.groupOutboundAllocations(rows);
  }

  /**
   * Restore CONSUMED → AVAILABLE for unship/unissue.
   * Returns bin/lot allocations so stock can be reversed on the same slices
   * (not an unrelated LIFO slice).
   */
  async restoreOutbound(
    tenantId: string,
    input: SerialOutboundInput,
  ): Promise<SerialOutboundAllocation[]> {
    const item = await this.loadItem(tenantId, input.itemId, input.manager);
    const codes = this.normalizeCodes(input.serialNumbers);
    if (!item.serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return [];
    }

    const qty = this.requireIntegerQty(
      input.quantity,
      'inventory.serial.qtyMustBeInteger',
    );
    this.requireCodeCount(codes, qty);
    if (!input.sourceType || !input.sourceId) {
      throw new BadRequestException('inventory.serial.codesRequired');
    }

    const repo = input.manager.getRepository(SerialNumberEntity);
    const sourceLineId =
      input.sourceLineId != null && String(input.sourceLineId).trim()
        ? String(input.sourceLineId).trim()
        : undefined;
    const rows = await repo.find({
      where: {
        tenantId,
        itemId: input.itemId,
        code: In(codes),
        status: SerialNumberStatus.CONSUMED,
        outboundSourceType: input.sourceType,
        outboundSourceId: input.sourceId,
        ...(sourceLineId ? { outboundSourceLineId: sourceLineId } : {}),
      },
    });
    if (rows.length !== codes.length) {
      const found = new Set(rows.map((r) => r.code));
      const missing = codes.filter((c) => !found.has(c));
      throw new BadRequestException({
        message: 'inventory.serial.notConsumable',
        args: { codes: missing.join(', ') },
      });
    }

    const allocations = this.groupOutboundAllocations(rows);

    for (const row of rows) {
      row.status = SerialNumberStatus.AVAILABLE;
      row.warehouseId = input.warehouseId;
      row.outboundSourceType = null;
      row.outboundSourceId = null;
      row.outboundSourceLineId = null;
    }
    await repo.save(rows);
    return allocations;
  }

  /**
   * Restore every CONSUMED serial for an outbound source (e.g. WO cancel).
   * Optional itemId narrows to one component line.
   */
  async restoreAllForOutboundSource(
    tenantId: string,
    input: {
      warehouseId: string;
      sourceType: SerialNumberSourceType;
      sourceId: string;
      itemId?: string;
      manager: EntityManager;
    },
  ): Promise<number> {
    const repo = input.manager.getRepository(SerialNumberEntity);
    const where: {
      tenantId: string;
      status: SerialNumberStatus;
      outboundSourceType: SerialNumberSourceType;
      outboundSourceId: string;
      itemId?: string;
    } = {
      tenantId,
      status: SerialNumberStatus.CONSUMED,
      outboundSourceType: input.sourceType,
      outboundSourceId: input.sourceId,
    };
    if (input.itemId) {
      where.itemId = input.itemId;
    }
    const rows = await repo.find({ where });
    if (rows.length === 0) {
      return 0;
    }
    for (const row of rows) {
      row.status = SerialNumberStatus.AVAILABLE;
      row.warehouseId = input.warehouseId;
      row.outboundSourceType = null;
      row.outboundSourceId = null;
      row.outboundSourceLineId = null;
    }
    await repo.save(rows);
    return rows.length;
  }

  /**
   * Restore CONSUMED → AVAILABLE for sales return.
   * When outboundSourceType/Id set, only those outbound rows match (linked SO).
   * Relocates to the receive warehouse/bin.
   */
  async restoreConsumed(
    tenantId: string,
    input: SerialRestoreConsumedInput,
  ): Promise<void> {
    const item = await this.loadItem(tenantId, input.itemId, input.manager);
    const codes = this.normalizeCodes(input.serialNumbers);
    if (!item.serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return;
    }

    const qty = this.requireIntegerQty(
      input.quantity,
      'inventory.serial.qtyMustBeInteger',
    );
    this.requireCodeCount(codes, qty);

    const repo = input.manager.getRepository(SerialNumberEntity);
    const where: {
      tenantId: string;
      itemId: string;
      code: ReturnType<typeof In>;
      status: SerialNumberStatus;
      outboundSourceType?: SerialNumberSourceType;
      outboundSourceId?: string;
    } = {
      tenantId,
      itemId: input.itemId,
      code: In(codes),
      status: SerialNumberStatus.CONSUMED,
    };
    if (input.outboundSourceType) {
      where.outboundSourceType = input.outboundSourceType;
    }
    if (input.outboundSourceId) {
      where.outboundSourceId = input.outboundSourceId;
    }
    const rows = await repo.find({ where });
    if (rows.length !== codes.length) {
      const found = new Set(rows.map((r) => r.code));
      const missing = codes.filter((c) => !found.has(c));
      throw new BadRequestException({
        message: 'inventory.serial.notConsumable',
        args: { codes: missing.join(', ') },
      });
    }

    for (const row of rows) {
      row.status = SerialNumberStatus.AVAILABLE;
      row.warehouseId = input.warehouseId;
      row.binId = input.binId;
      if (input.lotCode !== undefined) {
        row.lotCode = input.lotCode;
      }
      row.outboundSourceType = null;
      row.outboundSourceId = null;
      row.outboundSourceLineId = null;
    }
    await repo.save(rows);
  }

  /**
   * Move AVAILABLE serials between warehouses (transfer issue/receive).
   * Keeps status and inbound_source; updates location only.
   */
  async relocateTransfer(
    tenantId: string,
    input: SerialRelocateInput,
  ): Promise<void> {
    const item = await this.loadItem(tenantId, input.itemId, input.manager);
    const codes = this.normalizeCodes(input.serialNumbers);
    if (!item.serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return;
    }

    const qty = this.requireIntegerQty(
      input.quantity,
      'inventory.serial.qtyMustBeInteger',
    );
    this.requireCodeCount(codes, qty);

    const repo = input.manager.getRepository(SerialNumberEntity);
    const rows = await repo.find({
      where: {
        tenantId,
        itemId: input.itemId,
        warehouseId: input.fromWarehouseId,
        code: In(codes),
        status: SerialNumberStatus.AVAILABLE,
      },
    });
    if (rows.length !== codes.length) {
      const found = new Set(rows.map((r) => r.code));
      const missing = codes.filter((c) => !found.has(c));
      throw new BadRequestException({
        message: 'inventory.serial.notAvailable',
        args: { codes: missing.join(', ') },
      });
    }

    for (const row of rows) {
      row.warehouseId = input.toWarehouseId;
      row.binId = input.toBinId;
      if (input.toLotCode !== undefined) {
        row.lotCode = input.toLotCode;
      }
    }
    await repo.save(rows);
  }

  private async loadItem(
    tenantId: string,
    itemId: string,
    manager?: EntityManager,
  ): Promise<ItemEntity> {
    const repo = manager
      ? manager.getRepository(ItemEntity)
      : this.dataSource.getRepository(ItemEntity);
    const item = await repo.findOne({ where: { id: itemId, tenantId } });
    if (!item) {
      throw new NotFoundException('inventory.item.notFound');
    }
    return item;
  }

  private groupOutboundAllocations(
    rows: Array<{ binId: string; lotCode: string | null }>,
  ): SerialOutboundAllocation[] {
    const allocations = new Map<string, SerialOutboundAllocation>();
    for (const row of rows) {
      const lotCode = row.lotCode ?? '';
      const key = `${row.binId}\u0000${lotCode}`;
      const existing = allocations.get(key);
      if (existing) {
        existing.quantity += 1;
      } else {
        allocations.set(key, { binId: row.binId, lotCode, quantity: 1 });
      }
    }
    return [...allocations.values()].sort(
      (left, right) =>
        left.binId.localeCompare(right.binId) ||
        left.lotCode.localeCompare(right.lotCode),
    );
  }

  private normalizeCodes(raw?: string[]): string[] {
    if (!raw?.length) return [];
    const codes = raw.map((c) => String(c ?? '').trim()).filter(Boolean);
    if (codes.length !== raw.length) {
      throw new BadRequestException('inventory.serial.codeRequired');
    }
    const seen = new Set<string>();
    for (const code of codes) {
      if (code.length > 128) {
        throw new BadRequestException('inventory.serial.codeTooLong');
      }
      if (seen.has(code)) {
        throw new BadRequestException({
          message: 'inventory.serial.duplicateInRequest',
          args: { code },
        });
      }
      seen.add(code);
    }
    return codes;
  }

  private requireIntegerQty(quantity: number, message: string): number {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new BadRequestException(message);
    }
    if (Math.abs(quantity - Math.round(quantity)) > 1e-9) {
      throw new BadRequestException('inventory.serial.qtyMustBeInteger');
    }
    return Math.round(quantity);
  }

  private requireCodeCount(codes: string[], qty: number): void {
    if (codes.length !== qty) {
      throw new BadRequestException({
        message: 'inventory.serial.countMismatch',
        args: { expected: qty, actual: codes.length },
      });
    }
  }

  private async assertCodesUnused(
    tenantId: string,
    codes: string[],
    repo: Repository<SerialNumberEntity>,
  ): Promise<void> {
    const existing = await repo.find({
      where: { tenantId, code: In(codes) },
      select: ['code'],
    });
    if (existing.length > 0) {
      throw new BadRequestException({
        message: 'inventory.serial.codeExists',
        args: { codes: existing.map((r) => r.code).join(', ') },
      });
    }
  }

  private toDto(row: SerialNumberEntity): SerialNumberDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      itemId: row.itemId,
      warehouseId: row.warehouseId,
      binId: row.binId,
      lotCode: row.lotCode,
      status: row.status,
      inboundSourceType: row.inboundSourceType,
      inboundSourceId: row.inboundSourceId,
      inboundSourceLineId: row.inboundSourceLineId,
      outboundSourceType: row.outboundSourceType,
      outboundSourceId: row.outboundSourceId,
      outboundSourceLineId: row.outboundSourceLineId,
    };
  }
}
