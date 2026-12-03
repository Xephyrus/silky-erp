import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type {
  AssignRolesRequest,
  CreateRoleRequest,
  PermissionDto,
  RoleDto,
  SetRolePermissionsRequest,
  UserDto,
} from '@silky/contracts';
import { PermissionEntity, RoleEntity, UserEntity } from '@silky/database';

@Injectable()
export class RbacService {
  constructor(
    @InjectRepository(RoleEntity)
    private readonly roles: Repository<RoleEntity>,
    @InjectRepository(PermissionEntity)
    private readonly permissions: Repository<PermissionEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
  ) {}

  async listPermissions(): Promise<PermissionDto[]> {
    const rows = await this.permissions.find({
      order: { resource: 'ASC', action: 'ASC' },
    });
    return rows.map((row) => this.toPermissionDto(row));
  }

  async listRoles(tenantId: string): Promise<RoleDto[]> {
    const rows = await this.roles.find({
      where: { tenantId },
      relations: ['permissions'],
      order: { code: 'ASC' },
    });
    return rows.map((row) => this.toRoleDto(row));
  }

  async createRole(tenantId: string, input: CreateRoleRequest): Promise<RoleDto> {
    const code = input.code.trim();
    if (!code || !input.name?.trim()) {
      throw new BadRequestException('Role code and name are required');
    }

    const existing = await this.roles.findOne({ where: { tenantId, code } });
    if (existing) {
      throw new BadRequestException(`Role code already exists: ${code}`);
    }

    const permissionRows = await this.resolvePermissions(input.permissionIds ?? []);
    const saved = await this.roles.save(
      this.roles.create({
        tenantId,
        code,
        name: input.name.trim(),
        permissions: permissionRows,
      }),
    );
    return this.toRoleDto(saved);
  }

  async setRolePermissions(
    tenantId: string,
    roleId: string,
    input: SetRolePermissionsRequest,
  ): Promise<RoleDto> {
    const role = await this.roles.findOne({
      where: { id: roleId, tenantId },
      relations: ['permissions'],
    });
    if (!role) {
      throw new NotFoundException('Role not found');
    }

    role.permissions = await this.resolvePermissions(input.permissionIds ?? []);
    const saved = await this.roles.save(role);
    return this.toRoleDto(saved);
  }

  async assignUserRoles(
    tenantId: string,
    userId: string,
    input: AssignRolesRequest,
  ): Promise<UserDto> {
    const user = await this.users.findOne({
      where: { id: userId, tenantId },
      relations: ['roles', 'roles.permissions'],
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const roleIds = input.roleIds ?? [];
    const nextRoles =
      roleIds.length === 0
        ? []
        : await this.roles.find({
            where: { tenantId, id: In(roleIds) },
            relations: ['permissions'],
          });

    if (nextRoles.length !== roleIds.length) {
      throw new BadRequestException('One or more roles were not found in this tenant');
    }

    const currentlyAdmin = (user.roles ?? []).some((role) => role.code === 'admin');
    const willRemainAdmin = nextRoles.some((role) => role.code === 'admin');
    if (currentlyAdmin && !willRemainAdmin) {
      const otherAdmins = await this.users
        .createQueryBuilder('user')
        .innerJoin('user.roles', 'role')
        .where('user.tenantId = :tenantId', { tenantId })
        .andWhere('user.id != :userId', { userId })
        .andWhere('role.code = :code', { code: 'admin' })
        .getCount();
      if (otherAdmins === 0) {
        throw new BadRequestException(
          'Cannot remove the last admin role assignment in this tenant',
        );
      }
    }

    user.roles = nextRoles;
    const saved = await this.users.save(user);
    return this.toUserDto(saved);
  }

  private async resolvePermissions(permissionIds: string[]): Promise<PermissionEntity[]> {
    if (permissionIds.length === 0) {
      return [];
    }
    const rows = await this.permissions.find({ where: { id: In(permissionIds) } });
    if (rows.length !== permissionIds.length) {
      throw new BadRequestException('One or more permission ids are invalid');
    }
    return rows;
  }

  private toPermissionDto(row: PermissionEntity): PermissionDto {
    return {
      id: row.id,
      resource: row.resource,
      action: row.action,
    };
  }

  private toRoleDto(row: RoleEntity): RoleDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      code: row.code,
      name: row.name,
      permissions: (row.permissions ?? []).map((permission) =>
        this.toPermissionDto(permission),
      ),
    };
  }

  toUserDto(row: UserEntity): UserDto {
    return {
      id: row.id,
      tenantId: row.tenantId,
      email: row.email,
      displayName: row.displayName,
      isActive: row.isActive,
      organizationId: row.organizationId,
      roles: (row.roles ?? []).map((role) => role.code),
    };
  }
}
