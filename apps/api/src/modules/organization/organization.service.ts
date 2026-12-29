import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import type {
  CreateOrganizationRequest,
  OrganizationDto,
  OrganizationType,
  TenantDto,
  UpdateOrganizationRequest,
  UpdateTenantRequest,
} from '@silky/contracts';
import { GlJournalStatus } from '@silky/common';
import {
  GlJournalEntity,
  OrganizationEntity,
  PurchaseDebitNoteEntity,
  PurchaseInvoiceEntity,
  SalesCreditNoteEntity,
  SalesInvoiceEntity,
  TenantEntity,
  UserEntity,
} from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';
import { assertValidCurrency } from '../finance/gl/fx.util.js';

const ORGANIZATION_TYPES = new Set<OrganizationType>(['ORGANIZATION', 'DEPARTMENT']);

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException({
      message: 'common.fieldRequired',
      args: { field },
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException({
      message: 'common.fieldRequired',
      args: { field },
    });
  }
  return trimmed;
}

@Injectable()
export class OrganizationService {
  constructor(
    @InjectRepository(TenantEntity)
    private readonly tenants: Repository<TenantEntity>,
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(GlJournalEntity)
    private readonly journals: Repository<GlJournalEntity>,
    @InjectRepository(SalesInvoiceEntity)
    private readonly salesInvoices: Repository<SalesInvoiceEntity>,
    @InjectRepository(PurchaseInvoiceEntity)
    private readonly purchaseInvoices: Repository<PurchaseInvoiceEntity>,
    @InjectRepository(SalesCreditNoteEntity)
    private readonly salesCreditNotes: Repository<SalesCreditNoteEntity>,
    @InjectRepository(PurchaseDebitNoteEntity)
    private readonly purchaseDebitNotes: Repository<PurchaseDebitNoteEntity>,
  ) {}

  private readonly referenceCache = createReferenceCache();

  async listTenants(): Promise<TenantDto[]> {
    const rows = await this.tenants.find();
    return rows.map((row) => this.toTenantDto(row));
  }

