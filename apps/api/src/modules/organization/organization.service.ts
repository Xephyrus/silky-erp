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
  TenantDto,
  UpdateOrganizationRequest,
} from '@silky/contracts';
import { OrganizationEntity, TenantEntity, UserEntity } from '@silky/database';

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

  async listTenants(): Promise<TenantDto[]> {
    const rows = await this.tenants.find();
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listOrganizations(tenantId: string): Promise<OrganizationDto[]> {
    const rows = await this.organizations.find({ where: { tenantId } });
    return rows.map((row) => this.toDto(row));
  }

  async createOrganization(
    tenantId: string,
    input: CreateOrganizationRequest,
  ): Promise<OrganizationDto> {
    const code = input.code.trim();
    await this.assertUniqueCode(tenantId, code);
    if (input.parentId) {
      await this.assertParentInTenant(tenantId, input.parentId);
    }
    const entity = this.organizations.create({
      tenantId,
      name: input.name.trim(),
      code,
      parentId: input.parentId ?? null,
    });
    const saved = await this.organizations.save(entity);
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
      input.parentId === undefined
    ) {
      throw new BadRequestException('At least one field is required');
    }

    const row = await this.organizations.findOne({ where: { id: orgId, tenantId } });
    if (!row) {
      throw new NotFoundException('Organization not found');
    }

    if (input.code !== undefined) {
      const code = input.code.trim();
      await this.assertUniqueCode(tenantId, code, orgId);
      row.code = code;
    }
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) {
        throw new BadRequestException('name cannot be empty');
      }
      row.name = name;
    }
    if (input.parentId !== undefined) {
      if (input.parentId === orgId) {
        throw new BadRequestException('Organization cannot be its own parent');
      }
      if (input.parentId) {
        await this.assertParentInTenant(tenantId, input.parentId);
      }
      row.parentId = input.parentId;
    }

    return this.toDto(await this.organizations.save(row));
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

  private toDto(row: OrganizationEntity): OrganizationDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      name: row.name,
      code: row.code,
      parentId: row.parentId,
    };
  }
}
