import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from '@silky/common';
import type {
  CreateUserRequest,
  ListUsersQuery,
  Paginated,
  SetUserPasswordRequest,
  UpdateUserRequest,
  UserDto,
} from '@silky/contracts';
import { OrganizationEntity, UserEntity } from '@silky/database';
import { AuthService } from '../../auth/auth.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import { createReferenceCache } from '../../common/ttl-cache.js';

const MIN_PASSWORD_LENGTH = 8;

@Injectable()
export class IdentityService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
    private readonly rbacService: RbacService,
    private readonly authService: AuthService,
  ) {}

  private readonly referenceCache = createReferenceCache();

  async listUsers(
    tenantId: string,
    query: ListUsersQuery = {},
  ): Promise<Paginated<UserDto>> {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(query.pageSize) || DEFAULT_PAGE_SIZE),
    );
    return this.referenceCache.getOrLoad(
      `users:${tenantId}:p${page}:s${pageSize}`,
      async () => {
        const [pageUsers, total] = await this.users.findAndCount({
          where: { tenantId },
          order: { email: 'ASC' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        });
        const meta = {
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        };
        if (pageUsers.length === 0) {
          return { items: [], meta };
        }
        const ids = pageUsers.map((row) => row.id);
        const rows = await this.users
          .createQueryBuilder('user')
          .leftJoin('user.roles', 'role')
          .select('user.id', 'id')
          .addSelect('user.tenantId', 'tenantId')
          .addSelect('user.email', 'email')
          .addSelect('user.displayName', 'displayName')
          .addSelect('user.isActive', 'isActive')
          .addSelect('user.organizationId', 'organizationId')
          .addSelect('role.code', 'roleCode')
          .where('user.id IN (:...ids)', { ids })
          .orderBy('user.email', 'ASC')
          .getRawMany<{
            id: string;
            tenantId: string;
            email: string;
            displayName: string;
            isActive: boolean | number;
            organizationId: string | null;
            roleCode: string | null;
          }>();

        const byUser = new Map<string, UserDto>();
        for (const row of rows) {
          let user = byUser.get(row.id);
          if (!user) {
            user = {
              id: row.id,
              tenantId: row.tenantId,
              email: row.email,
              displayName: row.displayName,
              isActive: Boolean(row.isActive),
              organizationId: row.organizationId,
              roles: [],
            };
            byUser.set(row.id, user);
          }
          if (row.roleCode && !user.roles.includes(row.roleCode)) {
            user.roles.push(row.roleCode);
          }
        }
        for (const user of byUser.values()) {
          user.roles.sort();
        }
        const items = ids
          .map((id) => byUser.get(id))
          .filter((user): user is UserDto => user != null);
        return { items, meta };
      },
    );
  }

  async createUser(tenantId: string, input: CreateUserRequest): Promise<UserDto> {
    const email = input.email?.trim().toLowerCase() ?? '';
    const displayName = input.displayName?.trim() ?? '';
    const password = input.password ?? '';

    if (!email || !displayName) {
      throw new BadRequestException('identity.emailDisplayNameRequired');
    }
    this.assertPassword(password);

    const existing = await this.users.findOne({ where: { tenantId, email } });
    if (existing) {
      throw new BadRequestException({
        message: 'identity.emailExists',
        args: { email },
      });
    }

    const organizationId = await this.resolveOrganizationId(
      tenantId,
      input.organizationId,
    );
    const roleIds = input.roleIds ?? [];
    if (roleIds.length > 0) {
      await this.rbacService.assertCanAssignRoleIds(tenantId, roleIds);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const saved = await this.users.save(
      this.users.create({
        tenantId,
        email,
        displayName,
        passwordHash,
        isActive: true,
        organizationId,
        roles: [],
      }),
    );

    if (roleIds.length > 0) {
      const created = await this.rbacService.assignUserRoles(tenantId, saved.id, {
        roleIds,
      });
      this.referenceCache.deletePrefix(`users:${tenantId}`);
      return created;
    }

    const withRoles = await this.users.findOne({
      where: { id: saved.id, tenantId },
      relations: ['roles'],
    });
    this.referenceCache.deletePrefix(`users:${tenantId}`);
    return this.rbacService.toUserDto(withRoles ?? saved);
  }

  async updateUser(
    tenantId: string,
    userId: string,
    input: UpdateUserRequest,
  ): Promise<UserDto> {
    const user = await this.users.findOne({
      where: { id: userId, tenantId },
      relations: ['roles'],
    });
    if (!user) {
      throw new NotFoundException('identity.userNotFound');
    }

    if (input.displayName !== undefined) {
      const displayName = input.displayName.trim();
      if (!displayName) {
        throw new BadRequestException('identity.displayNameEmpty');
      }
      user.displayName = displayName;
    }

    if (input.organizationId !== undefined) {
      user.organizationId = await this.resolveOrganizationId(
        tenantId,
        input.organizationId,
      );
    }

    if (input.isActive !== undefined && input.isActive !== user.isActive) {
      if (!input.isActive) {
        await this.assertCanDeactivate(tenantId, user);
      }
      user.isActive = input.isActive;
    }

    const saved = await this.users.save(user);

    if (input.isActive === false) {
      await this.authService.revokeAllRefreshTokensForUser(tenantId, userId);
    }

    const withRoles = await this.users.findOne({
      where: { id: saved.id, tenantId },
      relations: ['roles'],
    });
    this.referenceCache.deletePrefix(`users:${tenantId}`);
    return this.rbacService.toUserDto(withRoles ?? saved);
  }

  async setPassword(
    tenantId: string,
    userId: string,
    input: SetUserPasswordRequest,
  ): Promise<UserDto> {
    const user = await this.users.findOne({
      where: { id: userId, tenantId },
      relations: ['roles'],
    });
    if (!user) {
      throw new NotFoundException('identity.userNotFound');
    }

    this.assertPassword(input.password ?? '');
    user.passwordHash = await bcrypt.hash(input.password, 10);
    const saved = await this.users.save(user);
    await this.authService.revokeAllRefreshTokensForUser(tenantId, userId);
    return this.rbacService.toUserDto(saved);
  }

  private assertPassword(password: string): void {
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new BadRequestException({
        message: 'identity.passwordTooShort',
        args: { min: MIN_PASSWORD_LENGTH },
      });
    }
  }

  private async resolveOrganizationId(
    tenantId: string,
    organizationId: string | null | undefined,
  ): Promise<string | null> {
    if (organizationId === undefined || organizationId === null || organizationId === '') {
      return null;
    }
    const org = await this.organizations.findOne({
      where: { id: organizationId, tenantId },
    });
    if (!org) {
      throw new BadRequestException('org.notFoundInTenant');
    }
    return org.id;
  }

  private async assertCanDeactivate(tenantId: string, user: UserEntity): Promise<void> {
    const isAdmin = (user.roles ?? []).some((role) => role.code === 'admin');
    if (!isAdmin) {
      return;
    }
    const otherActiveAdmins = await this.users
      .createQueryBuilder('user')
      .innerJoin('user.roles', 'role')
      .where('user.tenantId = :tenantId', { tenantId })
      .andWhere('user.id != :userId', { userId: user.id })
      .andWhere('user.isActive = :active', { active: true })
      .andWhere('role.code = :code', { code: 'admin' })
      .getCount();
    if (otherActiveAdmins === 0) {
      throw new BadRequestException('identity.cannotDeactivateLastAdmin');
    }
  }
}