  async updateCurrentTenant(tenantId: string, input: UpdateTenantRequest): Promise<TenantDto> {
    const tenant = await this.tenants.findOne({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('org.tenantNotFound');
    }
    let nextCurrency: string;
    try {
      nextCurrency = assertValidCurrency(input.baseCurrency);
    } catch (err) {
      if (err instanceof Error) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
    const current = assertValidCurrency(tenant.baseCurrency || 'CNY');
    let dirty = false;
    if (nextCurrency !== current) {
      if (await this.hasForeignCurrencyDocs(tenantId, current)) {
        throw new BadRequestException('org.baseCurrency.blockedByForeignDocs');
      }
      if (await this.hasPostedJournals(tenantId)) {
        throw new BadRequestException('org.baseCurrency.blockedByPostedJournals');
      }
      tenant.baseCurrency = nextCurrency;
      dirty = true;
    }
    if (input.apMatchQtyTolerancePct !== undefined) {
      const qty = Number(input.apMatchQtyTolerancePct);
      if (!Number.isFinite(qty) || qty < 0) {
        throw new BadRequestException({
          message: 'purchase.invoice.toleranceInvalid',
          args: { field: 'apMatchQtyTolerancePct' },
        });
      }
      tenant.apMatchQtyTolerancePct = String(qty);
      dirty = true;
    }
    if (input.apMatchPriceTolerancePct !== undefined) {
      const price = Number(input.apMatchPriceTolerancePct);
      if (!Number.isFinite(price) || price < 0) {
        throw new BadRequestException({
          message: 'purchase.invoice.toleranceInvalid',
          args: { field: 'apMatchPriceTolerancePct' },
        });
      }
      tenant.apMatchPriceTolerancePct = String(price);
      dirty = true;
    }
    if (input.cnDnRequireSameSource !== undefined) {
      tenant.cnDnRequireSameSource = Boolean(input.cnDnRequireSameSource);
      dirty = true;
    }
    if (!dirty) {
      return this.toTenantDto(tenant);
    }
    const saved = await this.tenants.save(tenant);
    return this.toTenantDto(saved);
  }

  private toTenantDto(row: TenantEntity): TenantDto {
    return {
      id: row.id,
      name: row.name,
      slug: row.slug,
      baseCurrency: row.baseCurrency || 'CNY',
      apMatchQtyTolerancePct: Number(row.apMatchQtyTolerancePct ?? 0),
      apMatchPriceTolerancePct: Number(row.apMatchPriceTolerancePct ?? 2),
      cnDnRequireSameSource: Boolean(row.cnDnRequireSameSource),
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** True when any AR/AP doc uses a currency other than the current base. */
  private async hasForeignCurrencyDocs(tenantId: string, baseCurrency: string): Promise<boolean> {
    const repos = [
      this.salesInvoices,
      this.purchaseInvoices,
      this.salesCreditNotes,
      this.purchaseDebitNotes,
    ];
    for (const repo of repos) {
      const count = await repo
        .createQueryBuilder('doc')
        .where('doc.tenantId = :tenantId', { tenantId })
        .andWhere('UPPER(doc.currency) <> :base', { base: baseCurrency })
        .getCount();
      if (count > 0) {
        return true;
      }
    }
    return false;
  }

  private async hasPostedJournals(tenantId: string): Promise<boolean> {
    const count = await this.journals.count({
      where: { tenantId, status: GlJournalStatus.POSTED },
    });
    return count > 0;
  }

  async listOrganizations(tenantId: string, type?: OrganizationType): Promise<OrganizationDto[]> {
    const where = type && ORGANIZATION_TYPES.has(type) ? { tenantId, type } : { tenantId };
    const key = `organizations:${tenantId}:${type && ORGANIZATION_TYPES.has(type) ? type : 'all'}`;
    return this.referenceCache.getOrLoad(key, async () => {
      const rows = await this.organizations.find({ where });
      return rows.map((row) => this.toDto(row));
    });
  }

  async createOrganization(
    tenantId: string,
    input: CreateOrganizationRequest,
  ): Promise<OrganizationDto> {
    const code = requireTrimmed(input.code, 'code');
    const name = requireTrimmed(input.name, 'name');
    await this.assertUniqueCode(tenantId, code);
    const type = this.normalizeType(input.type ?? 'ORGANIZATION');
    const parentId = input.parentId ?? null;
    this.assertDepartmentHasParent(type, parentId);
    if (parentId) {
      await this.assertParentInTenant(tenantId, parentId);
    }

    const entity = this.organizations.create({
      tenantId,
      name,
      code,
      type,
      parentId,
    });
    const saved = await this.organizations.save(entity);
    this.referenceCache.deletePrefix(`organizations:${tenantId}:`);
    return this.toDto(saved);
  }

  async updateOrganization(
    tenantId: string,
    orgId: string,
    input: UpdateOrganizationRequest,
  ): Promise<OrganizationDto> {
    if (
      input.name === undefined &&
      input.code === undefined &&
      input.parentId === undefined &&
      input.type === undefined
    ) {
      throw new BadRequestException('common.atLeastOneField');
    }

    const row = await this.organizations.findOne({ where: { id: orgId, tenantId } });
    if (!row) {
      throw new NotFoundException('org.notFound');
    }

    if (input.code !== undefined) {
      const code = requireTrimmed(input.code, 'code');
      await this.assertUniqueCode(tenantId, code, orgId);
      row.code = code;
    }
    if (input.name !== undefined) {
      row.name = requireTrimmed(input.name, 'name');
    }
    if (input.type !== undefined) {
      row.type = this.normalizeType(input.type);
    }
    if (input.parentId !== undefined) {
      if (input.parentId === orgId) {
        throw new BadRequestException('org.cannotBeOwnParent');
      }
      if (input.parentId) {
        await this.assertParentInTenant(tenantId, input.parentId);
        await this.assertNotDescendant(tenantId, orgId, input.parentId);
      }
      row.parentId = input.parentId;
    }

    this.assertDepartmentHasParent(this.asType(row.type), row.parentId);

    const saved = await this.organizations.save(row);
    this.referenceCache.deletePrefix(`organizations:${tenantId}:`);
    return this.toDto(saved);
  }

  async deleteOrganization(tenantId: string, orgId: string): Promise<void> {
    const row = await this.organizations.findOne({ where: { id: orgId, tenantId } });
    if (!row) {
      throw new NotFoundException('org.notFound');
    }

    const childCount = await this.organizations.count({
      where: { tenantId, parentId: orgId },
    });
    if (childCount > 0) {
      throw new BadRequestException('org.cannotDeleteWithChildren');
    }

    const userCount = await this.users.count({
      where: { tenantId, organizationId: orgId },
    });
    if (userCount > 0) {
      throw new BadRequestException('org.cannotDeleteWithUsers');
    }

    await this.organizations.remove(row);
    this.referenceCache.deletePrefix(`organizations:${tenantId}:`);
  }

  private normalizeType(type: string): OrganizationType {
    if (!ORGANIZATION_TYPES.has(type as OrganizationType)) {
      throw new BadRequestException('org.invalidType');
    }
    return type as OrganizationType;
  }

  private asType(type: string): OrganizationType {
    return ORGANIZATION_TYPES.has(type as OrganizationType)
      ? (type as OrganizationType)
      : 'ORGANIZATION';
  }

  private assertDepartmentHasParent(type: OrganizationType, parentId: string | null): void {
    if (type === 'DEPARTMENT' && !parentId) {
      throw new BadRequestException('org.departmentRequiresParent');
    }
  }

  private async assertUniqueCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.organizations.findOne({
      where: excludeId ? { tenantId, code, id: Not(excludeId) } : { tenantId, code },
    });
    if (existing) {
      throw new BadRequestException({
        message: 'org.codeExists',
        args: { code },
      });
    }
  }

  private async assertParentInTenant(tenantId: string, parentId: string): Promise<void> {
    const parent = await this.organizations.findOne({
      where: { id: parentId, tenantId },
    });
    if (!parent) {
      throw new BadRequestException('org.parentNotFound');
    }
  }

  /** Reject cycles: newParentId must not be orgId or a descendant of orgId. */
  private async assertNotDescendant(
    tenantId: string,
    orgId: string,
    newParentId: string,
  ): Promise<void> {
    const rows = await this.organizations.find({ where: { tenantId } });
    const childrenByParent = new Map<string | null, string[]>();
    for (const row of rows) {
      const key = row.parentId ?? null;
      const list = childrenByParent.get(key) ?? [];
      list.push(row.id);
      childrenByParent.set(key, list);
    }

    const stack = [...(childrenByParent.get(orgId) ?? [])];
    const descendants = new Set<string>();
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (descendants.has(current)) continue;
      descendants.add(current);
      stack.push(...(childrenByParent.get(current) ?? []));
    }

    if (descendants.has(newParentId)) {
      throw new BadRequestException('org.cycleParent');
    }
  }

  private toDto(row: OrganizationEntity): OrganizationDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      name: row.name,
      code: row.code,
      type: this.asType(row.type),
      parentId: row.parentId,
    };
  }
}
