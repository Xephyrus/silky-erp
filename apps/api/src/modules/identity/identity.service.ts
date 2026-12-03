import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { UserDto } from '@silky/contracts';
import { UserEntity } from '@silky/database';

@Injectable()
export class IdentityService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
  ) {}

  async listUsers(tenantId: string): Promise<UserDto[]> {
    const rows = await this.users.find({ where: { tenantId } });
    return rows.map((row) => this.toDto(row));
  }

  private toDto(row: UserEntity): UserDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      email: row.email,
      displayName: row.displayName,
      isActive: row.isActive,
      organizationId: row.organizationId,
    };
  }
}
