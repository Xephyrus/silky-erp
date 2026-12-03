import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { RoleDto } from '@silky/contracts';
import { RoleEntity } from '@silky/database';

@Injectable()
export class RbacService {
  constructor(
    @InjectRepository(RoleEntity)
    private readonly roles: Repository<RoleEntity>,
  ) {}

  async listRoles(tenantId: string): Promise<RoleDto[]> {
    const rows = await this.roles.find({ where: { tenantId } });
    return rows.map((row) => ({
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      permissions: (row.permissions ?? []).map((permission) => ({
        id: permission.id,
        resource: permission.resource,
        action: permission.action,
      })),
    }));
  }
}
