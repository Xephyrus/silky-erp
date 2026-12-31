import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  QualityInspectionSourceType,
  QualityInspectionStatus,
  SerialNumberSourceType,
  SerialNumberStatus,
  StockMovementType,
} from '@silky/common';
import type {
  DecideQualityInspectionRequest,
  ListQualityInspectionsQuery,
  PageMeta,
  QualityInspectionDto,
  UndoQualityInspectionRequest,
} from '@silky/contracts';
import { ItemEntity, QualityInspectionEntity, SerialNumberEntity } from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';
import { round4 } from '../finance/gl/gl-math.util.js';
import { InventoryItemService } from './inventory-item.service.js';
import { InventoryLocationService } from './inventory-location.service.js';
import { InventoryLotService } from './inventory-lot.service.js';
import {
  appendQiDecisionLayer,
  normalizeQiDecisionLayers,
  planQiDecisionReversal,
  sumQiDecisionLayerQuantities,
  type QiDecisionAction,
} from './qi-decision-layers.util.js';
import { SerialNumberService } from './serial-number.service.js';
import { StockEngineService } from './stock-engine.service.js';

export type QualityHoldInboundInput = {
  warehouseId: string;
  itemId: string;
  quantity: number;
  sourceType: QualityInspectionSourceType;
  sourceId: string;
  sourceLineId?: string | null;
  binId?: string;
  lotCode?: string | null;
  /** Required equal-length codes when item is serialTracked. */
  serialNumbers?: string[];
  manager: EntityManager;
};

