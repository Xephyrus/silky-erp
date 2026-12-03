import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CreateOrganizationRequest, OrganizationDto, TenantDto } from '@silky/contracts';
import { OrganizationEntity, TenantEntity } from '@silky/database';

@Injectable()
export class OrganizationService {
  constructor(
    @InjectRepository(TenantEntity)
    private readonly tenants: Repository<TenantEntity>,
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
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
    const entity = this.organizations.create({
      tenantId,
      name: input.name,
      code: input.code,
      parentId: input.parentId ?? null,
    });
    const saved = await this.organizations.save(entity);
    return this.toDto(saved);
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
