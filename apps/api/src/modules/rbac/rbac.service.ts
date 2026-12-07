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
  UpdateRoleRequest,
  UserDto,
} from '@silky/contracts';
import { PermissionEntity, RoleEntity, UserEntity } from '@silky/database';
import { createReferenceCache } from '../../common/ttl-cache.js';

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

  private readonly referenceCache = createReferenceCache();

  async listPermissions(): Promise<PermissionDto[]> {
    return this.referenceCache.getOrLoad('permissions', async () => {
      const rows = await this.permissions.find({
        order: { resource: 'ASC', action: 'ASC' },
      });
      return rows.map((row) => this.toPermissionDto(row));
    });
  }

  async listRoles(tenantId: string): Promise<RoleDto[]> {
    return this.referenceCache.getOrLoad(`roles:${tenantId}`, async () => {
      const rows = await this.roles
        .createQueryBuilder('role')
        .leftJoin('role.permissions', 'permission')
        .select('role.id', 'roleId')
        .addSelect('role.code', 'roleCode')
        .addSelect('role.name', 'roleName')
        .addSelect('permission.id', 'permissionId')
        .addSelect('permission.resource', 'resource')
        .addSelect('permission.action', 'action')
        .where('role.tenantId = :tenantId', { tenantId })
        .orderBy('role.code', 'ASC')
        .getRawMany<{
          roleId: string;
          roleCode: string;
          roleName: string;
          permissionId: string | null;
          resource: string | null;
          action: string | null;
        }>();

      const byRole = new Map<
        string,
        { id: string; code: string; name: string; permissions: PermissionDto[] }
      >();
      for (const row of rows) {
        let role = byRole.get(row.roleId);
        if (!role) {
          role = {
            id: row.roleId,
            code: row.roleCode,
            name: row.roleName,
            permissions: [],
          };
          byRole.set(row.roleId, role);
        }
        if (row.permissionId && row.resource && row.action) {
          role.permissions.push({
            id: row.permissionId,
            resource: row.resource as PermissionDto['resource'],
            action: row.action as PermissionDto['action'],
          });
        }
      }

      return [...byRole.values()].map((role) => ({
        id: role.id,
        tenantId,
        code: role.code,
        name: role.name,
        permissions: role.permissions.sort((a, b) =>
          `${a.resource}:${a.action}`.localeCompare(`${b.resource}:${b.action}`),
        ),
      }));
    });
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
    this.referenceCache.deletePrefix(`roles:${tenantId}`);
    return this.toRoleDto(saved);
  }

  async updateRole(
    tenantId: string,
    roleId: string,
    input: UpdateRoleRequest,
  ): Promise<RoleDto> {
    const nextName = input.name !== undefined ? input.name.trim() : undefined;
    const nextCode = input.code !== undefined ? input.code.trim() : undefined;

    if (nextName === undefined && nextCode === undefined) {
      throw new BadRequestException('At least one of name or code is required');
    }
    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('Role name cannot be empty');
    }
    if (nextCode !== undefined && !nextCode) {
      throw new BadRequestException('Role code cannot be empty');
    }

    const role = await this.roles.findOne({
      where: { id: roleId, tenantId },
      relations: ['permissions'],
    });
    if (!role) {
      throw new NotFoundException('Role not found');
    }

    if (nextCode !== undefined && nextCode !== role.code) {
      if (role.code === 'admin') {
        throw new BadRequestException('Cannot change code of the admin role');
      }
      const conflict = await this.roles.findOne({
        where: { tenantId, code: nextCode },
      });
      if (conflict && conflict.id !== role.id) {
        throw new BadRequestException(`Role code already exists: ${nextCode}`);
      }
      role.code = nextCode;
    }

    if (nextName !== undefined) {
      role.name = nextName;
    }

    const saved = await this.roles.save(role);
    this.referenceCache.deletePrefix(`roles:${tenantId}`);
    this.referenceCache.deletePrefix(`users:${tenantId}`);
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
    this.referenceCache.deletePrefix(`roles:${tenantId}`);
    return this.toRoleDto(saved);
  }

  async deleteRole(tenantId: string, roleId: string): Promise<void> {
    const role = await this.roles.findOne({
      where: { id: roleId, tenantId },
      relations: ['permissions'],
    });
    if (!role) {
      throw new NotFoundException('Role not found');
    }

    if (role.code === 'admin' || role.code === 'viewer') {
      throw new BadRequestException(`Cannot delete system role: ${role.code}`);
    }

    const assignedUsers = await this.users
      .createQueryBuilder('user')
      .innerJoin('user.roles', 'role')
      .where('user.tenantId = :tenantId', { tenantId })
      .andWhere('role.id = :roleId', { roleId })
      .getCount();
    if (assignedUsers > 0) {
      throw new BadRequestException(
        'Cannot delete role with assigned users; clear user role assignments first',
      );
    }

    role.permissions = [];
    await this.roles.save(role);
    await this.roles.remove(role);
    this.referenceCache.deletePrefix(`roles:${tenantId}`);
  }

  async assignUserRoles(
    tenantId: string,
    userId: string,
    input: AssignRolesRequest,
  ): Promise<UserDto> {
    const user = await this.users.findOne({
      where: { id: userId, tenantId },
      relations: ['roles'],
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
    this.referenceCache.deletePrefix(`users:${tenantId}`);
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
