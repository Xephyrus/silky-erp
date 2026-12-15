import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@silky/common';
import type {
  AssignRolesRequest,
  CreateRoleRequest,
  ListRolesQuery,
  Paginated,
  PermissionDto,
  RoleDto,
  SetRolePermissionsRequest,
  UpdateRoleRequest,
  UserDto,
} from '@silky/contracts';
import { PermissionEntity, RoleEntity, UserEntity } from '@silky/database';
import {
  RequestContext,
  type RequestActor,
} from '../../common/request-context.js';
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

  async listRoles(
    tenantId: string,
    query: ListRolesQuery = {},
  ): Promise<Paginated<RoleDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    return this.referenceCache.getOrLoad(
      `roles:${tenantId}:p${page}:s${pageSize}`,
      async () => {
        const [pageRoles, total] = await this.roles.findAndCount({
          where: { tenantId },
          order: { code: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const meta = {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        };
        if (pageRoles.length === 0) {
          return { items: [], meta };
        }
        const ids = pageRoles.map((row) => row.id);
        const rows = await this.roles
          .createQueryBuilder('role')
          .leftJoin('role.permissions', 'permission')
          .select('role.id', 'roleId')
          .addSelect('role.code', 'roleCode')
          .addSelect('role.name', 'roleName')
          .addSelect('permission.id', 'permissionId')
          .addSelect('permission.resource', 'resource')
          .addSelect('permission.action', 'action')
          .where('role.id IN (:...ids)', { ids })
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
          {
            id: string;
            code: string;
            name: string;
            permissions: PermissionDto[];
          }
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

        const items = ids
          .map((id) => byRole.get(id))
          .filter(
            (
              role,
            ): role is {
              id: string;
              code: string;
              name: string;
              permissions: PermissionDto[];
            } => role != null,
          )
          .map((role) => ({
            id: role.id,
            tenantId,
            code: role.code,
            name: role.name,
            permissions: role.permissions.sort((a, b) =>
              `${a.resource}:${a.action}`.localeCompare(
                `${b.resource}:${b.action}`,
              ),
            ),
          }));
        return { items, meta };
      },
    );
  }

  async createRole(tenantId: string, input: CreateRoleRequest): Promise<RoleDto> {
    const code = input.code.trim();
    if (!code || !input.name?.trim()) {
      throw new BadRequestException('rbac.roleCodeAndNameRequired');
    }

    const existing = await this.roles.findOne({ where: { tenantId, code } });
    if (existing) {
      throw new BadRequestException({
        message: 'rbac.roleCodeExists',
        args: { code },
      });
    }

    const permissionRows = await this.resolvePermissions(input.permissionIds ?? []);
    const actor = RequestContext.current();
    this.assertCanGrantPermissions(actor, permissionRows);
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
      throw new BadRequestException('rbac.roleMetaFieldRequired');
    }
    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('rbac.roleNameEmpty');
    }
    if (nextCode !== undefined && !nextCode) {
      throw new BadRequestException('rbac.roleCodeEmpty');
    }

    const role = await this.roles.findOne({
      where: { id: roleId, tenantId },
      relations: ['permissions'],
    });
    if (!role) {
      throw new NotFoundException('rbac.roleNotFound');
    }

    const actor = RequestContext.current();
    if (role.code === 'admin' && !this.isAdmin(actor)) {
      throw new ForbiddenException('rbac.cannotModifyAdmin');
    }

    if (nextCode !== undefined && nextCode !== role.code) {
      if (role.code === 'admin') {
        throw new BadRequestException('rbac.cannotChangeAdminCode');
      }
      const conflict = await this.roles.findOne({
        where: { tenantId, code: nextCode },
      });
      if (conflict && conflict.id !== role.id) {
        throw new BadRequestException({
          message: 'rbac.roleCodeExists',
          args: { code: nextCode },
        });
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
      throw new NotFoundException('rbac.roleNotFound');
    }

    const actor = RequestContext.current();
    if (role.code === 'admin' && !this.isAdmin(actor)) {
      throw new ForbiddenException('rbac.cannotModifyAdmin');
    }

    const nextPermissions = await this.resolvePermissions(input.permissionIds ?? []);
    const beforeKeys = new Set(
      (role.permissions ?? []).map((permission) => this.permissionKey(permission)),
    );
    const added = nextPermissions.filter(
      (permission) => !beforeKeys.has(this.permissionKey(permission)),
    );
    this.assertCanGrantPermissions(actor, added);

    role.permissions = nextPermissions;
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
      throw new NotFoundException('rbac.roleNotFound');
    }

    if (role.code === 'admin' || role.code === 'viewer') {
      throw new BadRequestException({
        message: 'rbac.cannotDeleteSystemRole',
        args: { code: role.code },
      });
    }

    const assignedUsers = await this.users
      .createQueryBuilder('user')
      .innerJoin('user.roles', 'role')
      .where('user.tenantId = :tenantId', { tenantId })
      .andWhere('role.id = :roleId', { roleId })
      .getCount();
    if (assignedUsers > 0) {
      throw new BadRequestException('rbac.cannotDeleteRoleWithUsers');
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
      throw new NotFoundException('rbac.userNotFound');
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
      throw new BadRequestException('rbac.rolesNotFoundInTenant');
    }

    const actor = RequestContext.current();
    const currentlyAdmin = (user.roles ?? []).some((role) => role.code === 'admin');
    this.assertRoleAssignmentAllowed(actor, nextRoles, currentlyAdmin);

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
        throw new BadRequestException('rbac.cannotRemoveLastAdmin');
      }
    }

    user.roles = nextRoles;
    const saved = await this.users.save(user);
    this.referenceCache.deletePrefix(`users:${tenantId}`);
    return this.toUserDto(saved);
  }

  async assertCanAssignRoleIds(
    tenantId: string,
    roleIds: string[],
  ): Promise<void> {
    if (roleIds.length === 0) return;
    const nextRoles = await this.roles.find({
      where: { tenantId, id: In(roleIds) },
      relations: ['permissions'],
    });
    if (nextRoles.length !== roleIds.length) {
      throw new BadRequestException('rbac.rolesNotFoundInTenant');
    }
    this.assertRoleAssignmentAllowed(RequestContext.current(), nextRoles, false);
  }

  private isAdmin(actor: RequestActor): boolean {
    return actor.roles.includes('admin');
  }

  private permissionKey(permission: Pick<PermissionEntity, 'resource' | 'action'>): string {
    return `${permission.resource}:${permission.action}`;
  }

  private assertCanGrantPermissions(
    actor: RequestActor,
    permissions: Array<Pick<PermissionEntity, 'resource' | 'action'>>,
  ): void {
    if (this.isAdmin(actor) || permissions.length === 0) return;
    const owned = new Set(actor.permissions);
    const missing = permissions
      .map((permission) => this.permissionKey(permission))
      .filter(
        (key) =>
          !owned.has(key) &&
          !owned.has(`${key.split(':', 1)[0]}:manage`),
      );
    if (missing.length > 0) {
      throw new ForbiddenException({
        message: 'rbac.cannotGrantBeyondSelf',
        args: { permissions: missing },
      });
    }
  }

  private assertRoleAssignmentAllowed(
    actor: RequestActor,
    nextRoles: RoleEntity[],
    currentlyAdmin: boolean,
  ): void {
    if (this.isAdmin(actor)) return;
    if (currentlyAdmin || nextRoles.some((role) => role.code === 'admin')) {
      throw new ForbiddenException('rbac.cannotModifyAdmin');
    }
    for (const role of nextRoles) {
      this.assertCanGrantPermissions(actor, role.permissions ?? []);
    }
  }

  private async resolvePermissions(permissionIds: string[]): Promise<PermissionEntity[]> {
    if (permissionIds.length === 0) {
      return [];
    }
    const rows = await this.permissions.find({ where: { id: In(permissionIds) } });
    if (rows.length !== permissionIds.length) {
      throw new BadRequestException('rbac.invalidPermissionIds');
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
