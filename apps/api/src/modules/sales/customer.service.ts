import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  SalesOrderStatus,
} from '@silky/common';
import type {
  CreateCustomerRequest,
  CustomerDto,
  ListMasterQuery,
  Paginated,
  UpdateCustomerRequest,
} from '@silky/contracts';
import {
  CustomerEntity,
  PriceListEntity,
  SalesOrderEntity,
} from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';

@Injectable()
export class CustomerService {
  constructor(
    @InjectRepository(CustomerEntity)
    private readonly customers: Repository<CustomerEntity>,
    @InjectRepository(PriceListEntity)
    private readonly priceLists: Repository<PriceListEntity>,
    @InjectRepository(SalesOrderEntity)
    private readonly salesOrders: Repository<SalesOrderEntity>,
  ) {}

  private readonly referenceCache = createReferenceCache();

  async listCustomers(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<Paginated<CustomerDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const deletedOnly = Boolean(query.deletedOnly);
    return this.referenceCache.getOrLoad(
      `customers:${tenantId}:${deletedOnly ? 'deleted' : 'active'}:p${page}:s${pageSize}`,
      async () => {
        const [rows, total] = await this.customers.findAndCount({
          where: deletedOnly
            ? { tenantId, deletedAt: Not(IsNull()) }
            : { tenantId },
          withDeleted: deletedOnly,
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        return {
          items: rows.map((row) => this.toCustomerDto(row)),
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

  async getCustomer(tenantId: string, customerId: string): Promise<CustomerDto> {
    const row = await this.customers.findOne({ where: { id: customerId, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.customer.notFound');
    }
    return this.toCustomerDto(row);
  }

  async createCustomer(
    tenantId: string,
    input: CreateCustomerRequest,
  ): Promise<CustomerDto> {
    const code = input.code.trim();
    await this.assertUniqueCustomerCode(tenantId, code);
    const contact = this.normalizePartnerContact(input);
    const priceListId = await this.normalizeCustomerPriceListId(
      tenantId,
      input.priceListId,
    );
    const creditLimit = this.normalizeCreditLimit(input.creditLimit);
    const paymentTermsDays = this.normalizePaymentTermsDays(
      input.paymentTermsDays,
    );
    const saved = await this.customers.save(
      this.customers.create({
        tenantId,
        code,
        name: input.name.trim(),
        ...contact,
        priceListId,
        creditLimit,
        paymentTermsDays,
      }),
    );
    this.referenceCache.deletePrefix(`customers:${tenantId}:`);
    return this.toCustomerDto(saved);
  }

  async updateCustomer(
    tenantId: string,
    customerId: string,
    input: UpdateCustomerRequest,
  ): Promise<CustomerDto> {
    const row = await this.customers.findOne({ where: { id: customerId, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.customer.notFound');
    }
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.contactName === undefined &&
      input.contactPhone === undefined &&
      input.contactEmail === undefined &&
      input.address === undefined &&
      input.priceListId === undefined &&
      input.creditLimit === undefined &&
      input.paymentTermsDays === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      await this.assertUniqueCustomerCode(tenantId, code, customerId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = input.name.trim();
    }
    if (input.contactName !== undefined) {
      row.contactName = this.normalizeOptionalText(input.contactName, 120);
    }
    if (input.contactPhone !== undefined) {
      row.contactPhone = this.normalizeOptionalText(input.contactPhone, 64);
    }
    if (input.contactEmail !== undefined) {
      row.contactEmail = this.normalizeOptionalText(input.contactEmail, 320);
    }
    if (input.address !== undefined) {
      row.address = this.normalizeOptionalText(input.address, 500);
    }
    if (input.priceListId !== undefined) {
      row.priceListId = await this.normalizeCustomerPriceListId(
        tenantId,
        input.priceListId,
      );
    }
    if (input.creditLimit !== undefined) {
      row.creditLimit = this.normalizeCreditLimit(input.creditLimit);
    }
    if (input.paymentTermsDays !== undefined) {
      row.paymentTermsDays = this.normalizePaymentTermsDays(
        input.paymentTermsDays,
      );
    }
    const saved = await this.customers.save(row);
    this.referenceCache.deletePrefix(`customers:${tenantId}:`);
    return this.toCustomerDto(saved);
  }

  async deleteCustomer(tenantId: string, customerId: string): Promise<void> {
    const row = await this.customers.findOne({ where: { id: customerId, tenantId } });
    if (!row) {
      throw new NotFoundException('sales.customer.notFound');
    }

    const openStatuses = [
      SalesOrderStatus.DRAFT,
      SalesOrderStatus.CONFIRMED,
      SalesOrderStatus.PARTIALLY_SHIPPED,
    ];
    const openOrders = await this.salesOrders
      .createQueryBuilder('so')
      .where('so.tenantId = :tenantId', { tenantId })
      .andWhere('so.customerId = :customerId', { customerId })
      .andWhere('so.status IN (:...statuses)', { statuses: openStatuses })
      .getCount();
    if (openOrders > 0) {
      throw new BadRequestException('sales.customer.cannotDeleteWithOpenOrders');
    }

    await this.customers.softRemove(row);
    this.referenceCache.deletePrefix(`customers:${tenantId}:`);
  }

  async restoreCustomer(tenantId: string, customerId: string): Promise<CustomerDto> {
    const row = await this.customers.findOne({
      where: { id: customerId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('sales.customer.notFound');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('sales.customer.notDeleted');
    }
    await this.customers.recover(row);
    this.referenceCache.deletePrefix(`customers:${tenantId}:`);
    return this.toCustomerDto(row);
  }

  private async assertUniqueCustomerCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.customers.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException({
        message: 'sales.customer.codeExists',
        args: { code },
      });
    }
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

  private normalizePartnerContact(input: {
    contactName?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    address?: string | null;
  }): {
    contactName: string | null;
    contactPhone: string | null;
    contactEmail: string | null;
    address: string | null;
  } {
    return {
      contactName: this.normalizeOptionalText(input.contactName, 120),
      contactPhone: this.normalizeOptionalText(input.contactPhone, 64),
      contactEmail: this.normalizeOptionalText(input.contactEmail, 320),
      address: this.normalizeOptionalText(input.address, 500),
    };
  }

  private toCustomerDto(row: CustomerEntity): CustomerDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      contactName: row.contactName ?? null,
      contactPhone: row.contactPhone ?? null,
      contactEmail: row.contactEmail ?? null,
      address: row.address ?? null,
      priceListId: row.priceListId ?? null,
      creditLimit:
        row.creditLimit == null || row.creditLimit === ''
          ? null
          : Number(row.creditLimit),
      paymentTermsDays:
        row.paymentTermsDays == null ? null : Number(row.paymentTermsDays),
    };
  }

  private normalizeCreditLimit(value: number | null | undefined): string | null {
    if (value === undefined || value === null) {
      return null;
    }
    if (!Number.isFinite(value) || value < 0) {
      throw new BadRequestException('sales.customer.creditLimitNonNegative');
    }
    return String(value);
  }

  private normalizePaymentTermsDays(
    value: number | null | undefined,
  ): number | null {
    if (value === undefined || value === null) {
      return null;
    }
    const n = Math.trunc(Number(value));
    if (!Number.isFinite(n) || n < 0) {
      throw new BadRequestException('sales.customer.paymentTermsDaysInvalid');
    }
    return n;
  }

  private async normalizeCustomerPriceListId(
    tenantId: string,
    priceListId: string | null | undefined,
  ): Promise<string | null> {
    if (priceListId === undefined || priceListId === null || priceListId === '') {
      return null;
    }
    const list = await this.priceLists.findOne({
      where: { id: priceListId, tenantId },
    });
    if (!list) {
      throw new NotFoundException('sales.priceList.notFound');
    }
    if (!list.isActive) {
      throw new BadRequestException('sales.priceList.inactive');
    }
    return list.id;
  }
}
