import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesOrderStatus,
  SalesQuoteStatus,
} from '@silky/common';
import type {
  ConvertSalesQuoteResult,
  CreateSalesQuoteRequest,
  ListSalesQuotesQuery,
  PageMeta,
  SalesQuoteDto,
  UpdateSalesQuoteRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  SalesOrderEntity,
  SalesOrderLineEntity,
  SalesQuoteEntity,
  SalesQuoteLineEntity,
} from '@silky/database';
import { nextDocumentNumber } from '../../common/document-number.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PriceListService } from './price-list.service.js';
import { SalesOrderService } from './sales-order.service.js';

@Injectable()
export class SalesQuoteService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly inventoryService: InventoryService,
    private readonly priceListService: PriceListService,
    private readonly salesOrderService: SalesOrderService,
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(SalesQuoteEntity)
    private readonly salesQuotes: Repository<SalesQuoteEntity>,
    @InjectRepository(SalesQuoteLineEntity)
    private readonly salesQuoteLines: Repository<SalesQuoteLineEntity>,
  ) {}

  async listSalesQuotes(
    tenantId: string,
    query: ListSalesQuotesQuery = {},
  ): Promise<{ items: SalesQuoteDto[]; meta: PageMeta }> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );

    const qb = this.salesQuotes
      .createQueryBuilder('sq')
      .where('sq.tenantId = :tenantId', { tenantId });

    if (query.status) {
      if (!Object.values(SalesQuoteStatus).includes(query.status)) {
        throw new BadRequestException({
          message: 'sales.invalidStatus',
          args: { status: query.status },
        });
      }
      qb.andWhere('sq.status = :status', { status: query.status });
    }

    const number = query.number?.trim();
    if (number) {
      qb.andWhere('LOWER(sq.number) LIKE :number', {
        number: `%${number.toLowerCase()}%`,
      });
    }

    if (query.customerId) {
      qb.andWhere('sq.customerId = :customerId', { customerId: query.customerId });
    }

    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidFromDatetime',
          args: { from: query.from },
        });
      }
      qb.andWhere('sq.createdAt >= :from', { from });
    }

    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) {
        throw new BadRequestException({
          message: 'inventory.query.invalidToDatetime',
          args: { to: query.to },
        });
      }
      qb.andWhere('sq.createdAt <= :to', { to });
    }

    qb.orderBy('sq.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);

    const [rows, total] = await qb.getManyAndCount();
    const quoteIds = rows.map((row) => row.id);
    const allLines =
      quoteIds.length === 0
        ? []
        : await this.salesQuoteLines.find({
            where: { tenantId, salesQuoteId: In(quoteIds) },
          });
    const linesByQuoteId = new Map<string, typeof allLines>();
    for (const line of allLines) {
      const bucket = linesByQuoteId.get(line.salesQuoteId);
      if (bucket) {
        bucket.push(line);
      } else {
        linesByQuoteId.set(line.salesQuoteId, [line]);
      }
    }
    const items = await Promise.all(
      rows.map((row) =>
        this.toSalesQuoteDto(row, linesByQuoteId.get(row.id) ?? []),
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

  async getSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('sales.quote.notFound');
    }
    return this.toSalesQuoteDto(quote);
  }

  async createSalesQuote(
    tenantId: string,
    input: CreateSalesQuoteRequest,
  ): Promise<SalesQuoteDto> {
    const customer = await this.customers.findOne({
      where: { id: input.customerId, tenantId },
    });
    if (!customer) {
      throw new NotFoundException('sales.customer.notFound');
    }
    for (const line of input.lines ?? []) {
      await this.inventoryService.assertItem(tenantId, line.itemId, {
        requireActive: true,
      });
    }
    const pricedLines = await this.priceListService.resolvePricedLines(
      tenantId,
      input.customerId,
      input.lines ?? [],
      'quote',
    );

    return this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const lines = manager.getRepository(SalesQuoteLineEntity);

      const quote = await quotes.save(
        quotes.create({
          tenantId,
          number: nextDocumentNumber('QT'),
          customerId: input.customerId,
          status: SalesQuoteStatus.DRAFT,
          notes: this.normalizeOptionalText(input.notes, 500),
          validUntil: this.parseOptionalDate(input.validUntil),
          salesOrderId: null,
          sentAt: null,
          acceptedAt: null,
        }),
      );

      await lines.save(
        pricedLines.map((line) =>
          lines.create({
            tenantId,
            salesQuoteId: quote.id,
            itemId: line.itemId,
            quantity: String(line.quantity),
            unitPrice: String(line.unitPrice),
          }),
        ),
      );

      return this.toSalesQuoteDto(
        quote,
        await lines.find({ where: { salesQuoteId: quote.id, tenantId } }),
      );
    });
  }

  async updateSalesQuote(
    tenantId: string,
    quoteId: string,
    input: UpdateSalesQuoteRequest,
  ): Promise<SalesQuoteDto> {
    if (
      input.customerId === undefined &&
      input.notes === undefined &&
      input.validUntil === undefined &&
      input.lines === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    return this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const linesRepo = manager.getRepository(SalesQuoteLineEntity);

      const quote = await quotes.findOne({ where: { id: quoteId, tenantId } });
      if (!quote) {
        throw new NotFoundException('sales.quote.notFound');
      }
      if (quote.status !== SalesQuoteStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.quote.cannotUpdateStatus',
          args: { status: quote.status },
        });
      }

      if (input.customerId !== undefined) {
        const customer = await this.customers.findOne({
          where: { id: input.customerId, tenantId },
        });
        if (!customer) {
          throw new NotFoundException('sales.customer.notFound');
        }
        quote.customerId = input.customerId;
      }
      if (input.notes !== undefined) {
        quote.notes = this.normalizeOptionalText(input.notes, 500);
      }
      if (input.validUntil !== undefined) {
        quote.validUntil =
          input.validUntil === null ? null : this.parseOptionalDate(input.validUntil);
      }
      await quotes.save(quote);

      if (input.lines !== undefined) {
        for (const line of input.lines) {
          await this.inventoryService.assertItem(tenantId, line.itemId, {
            requireActive: true,
          });
        }
        const pricedLines = await this.priceListService.resolvePricedLines(
          tenantId,
          quote.customerId,
          input.lines,
          'quote',
        );
        await linesRepo.delete({ salesQuoteId: quote.id, tenantId });
        await linesRepo.save(
          pricedLines.map((line) =>
            linesRepo.create({
              tenantId,
              salesQuoteId: quote.id,
              itemId: line.itemId,
              quantity: String(line.quantity),
              unitPrice: String(line.unitPrice),
            }),
          ),
        );
      }

      return this.toSalesQuoteDto(
        quote,
        await linesRepo.find({ where: { salesQuoteId: quote.id, tenantId } }),
      );
    });
  }

  async deleteSalesQuote(tenantId: string, quoteId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const lines = manager.getRepository(SalesQuoteLineEntity);
      const quote = await quotes.findOne({ where: { id: quoteId, tenantId } });
      if (!quote) {
        throw new NotFoundException('sales.quote.notFound');
      }
      if (quote.status !== SalesQuoteStatus.DRAFT) {
        throw new BadRequestException({
          message: 'sales.quote.cannotDeleteStatus',
          args: { status: quote.status },
        });
      }
      await lines.delete({ salesQuoteId: quote.id, tenantId });
      await quotes.remove(quote);
    });
  }

  async sendSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('sales.quote.notFound');
    }
    if (quote.status !== SalesQuoteStatus.DRAFT) {
      throw new BadRequestException({
        message: 'sales.quote.cannotSendStatus',
        args: { status: quote.status },
      });
    }
    quote.status = SalesQuoteStatus.SENT;
    quote.sentAt = new Date();
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async acceptSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('sales.quote.notFound');
    }
    if (quote.status !== SalesQuoteStatus.SENT) {
      throw new BadRequestException({
        message: 'sales.quote.cannotAcceptStatus',
        args: { status: quote.status },
      });
    }
    quote.status = SalesQuoteStatus.ACCEPTED;
    quote.acceptedAt = new Date();
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async rejectSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('sales.quote.notFound');
    }
    if (quote.status !== SalesQuoteStatus.SENT) {
      throw new BadRequestException({
        message: 'sales.quote.cannotRejectStatus',
        args: { status: quote.status },
      });
    }
    quote.status = SalesQuoteStatus.REJECTED;
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async cancelSalesQuote(tenantId: string, quoteId: string): Promise<SalesQuoteDto> {
    const quote = await this.salesQuotes.findOne({ where: { id: quoteId, tenantId } });
    if (!quote) {
      throw new NotFoundException('sales.quote.notFound');
    }
    if (
      quote.status !== SalesQuoteStatus.DRAFT &&
      quote.status !== SalesQuoteStatus.SENT
    ) {
      throw new BadRequestException({
        message: 'sales.quote.cannotCancelStatus',
        args: { status: quote.status },
      });
    }
    quote.status = SalesQuoteStatus.CANCELLED;
    await this.salesQuotes.save(quote);
    return this.toSalesQuoteDto(quote);
  }

  async convertSalesQuote(
    tenantId: string,
    quoteId: string,
  ): Promise<ConvertSalesQuoteResult> {
    return this.dataSource.transaction(async (manager) => {
      const quotes = manager.getRepository(SalesQuoteEntity);
      const quoteLines = manager.getRepository(SalesQuoteLineEntity);
      const orders = manager.getRepository(SalesOrderEntity);
      const orderLines = manager.getRepository(SalesOrderLineEntity);

      const quote = await quotes.findOne({ where: { id: quoteId, tenantId } });
      if (!quote) {
        throw new NotFoundException('sales.quote.notFound');
      }
      if (quote.status !== SalesQuoteStatus.ACCEPTED) {
        throw new BadRequestException({
          message: 'sales.quote.cannotConvertStatus',
          args: { status: quote.status },
        });
      }
      if (quote.salesOrderId) {
        throw new BadRequestException('sales.quote.alreadyConverted');
      }

      const lines = await quoteLines.find({
        where: { salesQuoteId: quote.id, tenantId },
      });
      if (!lines.length) {
        throw new BadRequestException('sales.quote.hasNoLines');
      }
      for (const line of lines) {
        await this.inventoryService.assertItem(tenantId, line.itemId, {
          requireActive: true,
        });
      }

      const order = await orders.save(
        orders.create({
          tenantId,
          number: nextDocumentNumber('SO'),
          customerId: quote.customerId,
          warehouseId: null,
          status: SalesOrderStatus.DRAFT,
          orderedAt: null,
        }),
      );

      await orderLines.save(
        lines.map((line) =>
          orderLines.create({
            tenantId,
            salesOrderId: order.id,
            itemId: line.itemId,
            quantity: line.quantity,
            shippedQuantity: '0',
            unitPrice: line.unitPrice,
          }),
        ),
      );

      quote.salesOrderId = order.id;
      await quotes.save(quote);

      const salesOrder = await this.salesOrderService.toSalesOrderDto(
        order,
        await orderLines.find({ where: { salesOrderId: order.id, tenantId } }),
      );
      const quoteDto = await this.toSalesQuoteDto(quote, lines);
      return { quote: quoteDto, salesOrder };
    });
  }

  private parseOptionalDate(value?: string | null): Date | null {
    if (value == null || value === '') {
      return null;
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException({
        message: 'sales.quote.invalidDatetime',
        args: { value },
      });
    }
    return date;
  }

  private async toSalesQuoteDto(
    row: SalesQuoteEntity,
    lines?: SalesQuoteLineEntity[],
  ): Promise<SalesQuoteDto> {
    const resolvedLines =
      lines ??
      (await this.salesQuoteLines.find({
        where: { salesQuoteId: row.id, tenantId: row.tenantId },
      }));

    return {
      id: row.id,
      tenantId: row.tenantId,
      number: row.number,
      customerId: row.customerId,
      status: row.status,
      notes: row.notes ?? null,
      validUntil: row.validUntil?.toISOString() ?? null,
      salesOrderId: row.salesOrderId ?? null,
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
      throw new BadRequestException({
        message: 'sales.textTooLong',
        args: { maxLen },
      });
    }
    return trimmed;
  }

}