@Injectable()
export class QualityInspectionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly items: InventoryItemService,
    private readonly locations: InventoryLocationService,
    private readonly lots: InventoryLotService,
    private readonly engine: StockEngineService,
    private readonly serials: SerialNumberService,
    @InjectRepository(QualityInspectionEntity)
    private readonly inspections: Repository<QualityInspectionEntity>,
  ) {}

  async list(
    tenantId: string,
    query: ListQualityInspectionsQuery = {},
  ): Promise<{ items: QualityInspectionDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.inspections
      .createQueryBuilder('qi')
      .where('qi.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(QualityInspectionStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'inventory.quality.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('qi.status = :status', { status: query.status });
    }
    if (query.sourceType) {
      if (!Object.values(QualityInspectionSourceType).includes(query.sourceType)) {
        throw new BadRequestException({
          message: 'inventory.quality.invalidSourceType',
          args: { sourceType: query.sourceType },
        });
      }
      qb.andWhere('qi.sourceType = :sourceType', {
        sourceType: query.sourceType,
      });
    }
    if (query.sourceId?.trim()) {
      qb.andWhere('qi.sourceId = :sourceId', {
        sourceId: query.sourceId.trim(),
      });
    }
    if (query.itemId?.trim()) {
      qb.andWhere('qi.itemId = :itemId', { itemId: query.itemId.trim() });
    }
    if (query.warehouseId?.trim()) {
      qb.andWhere('qi.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId.trim(),
      });
    }

    qb.orderBy('qi.createdAt', 'DESC');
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

  async get(tenantId: string, id: string): Promise<QualityInspectionDto> {
    const row = await this.inspections.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('inventory.quality.notFound');
    }
    return this.toDto(row);
  }

  /**
   * After inbound: if item.inspectionRequired, reserve ATP and create PENDING QI.
   * No-op when inspection is not required.
   */
  async holdAfterInbound(
    tenantId: string,
    input: QualityHoldInboundInput,
  ): Promise<QualityInspectionDto | null> {
    const qty = round4(Number(input.quantity));
    if (!(qty > 0)) return null;

    const items = input.manager.getRepository(ItemEntity);
    const item = await items.findOne({
      where: { id: input.itemId, tenantId },
    });
    if (!item) {
      throw new NotFoundException('inventory.item.notFound');
    }
    if (!item.inspectionRequired) {
      return null;
    }

    const binId =
      input.binId?.trim() ||
      (await this.locations.getDefaultBin(tenantId, input.warehouseId, input.manager)).id;
    const lotCode = this.lots.normalizeLotCode(input.lotCode);

    await this.engine.reserveStock({
      tenantId,
      itemId: input.itemId,
      warehouseId: input.warehouseId,
      quantity: qty,
      binId,
      lotCode,
      manager: input.manager,
    });

    const serialNumbersJson = this.encodeHoldSerialNumbers(
      item.serialTracked,
      qty,
      input.serialNumbers,
    );

    const inspections = input.manager.getRepository(QualityInspectionEntity);
    const row = inspections.create({
      tenantId,
      number: nextDocumentNumber('QI'),
      warehouseId: input.warehouseId,
      itemId: input.itemId,
      quantity: String(qty),
      binId,
      lotCode,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceLineId: input.sourceLineId?.trim() || null,
      status: QualityInspectionStatus.PENDING,
      notes: null,
      serialNumbersJson,
    });
    const saved = await inspections.save(row);
    return this.toDto(saved);
  }

  async assertNoPendingForSource(
    tenantId: string,
    sourceType: QualityInspectionSourceType,
    sourceId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager ? manager.getRepository(QualityInspectionEntity) : this.inspections;
    const pending = await repo.findOne({
      where: {
        tenantId,
        sourceType,
        sourceId,
        status: QualityInspectionStatus.PENDING,
      },
    });
    if (pending) {
      throw new BadRequestException({
        message: 'inventory.quality.pendingBlocksAction',
        args: { number: pending.number },
      });
    }
  }

  async pass(
    tenantId: string,
    id: string,
    input: DecideQualityInspectionRequest = {},
  ): Promise<QualityInspectionDto> {
    return this.decide(tenantId, id, input, 'pass');
  }

  async fail(
    tenantId: string,
    id: string,
    input: DecideQualityInspectionRequest = {},
  ): Promise<QualityInspectionDto> {
    return this.decide(tenantId, id, input, 'fail');
  }

  async undoPass(
    tenantId: string,
    id: string,
    input: UndoQualityInspectionRequest = {},
  ): Promise<QualityInspectionDto> {
    return this.undoDecision(tenantId, id, input, 'pass');
  }

  async undoFail(
    tenantId: string,
    id: string,
    input: UndoQualityInspectionRequest = {},
  ): Promise<QualityInspectionDto> {
    return this.undoDecision(tenantId, id, input, 'fail');
  }

  private async decide(
    tenantId: string,
    id: string,
    input: DecideQualityInspectionRequest,
    action: 'pass' | 'fail',
  ): Promise<QualityInspectionDto> {
    if (action === 'fail' && input.concession === true) {
      throw new BadRequestException('inventory.quality.concessionOnlyOnPass');
    }
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(QualityInspectionEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) {
        throw new NotFoundException('inventory.quality.notFound');
      }
      if (row.status !== QualityInspectionStatus.PENDING) {
        throw new BadRequestException({
          message: 'inventory.quality.cannotDecideStatus',
          args: { status: row.status },
        });
      }
      const item = await this.items.getItem(tenantId, row.itemId);
      const quantities = this.inspectionQuantities(row);
      if (!(quantities.pending > 1e-9)) {
        throw new BadRequestException('inventory.quality.noPendingQuantity');
      }
      const pendingQty = quantities.pending;
      let qty = pendingQty;
      if (input.quantity !== undefined) {
        const raw = Number(input.quantity);
        if (!Number.isFinite(raw) || raw <= 0) {
          throw new BadRequestException('inventory.quality.quantityMustBePositive');
        }
        qty = round4(raw);
        if (qty > pendingQty + 1e-9) {
          throw new BadRequestException({
            message: 'inventory.quality.quantityExceedsPending',
            args: { quantity: qty, pending: pendingQty },
          });
        }
      }

      const originalCodes = this.parseSerialNumbersJson(row.serialNumbersJson);
      const decisions = this.parseSerialDecisionsJson(row.serialDecisionsJson);
      const pendingCodes = originalCodes.filter((code) => !decisions[code]);
      let chosenCodes: string[] = [];
      if (item.serialTracked) {
        const qtyInt = Math.round(qty);
        if (Math.abs(qty - qtyInt) > 1e-9) {
          throw new BadRequestException('inventory.serial.qtyMustBeInteger');
        }
        const provided = this.normalizeDecisionSerialNumbers(input.serialNumbers);
        if (provided) {
          if (provided.length !== qtyInt) {
            throw new BadRequestException({
              message: 'inventory.serial.countMismatch',
              args: { expected: qtyInt, actual: provided.length },
            });
          }
          const pendingSet = new Set(pendingCodes);
          for (const code of provided) {
            if (!pendingSet.has(code)) {
              throw new BadRequestException({
                message: 'inventory.quality.serialNotPending',
                args: { code },
              });
            }
          }
          chosenCodes = provided;
        } else {
          if (Math.abs(qty - pendingQty) > 1e-9) {
            throw new BadRequestException('inventory.serial.codesRequired');
          }
          if (pendingCodes.length !== qtyInt) {
            throw new BadRequestException({
              message: 'inventory.serial.countMismatch',
              args: { expected: qtyInt, actual: pendingCodes.length },
            });
          }
          chosenCodes = pendingCodes;
        }
      } else if ((input.serialNumbers ?? []).length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }

      await this.engine.releaseReservation({
        tenantId,
        itemId: row.itemId,
        warehouseId: row.warehouseId,
        quantity: qty,
        binId: row.binId,
        lotCode: row.lotCode,
        manager,
      });

      if (action === 'pass') {
        row.acceptedQuantity = String(round4(quantities.accepted + qty));
        if (input.concession === true) {
          row.concessionQuantity = String(round4(Number(row.concessionQuantity ?? 0) + qty));
        }
        if (item.serialTracked) {
          for (const code of chosenCodes) {
            decisions[code] = 'ACCEPTED';
          }
        }
      } else {
        if (item.serialTracked) {
          await this.serials.consumeOutbound(tenantId, {
            itemId: row.itemId,
            warehouseId: row.warehouseId,
            binId: row.binId,
            lotCode: row.lotCode ?? '',
            quantity: qty,
            serialNumbers: chosenCodes,
            sourceType: SerialNumberSourceType.QUALITY_INSPECTION,
            sourceId: row.id,
            manager,
          });
        }
        await this.engine.adjustStock({
          tenantId,
          itemId: row.itemId,
          warehouseId: row.warehouseId,
          binId: row.binId,
          lotCode: row.lotCode,
          quantity: qty,
          type: StockMovementType.OUTBOUND,
          referenceType: 'quality_inspection',
          referenceId: row.id,
          reason: `QI fail ${row.number}`,
          manager,
        });
        row.rejectedQuantity = String(round4(quantities.rejected + qty));
        if (item.serialTracked) {
          for (const code of chosenCodes) {
            decisions[code] = 'REJECTED';
          }
        }
      }

      if (item.serialTracked) {
        row.serialDecisionsJson = JSON.stringify(decisions);
      }
      const nextLayers = appendQiDecisionLayer({
        layers: row.decisionLayersJson,
        action,
        quantity: qty,
        concession: action === 'pass' && input.concession === true,
        serialNumbers: item.serialTracked ? chosenCodes : undefined,
      });
      row.decisionLayersJson = JSON.stringify(nextLayers);
      const finalPending = round4(quantities.pending - qty);
      const finalAccepted =
        action === 'pass' ? round4(quantities.accepted + qty) : quantities.accepted;
      this.applyInspectionStatus(row);
      if (input.notes !== undefined) {
        row.notes = this.normalizeNotes(input.notes);
      } else if (action === 'fail' && !row.notes && finalPending <= 1e-9 && finalAccepted <= 1e-9) {
        row.notes = 'Failed inspection';
      }
      const saved = await repo.save(row);
      return this.toDto(saved);
    });
  }

  private async undoDecision(
    tenantId: string,
    id: string,
    input: UndoQualityInspectionRequest,
    action: QiDecisionAction,
  ): Promise<QualityInspectionDto> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(QualityInspectionEntity);
      const row = await findOneForUpdate(manager, repo, { id, tenantId });
      if (!row) {
        throw new NotFoundException('inventory.quality.notFound');
      }

      const layers = normalizeQiDecisionLayers(row.decisionLayersJson);
      if (layers.length === 0) {
        throw new BadRequestException('inventory.quality.undoRequiresDecisionLayers');
      }

      const reversible = sumQiDecisionLayerQuantities(layers, action);
      if (!(reversible > 1e-9)) {
        throw new BadRequestException({
          message:
            action === 'pass'
              ? 'inventory.quality.noAcceptedToUndo'
              : 'inventory.quality.noRejectedToUndo',
        });
      }

      let qty = reversible;
      if (input.quantity !== undefined) {
        const raw = Number(input.quantity);
        if (!Number.isFinite(raw) || raw <= 0) {
          throw new BadRequestException('inventory.quality.quantityMustBePositive');
        }
        qty = round4(raw);
        if (qty > reversible + 1e-9) {
          throw new BadRequestException({
            message: 'inventory.quality.undoQuantityExceedsReversible',
            args: { quantity: qty, reversible },
          });
        }
      }

      const plan = planQiDecisionReversal({
        layers: row.decisionLayersJson,
        action,
        quantity: qty,
      });
      if (plan.uncoveredQuantity > 1e-9) {
        throw new BadRequestException('inventory.quality.undoRequiresDecisionLayers');
      }

      const item = await this.items.getItem(tenantId, row.itemId);
      const provided = this.normalizeDecisionSerialNumbers(input.serialNumbers);
      let chosenCodes = plan.serialNumbers;
      if (item.serialTracked) {
        const qtyInt = Math.round(qty);
        if (Math.abs(qty - qtyInt) > 1e-9) {
          throw new BadRequestException('inventory.serial.qtyMustBeInteger');
        }
        if (plan.serialNumbers.length !== qtyInt) {
          throw new BadRequestException({
            message: 'inventory.serial.countMismatch',
            args: { expected: qtyInt, actual: plan.serialNumbers.length },
          });
        }
        if (provided) {
          if (provided.length !== qtyInt) {
            throw new BadRequestException({
              message: 'inventory.serial.countMismatch',
              args: { expected: qtyInt, actual: provided.length },
            });
          }
          const expected = [...plan.serialNumbers].sort();
          const actual = [...provided].sort();
          for (let i = 0; i < expected.length; i++) {
            if (expected[i] !== actual[i]) {
              throw new BadRequestException({
                message: 'inventory.quality.undoSerialMismatch',
                args: { expected: plan.serialNumbers.join(', '), actual: provided.join(', ') },
              });
            }
          }
          chosenCodes = provided;
        }
      } else if ((input.serialNumbers ?? []).length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }

      const decisions = this.parseSerialDecisionsJson(row.serialDecisionsJson);

      if (action === 'pass') {
        if (item.serialTracked) {
          await this.assertSerialsAvailableAtQiSlice(tenantId, row, chosenCodes, manager);
          for (const code of chosenCodes) {
            if (decisions[code] !== 'ACCEPTED') {
              throw new BadRequestException({
                message: 'inventory.quality.undoSerialNotAccepted',
                args: { code },
              });
            }
            delete decisions[code];
          }
          row.serialDecisionsJson = JSON.stringify(decisions);
        }
        await this.engine.reserveStock({
          tenantId,
          itemId: row.itemId,
          warehouseId: row.warehouseId,
          quantity: qty,
          binId: row.binId,
          lotCode: row.lotCode,
          manager,
        });
        const quantities = this.inspectionQuantities(row);
        row.acceptedQuantity = String(round4(Math.max(0, quantities.accepted - qty)));
        if (plan.concessionQuantity > 1e-9) {
          row.concessionQuantity = String(
            round4(Math.max(0, Number(row.concessionQuantity ?? 0) - plan.concessionQuantity)),
          );
        }
      } else {
        if (item.serialTracked) {
          await this.serials.restoreConsumed(tenantId, {
            itemId: row.itemId,
            warehouseId: row.warehouseId,
            binId: row.binId,
            lotCode: row.lotCode ?? '',
            quantity: qty,
            serialNumbers: chosenCodes,
            outboundSourceType: SerialNumberSourceType.QUALITY_INSPECTION,
            outboundSourceId: row.id,
            manager,
          });
          for (const code of chosenCodes) {
            if (decisions[code] !== 'REJECTED') {
              throw new BadRequestException({
                message: 'inventory.quality.undoSerialNotRejected',
                args: { code },
              });
            }
            delete decisions[code];
          }
          row.serialDecisionsJson = JSON.stringify(decisions);
        }
        await this.engine.adjustStock({
          tenantId,
          itemId: row.itemId,
          warehouseId: row.warehouseId,
          binId: row.binId,
          lotCode: row.lotCode,
          quantity: qty,
          type: StockMovementType.INBOUND,
          referenceType: 'quality_inspection',
          referenceId: row.id,
          reason: `QI undo fail ${row.number}`,
          manager,
        });
        await this.engine.reserveStock({
          tenantId,
          itemId: row.itemId,
          warehouseId: row.warehouseId,
          quantity: qty,
          binId: row.binId,
          lotCode: row.lotCode,
          manager,
        });
        const quantities = this.inspectionQuantities(row);
        row.rejectedQuantity = String(round4(Math.max(0, quantities.rejected - qty)));
        // Remove only the system-generated failure note; keep user-entered notes.
        if (row.notes === 'Failed inspection') {
          row.notes = null;
        }
      }

      row.decisionLayersJson =
        plan.nextLayers.length > 0 ? JSON.stringify(plan.nextLayers) : null;
      // After undoing the last decision both counters are legitimately 0.
      // Do not re-infer legacy quantities from the not-yet-updated status.
      this.applyInspectionStatus(row, { inferLegacy: false });
      const saved = await repo.save(row);
      return this.toDto(saved);
    });
  }

  private async assertSerialsAvailableAtQiSlice(
    tenantId: string,
    row: QualityInspectionEntity,
    codes: string[],
    manager: EntityManager,
  ): Promise<void> {
    if (codes.length === 0) return;
    const serialRepo = manager.getRepository(SerialNumberEntity);
    const found = await serialRepo.find({
      where: {
        tenantId,
        itemId: row.itemId,
        code: In(codes),
        status: SerialNumberStatus.AVAILABLE,
      },
    });
    if (found.length !== codes.length) {
      const ok = new Set(found.map((r) => r.code));
      const missing = codes.filter((c) => !ok.has(c));
      throw new BadRequestException({
        message: 'inventory.quality.undoSerialNotAvailable',
        args: { codes: missing.join(', ') },
      });
    }
    const lotCode = row.lotCode ?? '';
    for (const sn of found) {
      if (
        sn.warehouseId !== row.warehouseId ||
        sn.binId !== row.binId ||
        (sn.lotCode ?? '') !== lotCode
      ) {
        throw new BadRequestException({
          message: 'inventory.quality.undoSerialLocationMismatch',
          args: { code: sn.code },
        });
      }
    }
  }

  private inspectionQuantities(
    row: QualityInspectionEntity,
    options: { inferLegacy?: boolean } = {},
  ): {
    total: number;
    accepted: number;
    rejected: number;
    pending: number;
  } {
    const total = round4(Number(row.quantity));
    let accepted = round4(Number(row.acceptedQuantity ?? 0));
    let rejected = round4(Number(row.rejectedQuantity ?? 0));
    // SQLite dev databases add new columns through synchronize without data
    // migrations; infer the legacy single-decision quantities from status.
    if (options.inferLegacy !== false && accepted === 0 && rejected === 0) {
      if (row.status === QualityInspectionStatus.PASSED) {
        accepted = total;
      } else if (row.status === QualityInspectionStatus.FAILED) {
        rejected = total;
      }
    }
    return {
      total,
      accepted,
      rejected,
      pending: round4(Math.max(0, total - accepted - rejected)),
    };
  }

  private applyInspectionStatus(
    row: QualityInspectionEntity,
    options: { inferLegacy?: boolean } = {},
  ): void {
    const quantities = this.inspectionQuantities(row, options);
    if (quantities.pending > 1e-9) {
      row.status = QualityInspectionStatus.PENDING;
    } else if (quantities.rejected <= 1e-9) {
      row.status = QualityInspectionStatus.PASSED;
    } else if (quantities.accepted <= 1e-9) {
      row.status = QualityInspectionStatus.FAILED;
    } else {
      row.status = QualityInspectionStatus.PARTIALLY_PASSED;
    }
  }

  private normalizeNotes(value: string | undefined): string | null {
    if (value === undefined) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (trimmed.length > 200) {
      throw new BadRequestException('inventory.quality.notesMax');
    }
    return trimmed;
  }

  private encodeHoldSerialNumbers(
    serialTracked: boolean,
    quantity: number,
    serialNumbers?: string[],
  ): string | null {
    const codes = (serialNumbers ?? []).map((code) => String(code ?? '').trim()).filter(Boolean);
    if (!serialTracked) {
      if (codes.length > 0) {
        throw new BadRequestException('inventory.serial.notTracked');
      }
      return null;
    }
    const qty = Math.round(quantity);
    if (!Number.isFinite(quantity) || Math.abs(quantity - qty) > 1e-9 || qty <= 0) {
      throw new BadRequestException('inventory.serial.qtyMustBeInteger');
    }
    if (codes.length !== qty) {
      throw new BadRequestException({
        message: 'inventory.serial.countMismatch',
        args: { expected: qty, actual: codes.length },
      });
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
    return JSON.stringify(codes);
  }

  private parseSerialNumbersJson(raw: string | null | undefined): string[] {
    if (!raw?.trim()) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.map((code) => String(code ?? '').trim()).filter(Boolean);
    } catch {
      return [];
    }
  }

  private parseSerialDecisionsJson(
    raw: string | null | undefined,
  ): Record<string, 'ACCEPTED' | 'REJECTED'> {
    if (!raw?.trim()) return {};
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Record<string, 'ACCEPTED' | 'REJECTED'> = {};
      for (const [code, value] of Object.entries(parsed)) {
        if (value === 'ACCEPTED' || value === 'REJECTED') {
          out[code] = value;
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  private normalizeDecisionSerialNumbers(value: string[] | undefined): string[] | null {
    if (value === undefined || value === null) return null;
    if (!Array.isArray(value)) {
      throw new BadRequestException('inventory.serial.codesRequired');
    }
    const codes = value.map((code) => String(code ?? '').trim()).filter(Boolean);
    if (codes.length === 0) return null;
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

  private toDto(row: QualityInspectionEntity): QualityInspectionDto {
    const quantities = this.inspectionQuantities(row);
    const originalCodes = this.parseSerialNumbersJson(row.serialNumbersJson);
    const decisions = this.parseSerialDecisionsJson(row.serialDecisionsJson);
    const pendingSerialNumbers =
      quantities.pending > 1e-9 ? originalCodes.filter((code) => !decisions[code]) : [];
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      warehouseId: row.warehouseId,
      itemId: row.itemId,
      quantity: Number(row.quantity),
      binId: row.binId,
      lotCode: row.lotCode ?? '',
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      sourceLineId: row.sourceLineId ?? null,
      status: row.status,
      notes: row.notes ?? null,
      serialNumbers: originalCodes,
      acceptedQuantity: quantities.accepted,
      rejectedQuantity: quantities.rejected,
      pendingQuantity: quantities.pending,
      concessionQuantity: round4(Number(row.concessionQuantity ?? 0)),
      pendingSerialNumbers,
    };
  }
}
