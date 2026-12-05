import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  PurchaseInvoiceStatus,
  PurchaseOrderStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
} from '@silky/common';
import type {
  CreatePurchaseInvoiceRequest,
  CreateSalesInvoiceRequest,
  ListPurchaseInvoicesQuery,
  ListSalesInvoicesQuery,
  PageMeta,
  PurchaseInvoiceDto,
  PurchasePaymentDto,
  RecordPurchasePaymentRequest,
  RecordSalesPaymentRequest,
  SalesInvoiceDto,
  SalesPaymentDto,
  UpdatePurchaseInvoiceRequest,
  UpdateSalesInvoiceRequest,
} from '@silky/contracts';
import {
  PurchaseInvoiceEntity,
  PurchaseOrderEntity,
  PurchaseOrderLineEntity,
  PurchasePaymentEntity,
  SalesInvoiceEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesPaymentEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { findOneForUpdate } from '../../common/entity-lock.js';

@Injectable()
export class FinanceService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(SalesPaymentEntity)
    private readonly salesPayments: Repository<SalesPaymentEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
    @InjectRepository(SalesOrderLineEntity)
    private readonly salesOrderLines: Repository<SalesOrderLineEntity>,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(PurchasePaymentEntity)
    private readonly purchasePayments: Repository<PurchasePaymentEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderLineEntity)
    private readonly purchaseOrderLines: Repository<PurchaseOrderLineEntity>,
  ) {}

  async listSalesInvoices(
    tenantId: string,
    query: ListSalesInvoicesQuery = {},
  ): Promise<{ items: SalesInvoiceDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.salesInvoices
      .createQueryBuilder('inv')
      .where('inv.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SalesInvoiceStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('inv.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(inv.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.customerId) {
      qb.andWhere('inv.customerId = :customerId', { customerId: query.customerId });
    }
    if (query.salesOrderId) {
      qb.andWhere('inv.salesOrderId = :salesOrderId', {
        salesOrderId: query.salesOrderId,
      });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('inv.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('inv.createdAt <= :to', { to });
    }

    qb.orderBy('inv.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toSalesInvoiceDto(row)));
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

  async getSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    const row = await this.salesInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Sales invoice not found');
    }
    return this.toSalesInvoiceDto(row);
  }

  async createSalesInvoice(
    tenantId: string,
    input: CreateSalesInvoiceRequest,
  ): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const orders = manager.getRepository(SalesOrderEntity);
      const orderLines = manager.getRepository(SalesOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: input.salesOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      this.assertSalesOrderBillable(order);

      const existing = await findOneForUpdate(manager, invoices, {
          tenantId,
          salesOrderId: order.id,
          status: Not(SalesInvoiceStatus.CANCELLED),
        });
      if (existing) {
        throw new BadRequestException(
          'Sales order already has an active sales invoice',
        );
      }

      const lines = await orderLines.find({
        where: { salesOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumSalesShippedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Sales order has no shipped amount to invoice');
      }

      const saved = await invoices.save(
        invoices.create({
          tenantId,
          number: nextDocumentNumber('INV'),
          customerId: order.customerId,
          salesOrderId: order.id,
          activeSourceKey: order.id,
          status: SalesInvoiceStatus.DRAFT,
          totalAmount: String(totalAmount),
          paidAmount: '0',
          notes: this.normalizeNotes(input.notes),
          issuedAt: null,
        }),
      );
      return this.toSalesInvoiceDto(saved, []);
    });
  }

  async updateSalesInvoice(
    tenantId: string,
    id: string,
    input: UpdateSalesInvoiceRequest,
  ): Promise<SalesInvoiceDto> {
    if (input.notes === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    const row = await this.salesInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Sales invoice not found');
    }
    if (row.status !== SalesInvoiceStatus.DRAFT) {
      throw new BadRequestException(`Cannot update invoice in status ${row.status}`);
    }
    row.notes = this.normalizeNotes(input.notes);
    return this.toSalesInvoiceDto(await this.salesInvoices.save(row));
  }

  async deleteSalesInvoice(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesPaymentEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales invoice not found');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete invoice in status ${row.status}`);
      }
      await payments.delete({ salesInvoiceId: row.id, tenantId });
      await invoices.remove(row);
    });
  }

  async issueSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const orders = manager.getRepository(SalesOrderEntity);
      const orderLines = manager.getRepository(SalesOrderLineEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales invoice not found');
      }
      if (row.status !== SalesInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot issue invoice in status ${row.status}`);
      }

      const order = await findOneForUpdate(manager, orders, { id: row.salesOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('Sales order not found');
      }
      this.assertSalesOrderBillable(order);

      const lines = await orderLines.find({
        where: { salesOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumSalesShippedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Sales order has no shipped amount to invoice');
      }

      row.totalAmount = String(totalAmount);
      row.status = SalesInvoiceStatus.ISSUED;
      row.activeSourceKey = order.id;
      row.issuedAt = new Date();
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

  async cancelSalesInvoice(tenantId: string, id: string): Promise<SalesInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales invoice not found');
      }
      if (
        row.status !== SalesInvoiceStatus.DRAFT &&
        row.status !== SalesInvoiceStatus.ISSUED
      ) {
        throw new BadRequestException(`Cannot cancel invoice in status ${row.status}`);
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('Cannot cancel invoice with payments');
      }
      row.status = SalesInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

  async recordSalesPayment(
    tenantId: string,
    id: string,
    input: RecordSalesPaymentRequest,
  ): Promise<SalesInvoiceDto> {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Payment amount must be positive');
    }

    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(SalesInvoiceEntity);
      const payments = manager.getRepository(SalesPaymentEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Sales invoice not found');
      }
      if (
        row.status !== SalesInvoiceStatus.ISSUED &&
        row.status !== SalesInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException(`Cannot record payment in status ${row.status}`);
      }

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException(
          `Payment ${input.amount} exceeds open balance ${total - paid}`,
        );
      }

      await payments.save(
        payments.create({
          tenantId,
          salesInvoiceId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: this.normalizeNotes(input.notes),
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applySalesInvoicePaidStatus(row);
      return this.toSalesInvoiceDto(await invoices.save(row));
    });
  }

  async listPurchaseInvoices(
    tenantId: string,
    query: ListPurchaseInvoicesQuery = {},
  ): Promise<{ items: PurchaseInvoiceDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.purchaseInvoices
      .createQueryBuilder('inv')
      .where('inv.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(PurchaseInvoiceStatus).includes(query.status)) {
        throw new BadRequestException(`Invalid status: ${query.status}`);
      }
      qb.andWhere('inv.status = :status', { status: query.status });
    }
    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(inv.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }
    if (query.vendorId) {
      qb.andWhere('inv.vendorId = :vendorId', { vendorId: query.vendorId });
    }
    if (query.purchaseOrderId) {
      qb.andWhere('inv.purchaseOrderId = :purchaseOrderId', {
        purchaseOrderId: query.purchaseOrderId,
      });
    }
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException(`Invalid from datetime: ${query.from}`);
      }
      qb.andWhere('inv.createdAt >= :from', { from });
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException(`Invalid to datetime: ${query.to}`);
      }
      qb.andWhere('inv.createdAt <= :to', { to });
    }

    qb.orderBy('inv.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((row) => this.toPurchaseInvoiceDto(row)));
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

  async getPurchaseInvoice(tenantId: string, id: string): Promise<PurchaseInvoiceDto> {
    const row = await this.purchaseInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Purchase invoice not found');
    }
    return this.toPurchaseInvoiceDto(row);
  }

  async createPurchaseInvoice(
    tenantId: string,
    input: CreatePurchaseInvoiceRequest,
  ): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const orders = manager.getRepository(PurchaseOrderEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const order = await findOneForUpdate(manager, orders, { id: input.purchaseOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      this.assertPurchaseOrderBillable(order);

      const existing = await findOneForUpdate(manager, invoices, {
          tenantId,
          purchaseOrderId: order.id,
          status: Not(PurchaseInvoiceStatus.CANCELLED),
        });
      if (existing) {
        throw new BadRequestException(
          'Purchase order already has an active purchase invoice',
        );
      }

      const lines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Purchase order has no received amount to invoice');
      }

      const saved = await invoices.save(
        invoices.create({
          tenantId,
          number: nextDocumentNumber('PINV'),
          vendorId: order.vendorId,
          purchaseOrderId: order.id,
          activeSourceKey: order.id,
          status: PurchaseInvoiceStatus.DRAFT,
          totalAmount: String(totalAmount),
          paidAmount: '0',
          notes: this.normalizeNotes(input.notes),
          issuedAt: null,
        }),
      );
      return this.toPurchaseInvoiceDto(saved, []);
    });
  }

  async updatePurchaseInvoice(
    tenantId: string,
    id: string,
    input: UpdatePurchaseInvoiceRequest,
  ): Promise<PurchaseInvoiceDto> {
    if (input.notes === undefined) {
      throw new BadRequestException('At least one field is required');
    }
    const row = await this.purchaseInvoices.findOne({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException('Purchase invoice not found');
    }
    if (row.status !== PurchaseInvoiceStatus.DRAFT) {
      throw new BadRequestException(`Cannot update invoice in status ${row.status}`);
    }
    row.notes = this.normalizeNotes(input.notes);
    return this.toPurchaseInvoiceDto(await this.purchaseInvoices.save(row));
  }

  async deletePurchaseInvoice(tenantId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase invoice not found');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot delete invoice in status ${row.status}`);
      }
      await payments.delete({ purchaseInvoiceId: row.id, tenantId });
      await invoices.remove(row);
    });
  }

  async issuePurchaseInvoice(tenantId: string, id: string): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const orders = manager.getRepository(PurchaseOrderEntity);
      const orderLines = manager.getRepository(PurchaseOrderLineEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase invoice not found');
      }
      if (row.status !== PurchaseInvoiceStatus.DRAFT) {
        throw new BadRequestException(`Cannot issue invoice in status ${row.status}`);
      }

      const order = await findOneForUpdate(manager, orders, { id: row.purchaseOrderId, tenantId });
      if (!order) {
        throw new NotFoundException('Purchase order not found');
      }
      this.assertPurchaseOrderBillable(order);

      const lines = await orderLines.find({
        where: { purchaseOrderId: order.id, tenantId },
      });
      const totalAmount = this.sumPurchaseReceivedAmount(lines);
      if (totalAmount <= 0) {
        throw new BadRequestException('Purchase order has no received amount to invoice');
      }

      row.totalAmount = String(totalAmount);
      row.status = PurchaseInvoiceStatus.ISSUED;
      row.activeSourceKey = order.id;
      row.issuedAt = new Date();
      return this.toPurchaseInvoiceDto(await invoices.save(row));
    });
  }

  async cancelPurchaseInvoice(
    tenantId: string,
    id: string,
  ): Promise<PurchaseInvoiceDto> {
    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase invoice not found');
      }
      if (
        row.status !== PurchaseInvoiceStatus.DRAFT &&
        row.status !== PurchaseInvoiceStatus.ISSUED
      ) {
        throw new BadRequestException(`Cannot cancel invoice in status ${row.status}`);
      }
      if (Number(row.paidAmount) > 0) {
        throw new BadRequestException('Cannot cancel invoice with payments');
      }
      row.status = PurchaseInvoiceStatus.CANCELLED;
      row.activeSourceKey = null;
      return this.toPurchaseInvoiceDto(await invoices.save(row));
    });
  }

  async recordPurchasePayment(
    tenantId: string,
    id: string,
    input: RecordPurchasePaymentRequest,
  ): Promise<PurchaseInvoiceDto> {
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new BadRequestException('Payment amount must be positive');
    }

    return this.dataSource.transaction(async (manager) => {
      const invoices = manager.getRepository(PurchaseInvoiceEntity);
      const payments = manager.getRepository(PurchasePaymentEntity);

      const row = await findOneForUpdate(manager, invoices, { id, tenantId });
      if (!row) {
        throw new NotFoundException('Purchase invoice not found');
      }
      if (
        row.status !== PurchaseInvoiceStatus.ISSUED &&
        row.status !== PurchaseInvoiceStatus.PARTIALLY_PAID
      ) {
        throw new BadRequestException(`Cannot record payment in status ${row.status}`);
      }

      const total = Number(row.totalAmount);
      const paid = Number(row.paidAmount);
      const nextPaid = paid + input.amount;
      if (nextPaid > total + 1e-9) {
        throw new BadRequestException(
          `Payment ${input.amount} exceeds open balance ${total - paid}`,
        );
      }

      await payments.save(
        payments.create({
          tenantId,
          purchaseInvoiceId: row.id,
          amount: String(input.amount),
          paidAt: new Date(),
          notes: this.normalizeNotes(input.notes),
        }),
      );

      row.paidAmount = String(nextPaid);
      this.applyPurchaseInvoicePaidStatus(row);
      return this.toPurchaseInvoiceDto(await invoices.save(row));
    });
  }

  private assertSalesOrderBillable(order: SalesOrderEntity): void {
    if (
      order.status !== SalesOrderStatus.PARTIALLY_SHIPPED &&
      order.status !== SalesOrderStatus.SHIPPED
    ) {
      throw new BadRequestException(
        `Sales order must be partially shipped or shipped (status ${order.status})`,
      );
    }
  }

  private assertPurchaseOrderBillable(order: PurchaseOrderEntity): void {
    if (
      order.status !== PurchaseOrderStatus.PARTIALLY_RECEIVED &&
      order.status !== PurchaseOrderStatus.RECEIVED
    ) {
      throw new BadRequestException(
        `Purchase order must be partially received or received (status ${order.status})`,
      );
    }
  }

  private async assertNoOpenSalesInvoice(
    tenantId: string,
    salesOrderId: string,
  ): Promise<void> {
    const existing = await this.salesInvoices.findOne({
      where: {
        tenantId,
        salesOrderId,
        status: Not(SalesInvoiceStatus.CANCELLED),
      },
    });
    if (existing) {
      throw new BadRequestException(
        'Sales order already has an active sales invoice',
      );
    }
  }

  private async assertNoOpenPurchaseInvoice(
    tenantId: string,
    purchaseOrderId: string,
  ): Promise<void> {
    const existing = await this.purchaseInvoices.findOne({
      where: {
        tenantId,
        purchaseOrderId,
        status: Not(PurchaseInvoiceStatus.CANCELLED),
      },
    });
    if (existing) {
      throw new BadRequestException(
        'Purchase order already has an active purchase invoice',
      );
    }
  }

  private sumSalesShippedAmount(lines: SalesOrderLineEntity[]): number {
    return lines.reduce(
      (sum, line) => sum + Number(line.shippedQuantity) * Number(line.unitPrice),
      0,
    );
  }

  private sumPurchaseReceivedAmount(lines: PurchaseOrderLineEntity[]): number {
    return lines.reduce(
      (sum, line) => sum + Number(line.receivedQuantity) * Number(line.unitPrice),
      0,
    );
  }

  private applySalesInvoicePaidStatus(row: SalesInvoiceEntity): void {
    const total = Number(row.totalAmount);
    const paid = Number(row.paidAmount);
    if (paid + 1e-9 >= total) {
      row.status = SalesInvoiceStatus.PAID;
    } else if (paid > 0) {
      row.status = SalesInvoiceStatus.PARTIALLY_PAID;
    } else {
      row.status = SalesInvoiceStatus.ISSUED;
    }
  }

  private applyPurchaseInvoicePaidStatus(row: PurchaseInvoiceEntity): void {
    const total = Number(row.totalAmount);
    const paid = Number(row.paidAmount);
    if (paid + 1e-9 >= total) {
      row.status = PurchaseInvoiceStatus.PAID;
    } else if (paid > 0) {
      row.status = PurchaseInvoiceStatus.PARTIALLY_PAID;
    } else {
      row.status = PurchaseInvoiceStatus.ISSUED;
    }
  }

  private normalizeNotes(value?: string | null): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    if (trimmed.length > 500) {
      throw new BadRequestException('Notes must be at most 500 characters');
    }
    return trimmed;
  }

  private async toSalesInvoiceDto(
    row: SalesInvoiceEntity,
    payments?: SalesPaymentEntity[],
  ): Promise<SalesInvoiceDto> {
    const resolved =
      payments ??
      (await this.salesPayments.find({
        where: { salesInvoiceId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      salesOrderId: row.salesOrderId,
      status: row.status,
      totalAmount: Number(row.totalAmount),
      paidAmount: Number(row.paidAmount),
      notes: row.notes ?? null,
      issuedAt: row.issuedAt?.toISOString() ?? null,
      payments: resolved.map((payment) => this.toSalesPaymentDto(payment)),
    };
  }

  private toSalesPaymentDto(row: SalesPaymentEntity): SalesPaymentDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      salesInvoiceId: row.salesInvoiceId,
      amount: Number(row.amount),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
    };
  }

  private async toPurchaseInvoiceDto(
    row: PurchaseInvoiceEntity,
    payments?: PurchasePaymentEntity[],
  ): Promise<PurchaseInvoiceDto> {
    const resolved =
      payments ??
      (await this.purchasePayments.find({
        where: { purchaseInvoiceId: row.id, tenantId: row.tenantId },
        order: { paidAt: 'ASC' },
      }));
    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      vendorId: row.vendorId,
      purchaseOrderId: row.purchaseOrderId,
      status: row.status,
      totalAmount: Number(row.totalAmount),
      paidAmount: Number(row.paidAmount),
      notes: row.notes ?? null,
      issuedAt: row.issuedAt?.toISOString() ?? null,
      payments: resolved.map((payment) => this.toPurchasePaymentDto(payment)),
    };
  }

  private toPurchasePaymentDto(row: PurchasePaymentEntity): PurchasePaymentDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      purchaseInvoiceId: row.purchaseInvoiceId,
      amount: Number(row.amount),
      paidAt: row.paidAt.toISOString(),
      notes: row.notes ?? null,
    };
  }
}
