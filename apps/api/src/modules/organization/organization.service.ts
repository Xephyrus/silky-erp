import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import type {
  CreateOrganizationRequest,
  OrganizationDto,
  OrganizationType,
  TenantDto,
  UpdateOrganizationRequest,
} from '@silky/contracts';
import { OrganizationEntity, TenantEntity, UserEntity } from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';

const ORGANIZATION_TYPES = new Set<OrganizationType>(['ORGANIZATION', 'DEPARTMENT']);

function requireTrimmed(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${field} is required`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new BadRequestException(`${field} is required`);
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
  ) {}

  private readonly referenceCache = createReferenceCache();

  async listTenants(): Promise<TenantDto[]> {
    const rows = await this.tenants.find();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listOrganizations(
    tenantId: string,
    type?: OrganizationType,
  ): Promise<OrganizationDto[]> {
    const where =
      type && ORGANIZATION_TYPES.has(type)
        ? { tenantId, type }
        : { tenantId };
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
      throw new BadRequestException('At least one field is required');
    }

    const row = await this.organizations.findOne({ where: { id: orgId, tenantId } });
    if (!row) {
      throw new NotFoundException('Organization not found');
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
        throw new BadRequestException('Organization cannot be its own parent');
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
      throw new NotFoundException('Organization not found');
    }

    const childCount = await this.organizations.count({
      where: { tenantId, parentId: orgId },
    });
    if (childCount > 0) {
      throw new BadRequestException('Cannot delete organization with child organizations');
    }

    const userCount = await this.users.count({
      where: { tenantId, organizationId: orgId },
    });
    if (userCount > 0) {
      throw new BadRequestException(
        'Cannot delete organization with assigned users; clear user organization first',
      );
    }

    await this.organizations.remove(row);
    this.referenceCache.deletePrefix(`organizations:${tenantId}:`);
  }

  private normalizeType(type: string): OrganizationType {
    if (!ORGANIZATION_TYPES.has(type as OrganizationType)) {
      throw new BadRequestException('type must be ORGANIZATION or DEPARTMENT');
    }
    return type as OrganizationType;
  }

  private asType(type: string): OrganizationType {
    return ORGANIZATION_TYPES.has(type as OrganizationType)
      ? (type as OrganizationType)
      : 'ORGANIZATION';
  }

  private assertDepartmentHasParent(
    type: OrganizationType,
    parentId: string | null,
  ): void {
    if (type === 'DEPARTMENT' && !parentId) {
      throw new BadRequestException('DEPARTMENT requires a parentId');
    }
  }

  private async assertUniqueCode(
    tenantId: string,
    code: string,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.organizations.findOne({
      where: excludeId
        ? { tenantId, code, id: Not(excludeId) }
        : { tenantId, code },
    });
    if (existing) {
      throw new BadRequestException(`Organization code already exists: ${code}`);
    }
  }

  private async assertParentInTenant(tenantId: string, parentId: string): Promise<void> {
    const parent = await this.organizations.findOne({
      where: { id: parentId, tenantId },
    });
    if (!parent) {
      throw new BadRequestException('Parent organization not found in this tenant');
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
      throw new BadRequestException(
        'Cannot set parent to a descendant (would create a cycle)',
      );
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
