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
  PurchaseOrderStatus,
} from '@silky/common';
import type {
  CreateVendorRequest,
  ListMasterQuery,
  Paginated,
  UpdateVendorRequest,
  VendorDto,
} from '@silky/contracts';
import { PurchaseOrderEntity, VendorEntity } from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';

@Injectable()
export class VendorService {
  constructor(
    @InjectRepository(VendorEntity)
    private readonly vendors: Repository<VendorEntity>,
    @InjectRepository(PurchaseOrderEntity)
    private readonly purchaseOrders: Repository<PurchaseOrderEntity>,
  ) {}

  private readonly referenceCache = createReferenceCache();

  async listVendors(
    tenantId: string,
    query: ListMasterQuery = {},
  ): Promise<Paginated<VendorDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    const deletedOnly = Boolean(query.deletedOnly);
    return this.referenceCache.getOrLoad(
      `vendors:${tenantId}:${deletedOnly ? 'deleted' : 'active'}:p${page}:s${pageSize}`,
      async () => {
        const [rows, total] = await this.vendors.findAndCount({
          where: deletedOnly
            ? { tenantId, deletedAt: Not(IsNull()) }
            : { tenantId },
          withDeleted: deletedOnly,
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        return {
          items: rows.map((row) => this.toVendorDto(row)),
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

  async getVendor(tenantId: string, vendorId: string): Promise<VendorDto> {
    const row = await this.vendors.findOne({ where: { id: vendorId, tenantId } });
    if (!row) {
      throw new NotFoundException('purchase.vendor.notFound');
    }
    return this.toVendorDto(row);
  }

  async createVendor(tenantId: string, input: CreateVendorRequest): Promise<VendorDto> {
    const code = input.code.trim();
    await this.assertUniqueVendorCode(tenantId, code);
    const contact = this.normalizePartnerContact(input);
    const paymentTermsDays = this.normalizePaymentTermsDays(
      input.paymentTermsDays,
    );
    const saved = await this.vendors.save(
      this.vendors.create({
        tenantId,
        code,
        name: input.name.trim(),
        ...contact,
        paymentTermsDays,
      }),
    );
    this.referenceCache.deletePrefix(`vendors:${tenantId}:`);
    return this.toVendorDto(saved);
  }

  async updateVendor(
    tenantId: string,
    vendorId: string,
    input: UpdateVendorRequest,
  ): Promise<VendorDto> {
    const row = await this.vendors.findOne({ where: { id: vendorId, tenantId } });
    if (!row) {
      throw new NotFoundException('purchase.vendor.notFound');
    }
    if (
      input.code === undefined &&
      input.name === undefined &&
      input.contactName === undefined &&
      input.contactPhone === undefined &&
      input.contactEmail === undefined &&
      input.address === undefined &&
      input.paymentTermsDays === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }
    if (input.code !== undefined) {
      const code = input.code.trim();
      await this.assertUniqueVendorCode(tenantId, code, vendorId);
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
    if (input.paymentTermsDays !== undefined) {
      row.paymentTermsDays = this.normalizePaymentTermsDays(
        input.paymentTermsDays,
      );
    }
    const saved = await this.vendors.save(row);
    this.referenceCache.deletePrefix(`vendors:${tenantId}:`);
    return this.toVendorDto(saved);
  }

  async deleteVendor(tenantId: string, vendorId: string): Promise<void> {
    const row = await this.vendors.findOne({ where: { id: vendorId, tenantId } });
    if (!row) {
      throw new NotFoundException('purchase.vendor.notFound');
    }

    const openStatuses = [
      PurchaseOrderStatus.DRAFT,
      PurchaseOrderStatus.SUBMITTED,
      PurchaseOrderStatus.PARTIALLY_RECEIVED,
    ];
    const openOrders = await this.purchaseOrders
      .createQueryBuilder('po')
      .where('po.tenantId = :tenantId', { tenantId })
      .andWhere('po.vendorId = :vendorId', { vendorId })
      .andWhere('po.status IN (:...statuses)', { statuses: openStatuses })
      .getCount();
    if (openOrders > 0) {
      throw new BadRequestException('purchase.vendor.cannotDeleteWithOpenOrders');
    }

    await this.vendors.softRemove(row);
    this.referenceCache.deletePrefix(`vendors:${tenantId}:`);
  }

  async restoreVendor(tenantId: string, vendorId: string): Promise<VendorDto> {
    const row = await this.vendors.findOne({
      where: { id: vendorId, tenantId },
      withDeleted: true,
    });
    if (!row) {
      throw new NotFoundException('purchase.vendor.notFound');
    }
    if (!row.deletedAt) {
      throw new BadRequestException('purchase.vendor.notDeleted');
    }
    await this.vendors.recover(row);
    this.referenceCache.deletePrefix(`vendors:${tenantId}:`);
    return this.toVendorDto(row);
  }

  private async assertUniqueVendorCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.vendors.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
      withDeleted: true,
    });
    if (existing) {
      throw new BadRequestException({ message: 'purchase.vendor.codeExists', args: { code } });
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
      throw new BadRequestException({ message: 'purchase.textTooLong', args: { maxLen } });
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

  private toVendorDto(row: VendorEntity): VendorDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      contactName: row.contactName ?? null,
      contactPhone: row.contactPhone ?? null,
      contactEmail: row.contactEmail ?? null,
      address: row.address ?? null,
      paymentTermsDays:
        row.paymentTermsDays == null ? null : Number(row.paymentTermsDays),
    };
  }

  private normalizePaymentTermsDays(
    value: number | null | undefined,
  ): number | null {
    if (value === undefined || value === null) {
      return null;
    }
    const n = Math.trunc(Number(value));
    if (!Number.isFinite(n) || n < 0) {
      throw new BadRequestException('purchase.vendor.paymentTermsDaysInvalid');
    }
    return n;
  }
}
