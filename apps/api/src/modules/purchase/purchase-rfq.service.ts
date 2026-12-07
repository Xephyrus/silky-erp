import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseOrderStatus,
  PurchaseRfqStatus,
} from '@silky/common';
import type {
  ConvertPurchaseRfqResult,
  CreatePurchaseRfqRequest,
  ListPurchaseRfqsQuery,
  PageMeta,
  PurchaseRfqDto,
  UpdatePurchaseRfqRequest,
} from '@silky/contracts';
import {
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchaseRfqEntity,
  PurchaseRfqLineEntity,
  VendorEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PurchaseOrderService } from './purchase-order.service.js';

@Injectable()
export class PurchaseRfqService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly purchaseOrderService: PurchaseOrderService,
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    @InjectRepository(PurchaseRfqEntity)
    private readonly purchaseRfqs: Repository<PurchaseRfqEntity>,
    @InjectRepository(PurchaseRfqLineEntity)
    private readonly purchaseRfqLines: Repository<PurchaseRfqLineEntity>,
  ) {}

  async listPurchaseRfqs(
    tenantId: string,
    query: ListPurchaseRfqsQuery = {},
  ): Promise<{ items: PurchaseRfqDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.purchaseRfqs
      .createQueryBuilder('rfq')
      .where('rfq.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(PurchaseRfqStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('rfq.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(rfq.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.vendorId) {
      qb.andWhere('rfq.vendorId = :vendorId', { vendorId: query.vendorId });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('rfq.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('rfq.createdAt <= :to', { to });
    }

    qb.orderBy('rfq.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toPurchaseRfqDto(row)));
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

  async getPurchaseRfq(tenantId: string, rfqId: string): Promise<PurchaseRfqDto> {
    const rfq = await this.purchaseRfqs.findOne({ where: { id: rfqId, tenantId } });
    if (!rfq) {
      throw new NotFoundException('Purchase RFQ not found');
    }
    return this.toPurchaseRfqDto(rfq);
  }

  async createPurchaseRfq(
    tenantId: string,
    input: CreatePurchaseRfqRequest,
  ): Promise<PurchaseRfqDto> {
    this.assertRfqLines(input.lines);
    const vendor = await this.vendors.findOne({
      where: { id: input.vendorId, tenantId },
    });
    if (!vendor) {
      throw new NotFoundException('Vendor not found');
    }
    for (const line of input.lines) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }

    return this.dataSource.transaction(async (manager) => {
      const rfqs = manager.getRepository(PurchaseRfqEntity);
      const lines = manager.getRepository(PurchaseRfqLineEntity);

      const rfq = await rfqs.save(
        rfqs.create({
          tenantId,
          number: nextDocumentNumber('RFQ'),
          vendorId: input.vendorId,
          status: PurchaseRfqStatus.DRAFT,
          notes: this.normalizeOptionalText(input.notes, 500),
          validUntil: this.parseOptionalDate(input.validUntil),
          purchaseOrderId: null,
          sentAt: null,
          acceptedAt: null,
        }),
      );

      await lines.save(
        input.lines.map((line) =>
          lines.create({
            tenantId,
            purchaseRfqId: rfq.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toPurchaseRfqDto(
        rfq,
        await lines.find({ where: { purchaseRfqId: rfq.id, tenantId } }),
      );
    });
  }

  async updatePurchaseRfq(
    tenantId: string,
    rfqId: string,
    input: UpdatePurchaseRfqRequest,
  ): Promise<PurchaseRfqDto> {
    if (
      input.vendorId === undefined &&
      input.notes === undefined &&
      input.validUntil === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }
    if (input.lines !== undefined) {
      this.assertRfqLines(input.lines);
    }

    return this.dataSource.transaction(async (manager) => {
      const rfqs = manager.getRepository(PurchaseRfqEntity);
      const linesRepo = manager.getRepository(PurchaseRfqLineEntity);

      const rfq = await rfqs.findOne({ where: { id: rfqId, tenantId } });
      if (!rfq) {
        throw new NotFoundException('Purchase RFQ not found');
      }
      if (rfq.status !== PurchaseRfqStatus.DRAFT) {
        throw new BadRequestException(`Cannot update RFQ in status ${rfq.status}`);
      }

      if (input.vendorId !== undefined) {
        const vendor = await this.vendors.findOne({
          where: { id: input.vendorId, tenantId },
        });
        if (!vendor) {
          throw new NotFoundException('Vendor not found');
        }
        rfq.vendorId = input.vendorId;
      }
      if (input.notes !== undefined) {
        rfq.notes = this.normalizeOptionalText(input.notes, 500);
      }
      if (input.validUntil !== undefined) {
        rfq.validUntil =
          input.validUntil === null ? null : this.parseOptionalDate(input.validUntil);
      }
      await rfqs.save(rfq);

      if (input.lines !== undefined) {
        for (const line of input.lines) {
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
        }
        await linesRepo.delete({ purchaseRfqId: rfq.id, tenantId });
        await linesRepo.save(
          input.lines.map((line) =>
            linesRepo.create({
              tenantId,
              purchaseRfqId: rfq.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              unitPrice: String(line.unitPrice),
            }),
          ),
        );
      }

      return this.toPurchaseRfqDto(
        rfq,
        await linesRepo.find({ where: { purchaseRfqId: rfq.id, tenantId } }),
      );
    });
  }

  async deletePurchaseRfq(tenantId: string, rfqId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const rfqs = manager.getRepository(PurchaseRfqEntity);
      const lines = manager.getRepository(PurchaseRfqLineEntity);
      const rfq = await rfqs.findOne({ where: { id: rfqId, tenantId } });
      if (!rfq) {
        throw new NotFoundException('Purchase RFQ not found');
      }
      if (rfq.status !== PurchaseRfqStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete RFQ in status ${rfq.status}`);
      }
      await lines.delete({ purchaseRfqId: rfq.id, tenantId });
      await rfqs.remove(rfq);
    });
  }

  async sendPurchaseRfq(tenantId: string, rfqId: string): Promise<PurchaseRfqDto> {
    const rfq = await this.purchaseRfqs.findOne({ where: { id: rfqId, tenantId } });
    if (!rfq) {
      throw new NotFoundException('Purchase RFQ not found');
    }
    if (rfq.status !== PurchaseRfqStatus.DRAFT) {
      throw new BadRequestException(`Cannot send RFQ in status ${rfq.status}`);
    }
    rfq.status = PurchaseRfqStatus.SENT;
    rfq.sentAt = new Date();
    await this.purchaseRfqs.save(rfq);
    return this.toPurchaseRfqDto(rfq);
  }

  async acceptPurchaseRfq(tenantId: string, rfqId: string): Promise<PurchaseRfqDto> {
    const rfq = await this.purchaseRfqs.findOne({ where: { id: rfqId, tenantId } });
    if (!rfq) {
      throw new NotFoundException('Purchase RFQ not found');
    }
    if (rfq.status !== PurchaseRfqStatus.SENT) {
      throw new BadRequestException(`Cannot accept RFQ in status ${rfq.status}`);
    }
    rfq.status = PurchaseRfqStatus.ACCEPTED;
    rfq.acceptedAt = new Date();
    await this.purchaseRfqs.save(rfq);
    return this.toPurchaseRfqDto(rfq);
  }

  async rejectPurchaseRfq(tenantId: string, rfqId: string): Promise<PurchaseRfqDto> {
    const rfq = await this.purchaseRfqs.findOne({ where: { id: rfqId, tenantId } });
    if (!rfq) {
      throw new NotFoundException('Purchase RFQ not found');
    }
    if (rfq.status !== PurchaseRfqStatus.SENT) {
      throw new BadRequestException(`Cannot reject RFQ in status ${rfq.status}`);
    }
    rfq.status = PurchaseRfqStatus.REJECTED;
    await this.purchaseRfqs.save(rfq);
    return this.toPurchaseRfqDto(rfq);
  }

  async cancelPurchaseRfq(tenantId: string, rfqId: string): Promise<PurchaseRfqDto> {
    const rfq = await this.purchaseRfqs.findOne({ where: { id: rfqId, tenantId } });
    if (!rfq) {
      throw new NotFoundException('Purchase RFQ not found');
    }
    if (
      rfq.status !== PurchaseRfqStatus.DRAFT &&
      rfq.status !== PurchaseRfqStatus.SENT
    ) {
      throw new BadRequestException(`Cannot cancel RFQ in status ${rfq.status}`);
    }
    rfq.status = PurchaseRfqStatus.CANCELLED;
    await this.purchaseRfqs.save(rfq);
    return this.toPurchaseRfqDto(rfq);
  }

  async convertPurchaseRfq(
    tenantId: string,
    rfqId: string,
  ): Promise<ConvertPurchaseRfqResult> {
    return this.dataSource.transaction(async (manager) => {
      const rfqs = manager.getRepository(PurchaseRfqEntity);
      const rfqLines = manager.getRepository(PurchaseRfqLineEntity);
      const orders = manager.getRepository(PurchaseOrderEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const rfq = await rfqs.findOne({ where: { id: rfqId, tenantId } });
      if (!rfq) {
        throw new NotFoundException('Purchase RFQ not found');
      }
      if (rfq.status !== PurchaseRfqStatus.ACCEPTED) {
        throw new BadRequestException(
          `Cannot convert RFQ in status ${rfq.status}; must be ACCEPTED`,
        );
      }
      if (rfq.purchaseOrderId) {
        throw new BadRequestException('Purchase RFQ already converted to a purchase order');
      }

      const lines = await rfqLines.find({
        where: { purchaseRfqId: rfq.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('Purchase RFQ has no lines');
      }
      for (const line of lines) {
        await this.inventoryService.assertItem(tenantId, line.itemId, {
          requireActive: true,
        });
      }

      const order = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('PO'),
          vendorId: rfq.vendorId,
          salesOrderId: null,
          warehouseId: null,
          status: PurchaseOrderStatus.DRAFT,
          orderedAt: null,
        }),
      );

      await orderLines.save(
        lines.map((line) =>
          orderLines.create({
            tenantId,
            purchaseOrderId: order.id,
            itemId: line.itemId,
            salesOrderLineId: null,
            quantity: line.quantity,
            receivedQuantity: '0',
            unitPrice: line.unitPrice,
          }),
        ),
      );

      rfq.purchaseOrderId = order.id;
      await rfqs.save(rfq);

      const purchaseOrder = await this.purchaseOrderService.toPurchaseOrderDto(
        order,
        await orderLines.find({ where: { purchaseOrderId: order.id, tenantId } }),
      );
      const rfqDto = await this.toPurchaseRfqDto(rfq, lines);
      return { rfq: rfqDto, purchaseOrder };
    });
  }

  private assertRfqLines(
    lines: Array<{ itemId: string; quantity: number; unitPrice: number }>,
  ): void {
    if (!lines?.length) {
      throw new BadRequestException('Purchase RFQ requires at least one line');
    }
    for (const line of lines) {
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        throw new BadRequestException('RFQ line quantity must be positive');
      }
      if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
        throw new BadRequestException('RFQ line unit price must be >= 0');
      }
    }
  }

  private parseOptionalDate(value?: string | null): Date | null {
    if (value == null || value === '') {
      return null;
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid datetime: ${value}`);
    }
    return date;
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
      throw new BadRequestException(`Text must be at most ${maxLen} characters`);
    }
    return trimmed;
  }

  private async toPurchaseRfqDto(
    row: PurchaseRfqEntity,
    lines?: PurchaseRfqLineEntity[],
  ): Promise<PurchaseRfqDto> {
    const resolvedLines =
      lines ??
      (await this.purchaseRfqLines.find({
        where: { purchaseRfqId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      status: row.status,
      notes: row.notes ?? null,
      validUntil: row.validUntil?.toISOString() ?? null,
      purchaseOrderId: row.purchaseOrderId ?? null,
      sentAt: row.sentAt?.toISOString() ?? null,
      acceptedAt: row.acceptedAt?.toISOString() ?? null,
      lines: resolvedLines.map((line) => ({
        id: line.id,
        itemId: line.itemId,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
      })),
    };
  }
}
