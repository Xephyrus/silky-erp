import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import {
  ApprovalDocumentType,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SubcontractOrderStatus,
} from '@silky/common';
import type {
  CreateSubcontractOrderRequest,
  ListSubcontractOrdersQuery,
  PageMeta,
  SubcontractOrderDto,
  UpdateSubcontractOrderRequest,
} from '@silky/contracts';
import {
  BomEntity,
  SubcontractOrderEntity,
  SubcontractOrderLineEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../../common/document-number.js';
import { findOneForUpdate } from '../../../common/entity-lock.js';
import { requireNonNegativeNumber } from '../../../common/number-guard.js';
import { ApprovalWriterService } from '../../approval/approval-writer.service.js';
import { moneyProduct, round4 } from '../../finance/gl/gl-math.util.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { PurchaseService } from '../../purchase/purchase.service.js';
import { BomService } from '../resources/bom.service.js';
import {
  requirePositiveQty,
  SubcontractOrderSupportService,
} from './subcontract-order-support.js';

@Injectable()
export class SubcontractOrderService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly support: SubcontractOrderSupportService,
    @InjectRepository(SubcontractOrderEntity)
    private readonly orders: Repository<SubcontractOrderEntity>,
    @InjectRepository(SubcontractOrderLineEntity)
    private readonly orderLines: Repository<SubcontractOrderLineEntity>,
    @InjectRepository(BomEntity)
    private readonly boms: Repository<BomEntity>,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    private readonly bomService: BomService,
    private readonly inventoryService: InventoryService,
    private readonly purchaseService: PurchaseService,
    private readonly approvalWriter: ApprovalWriterService,
  ) {}

  async listSubcontractOrders(
    tenantId: string,
    query: ListSubcontractOrdersQuery = {},
  ): Promise<{ items: SubcontractOrderDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const qb = this.orders
      .createQueryBuilder('sco')
      .where('sco.tenantId = :tenantId', { tenantId });
    if (query.status) {
      if (
        !Object.values(SubcontractOrderStatus).includes(query.status)
      ) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('sco.status = :status', { status: query.status });
    }
    if (query.vendorId) {
      qb.andWhere('sco.vendorId = :vendorId', { vendorId: query.vendorId });
    }
    if (query.itemId) {
      qb.andWhere('sco.itemId = :itemId', { itemId: query.itemId });
    }
    if (query.warehouseId) {
      qb.andWhere('sco.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId,
      });
    }
    if (query.search?.trim()) {
      qb.andWhere('LOWER(sco.number) LIKE :search', {
        search: `%${query.search.trim().toLowerCase()}%`,
      });
    }
    const total = await qb.getCount();
    const rows = await qb
      .orderBy('sco.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getMany();
    const ids = rows.map((row) => row.id);
    const allLines =
      ids.length === 0
        ? []
        : await this.orderLines.find({
            where: { tenantId, subcontractOrderId: In(ids) },
            order: { createdAt: 'ASC' },
          });
    const linesById = new Map<string, SubcontractOrderLineEntity[]>();
    for (const line of allLines) {
      const bucket = linesById.get(line.subcontractOrderId);
      if (bucket) bucket.push(line);
      else linesById.set(line.subcontractOrderId, [line]);
    }
    return {
      items: await Promise.all(
        rows.map((row) => this.support.toDto(row, linesById.get(row.id) ?? [])),
      ),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async getSubcontractOrder(
    tenantId: string,
    id: string,
  ): Promise<SubcontractOrderDto> {
    const row = await this.orders.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('manufacturing.subcontract.notFound');
    }
    return this.support.toDto(row);
  }

  async createSubcontractOrder(
    tenantId: string,
    input: CreateSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    const bomId = String(input.bomId ?? '').trim();
    if (!bomId) {
      throw new BadRequestException('manufacturing.subcontract.bomIdRequired');
    }
    const vendorId = String(input.vendorId ?? '').trim();
    if (!vendorId) {
      throw new BadRequestException('manufacturing.subcontract.vendorIdRequired');
    }
    const warehouseId = String(input.warehouseId ?? '').trim();
    if (!warehouseId) {
      throw new BadRequestException(
        'manufacturing.subcontract.warehouseIdRequired',
      );
    }
    const plannedQuantity = requirePositiveQty(
      input.plannedQuantity,
      'plannedQuantity',
    );
    const processingUnitPrice = requireNonNegativeNumber(
      input.processingUnitPrice,
      'manufacturing.subcontract.processingPriceInvalid',
    );
    await this.inventoryService.assertFulfillmentWarehouse(tenantId, warehouseId);
    const vendor = await this.vendors.findOne({
      where: { id: vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('purchase.vendor.notFound');
    }
    const bom = await this.boms.findOne({ where: { id: bomId, tenantId } });
    if (!bom) {
      throw new NotFoundException('manufacturing.bom.notFound');
    }
    if (!bom.isActive) {
      throw new BadRequestException('manufacturing.bom.notActive');
    }
    await this.inventoryService.assertItem(tenantId, bom.itemId);

    return this.dataSource.transaction(async (manager) => {
      const leafLines = await this.support.explodeLeafRequirements(
        tenantId,
        bom.itemId,
        plannedQuantity,
        bom.explosionMode,
        manager,
      );
      const orders = manager.getRepository(SubcontractOrderEntity);
      const lines = manager.getRepository(SubcontractOrderLineEntity);
      const saved = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('SCO'),
          vendorId,
          warehouseId,
          itemId: bom.itemId,
          bomId: bom.id,
          status: SubcontractOrderStatus.DRAFT,
          plannedQuantity: String(plannedQuantity),
          completedQuantity: '0',
          processingUnitPrice: String(round4(processingUnitPrice)),
          wipAmount: '0',
          glEventSeq: 0,
          purchaseOrderId: null,
          notes: this.support.normalizeNotes(input.notes),
          dueDate: this.support.normalizeDueDate(input.dueDate),
        }),
      );
      await lines.save(
        leafLines.map((line) =>
          lines.create({
            tenantId,
            subcontractOrderId: saved.id,
            componentItemId: line.itemId,
            requiredQuantity: String(line.quantity),
            issuedQuantity: '0',
            issuedWipAmount: '0',
          }),
        ),
      );
      return this.support.toDto(
        saved,
        await lines.find({
          where: { subcontractOrderId: saved.id, tenantId },
          order: { createdAt: 'ASC' },
        }),
      );
    });
  }

  async updateSubcontractOrder(
    tenantId: string,
    id: string,
    input: UpdateSubcontractOrderRequest,
  ): Promise<SubcontractOrderDto> {
    if (
      input.bomId === undefined &&
      input.vendorId === undefined &&
      input.warehouseId === undefined &&
      input.plannedQuantity === undefined &&
      input.processingUnitPrice === undefined &&
      input.notes === undefined &&
      input.dueDate === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }

    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (row.status !== SubcontractOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotUpdateStatus',
          args: { status: row.status },
        });
      }

      let bom = await manager.getRepository(BomEntity).findOne({
        where: { id: row.bomId, tenantId },
      });
      if (!bom) {
        throw new NotFoundException('manufacturing.bom.notFound');
      }

      if (input.bomId !== undefined) {
        const bomId = String(input.bomId).trim();
        if (!bomId) {
          throw new BadRequestException(
            'manufacturing.subcontract.bomIdRequired',
          );
        }
        const nextBom = await manager.getRepository(BomEntity).findOne({
          where: { id: bomId, tenantId },
        });
        if (!nextBom) {
          throw new NotFoundException('manufacturing.bom.notFound');
        }
        if (!nextBom.isActive) {
          throw new BadRequestException('manufacturing.bom.notActive');
        }
        await this.inventoryService.assertItem(tenantId, nextBom.itemId);
        bom = nextBom;
        row.bomId = nextBom.id;
        row.itemId = nextBom.itemId;
      }

      if (input.vendorId !== undefined) {
        const vendorId = String(input.vendorId).trim();
        if (!vendorId) {
          throw new BadRequestException(
            'manufacturing.subcontract.vendorIdRequired',
          );
        }
        const vendor = await manager.getRepository(VendorEntity).findOne({
          where: { id: vendorId, tenantId },
        });
        if (!vendor) {
          throw new NotFoundException('purchase.vendor.notFound');
        }
        row.vendorId = vendorId;
      }

      if (input.warehouseId !== undefined) {
        const warehouseId = String(input.warehouseId).trim();
        if (!warehouseId) {
          throw new BadRequestException(
            'manufacturing.subcontract.warehouseIdRequired',
          );
        }
        await this.inventoryService.assertFulfillmentWarehouse(
          tenantId,
          warehouseId,
        );
        row.warehouseId = warehouseId;
      }

      if (input.plannedQuantity !== undefined) {
        row.plannedQuantity = String(
          requirePositiveQty(input.plannedQuantity, 'plannedQuantity'),
        );
      }

      if (input.processingUnitPrice !== undefined) {
        row.processingUnitPrice = String(
          round4(
            requireNonNegativeNumber(
              input.processingUnitPrice,
              'manufacturing.subcontract.processingPriceInvalid',
            ),
          ),
        );
      }

      if (input.notes !== undefined) {
        row.notes = this.support.normalizeNotes(input.notes);
      }
      if (input.dueDate !== undefined) {
        row.dueDate = this.support.normalizeDueDate(input.dueDate);
      }

      const leafLines = await this.support.explodeLeafRequirements(
        tenantId,
        bom.itemId,
        Number(row.plannedQuantity),
        bom.explosionMode,
        manager,
      );
      await linesRepo.delete({ subcontractOrderId: row.id, tenantId });
      await linesRepo.save(
        leafLines.map((line) =>
          linesRepo.create({
            tenantId,
            subcontractOrderId: row.id,
            componentItemId: line.itemId,
            requiredQuantity: String(line.quantity),
            issuedQuantity: '0',
            issuedWipAmount: '0',
          }),
        ),
      );
      const saved = await orders.save(row);
      return this.support.toDto(
        saved,
        await linesRepo.find({
          where: { subcontractOrderId: saved.id, tenantId },
          order: { createdAt: 'ASC' },
        }),
      );
    });
  }

  async deleteSubcontractOrder(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const lines = manager.getRepository(SubcontractOrderLineEntity);
      const row = await orders.findOne({ where: { id, tenantId } });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (row.status !== SubcontractOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotDeleteStatus',
          args: { status: row.status },
        });
      }
      await lines.delete({ subcontractOrderId: row.id, tenantId });
      await orders.remove(row);
    });
  }

  async submitSubcontractOrder(
    tenantId: string,
    id: string,
  ): Promise<SubcontractOrderDto> {
    return this.dataSource.transaction(async (manager) => {
      const orders = manager.getRepository(SubcontractOrderEntity);
      const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
      const row = await findOneForUpdate(manager, orders, { id, tenantId });
      if (!row) {
        throw new NotFoundException('manufacturing.subcontract.notFound');
      }
      if (row.status !== SubcontractOrderStatus.DRAFT) {
        throw new BadRequestException({
          message: 'manufacturing.subcontract.cannotSubmitStatus',
          args: { status: row.status },
        });
      }
      const lines = await linesRepo.find({
        where: { subcontractOrderId: row.id, tenantId },
      });
      if (lines.length === 0) {
        throw new BadRequestException('manufacturing.subcontract.noLines');
      }
      row.status = SubcontractOrderStatus.PENDING_APPROVAL;
      const saved = await orders.save(row);
      const documentAmount = moneyProduct(
        Number(row.plannedQuantity),
        Number(row.processingUnitPrice),
      );
      await this.approvalWriter.createPending(
        tenantId,
        {
          documentType: ApprovalDocumentType.SUBCONTRACT_ORDER,
          documentId: saved.id,
          documentAmount: documentAmount > 0 ? documentAmount : null,
        },
        manager,
      );
      return this.support.toDto(saved, lines);
    });
  }

  async applyApprovedSubcontractOrder(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(SubcontractOrderEntity);
    const linesRepo = manager.getRepository(SubcontractOrderLineEntity);
    const row = await findOneForUpdate(manager, orders, { id, tenantId });
    if (!row) {
      throw new NotFoundException('manufacturing.subcontract.notFound');
    }
    if (row.status !== SubcontractOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'manufacturing.subcontract.cannotApproveStatus',
        args: { status: row.status },
      });
    }
    const lines = await linesRepo.find({
      where: { subcontractOrderId: row.id, tenantId },
    });
    if (lines.length === 0) {
      throw new BadRequestException('manufacturing.subcontract.noLines');
    }
    const po = await this.purchaseService.createLinkedSubcontractPo(
      tenantId,
      {
        subcontractOrderId: row.id,
        vendorId: row.vendorId,
        warehouseId: row.warehouseId,
        itemId: row.itemId,
        quantity: Number(row.plannedQuantity),
        unitPrice: Number(row.processingUnitPrice),
      },
      manager,
    );
    row.purchaseOrderId = po.id;
    row.status = SubcontractOrderStatus.RELEASED;
    await orders.save(row);
  }

  async revertSubcontractOrderApproval(
    tenantId: string,
    id: string,
    manager: EntityManager,
  ): Promise<void> {
    const orders = manager.getRepository(SubcontractOrderEntity);
    const row = await findOneForUpdate(manager, orders, { id, tenantId });
    if (!row) {
      throw new NotFoundException('manufacturing.subcontract.notFound');
    }
    if (row.status !== SubcontractOrderStatus.PENDING_APPROVAL) {
      throw new BadRequestException({
        message: 'manufacturing.subcontract.cannotRevertStatus',
        args: { status: row.status },
      });
    }
    row.status = SubcontractOrderStatus.DRAFT;
    await orders.save(row);
  }

}
