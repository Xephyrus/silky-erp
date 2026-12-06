import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { PermissionAction, PermissionResource } from '@silky/common';
import {
  OrganizationEntity,
  PermissionEntity,
  RoleEntity,
  TenantEntity,
  UserEntity,
  WarehouseBinEntity,
  WarehouseEntity,
} from '@silky/database';

const DEMO_TENANT_SLUG = 'demo';
const DEMO_ADMIN_EMAIL = 'admin@silky.local';
const DEMO_VIEWER_EMAIL = 'viewer@silky.local';
const DEMO_ADMIN_PASSWORD = 'admin123456';
const DEFAULT_BIN_CODE = 'DEFAULT';

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(TenantEntity)
    private readonly tenants: Repository<TenantEntity>,
    @InjectRepository(OrganizationEntity)
    private readonly organizations: Repository<OrganizationEntity>,
    @InjectRepository(UserEntity)
    private readonly users: Repository<UserEntity>,
    @InjectRepository(RoleEntity)
    private readonly roles: Repository<RoleEntity>,
    @InjectRepository(PermissionEntity)
    private readonly permissions: Repository<PermissionEntity>,
    @InjectRepository(WarehouseEntity)
    private readonly warehouses: Repository<WarehouseEntity>,
    @InjectRepository(WarehouseBinEntity)
    private readonly warehouseBins: Repository<WarehouseBinEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensureDemoTenant();
  }

  private async ensureDemoTenant(): Promise<void> {
    let tenant = await this.tenants.findOne({ where: { slug: DEMO_TENANT_SLUG } });
    if (!tenant) {
      tenant = await this.tenants.save(
        this.tenants.create({
          name: 'Silky Demo',
          slug: DEMO_TENANT_SLUG,
        }),
      );
      this.logger.log(`Created demo tenant (${DEMO_TENANT_SLUG})`);
    }

    const permissionRows = await this.ensurePermissions();
    const adminRole = await this.ensureAdminRole(tenant.id, permissionRows);
    const viewerRole = await this.ensureViewerRole(tenant.id, permissionRows);
    const org = await this.ensureOrganization(tenant.id);
    await this.ensureDemoDepartment(tenant.id, org.id);
    await this.ensureAdminUser(tenant.id, org.id, adminRole);
    await this.ensureViewerUser(tenant.id, org.id, viewerRole);
    await this.ensureMainWarehouse(tenant.id);
  }

  private async ensurePermissions(): Promise<PermissionEntity[]> {
    const existing = await this.permissions.find();
    const have = new Set(existing.map((row) => `${row.resource}:${row.action}`));
    const missing: Array<{ resource: PermissionResource; action: PermissionAction }> = [];

    for (const resource of Object.values(PermissionResource)) {
      for (const action of Object.values(PermissionAction)) {
        const key = `${resource}:${action}`;
        if (!have.has(key)) {
          missing.push({ resource, action });
        }
      }
    }

    if (missing.length > 0) {
      await this.permissions.save(missing.map((row) => this.permissions.create(row)));
      this.logger.log(`Seeded ${missing.length} missing permission(s)`);
    }

    return this.permissions.find();
  }

  private async ensureAdminRole(
    tenantId: string,
    permissionRows: PermissionEntity[],
  ): Promise<RoleEntity> {
    let role = await this.roles.findOne({
      where: { tenantId, code: 'admin' },
      relations: ['permissions'],
    });
    if (!role) {
      role = await this.roles.save(
        this.roles.create({
          tenantId,
          code: 'admin',
          name: 'Administrator',
          permissions: permissionRows,
        }),
      );
      this.logger.log('Created admin role');
      return role;
    }

    const haveIds = new Set((role.permissions ?? []).map((permission) => permission.id));
    const missing = permissionRows.filter((permission) => !haveIds.has(permission.id));
    if (missing.length > 0 || !(role.permissions?.length)) {
      role.permissions = permissionRows;
      role = await this.roles.save(role);
      this.logger.log(`Synced admin role permissions (+${missing.length})`);
    }
    return role;
  }

  private async ensureViewerRole(
    tenantId: string,
    permissionRows: PermissionEntity[],
  ): Promise<RoleEntity> {
    const readOnly = permissionRows.filter(
      (permission) => permission.action === PermissionAction.READ,
    );

    let role = await this.roles.findOne({
      where: { tenantId, code: 'viewer' },
      relations: ['permissions'],
    });
    if (!role) {
      role = await this.roles.save(
        this.roles.create({
          tenantId,
          code: 'viewer',
          name: 'Viewer',
          permissions: readOnly,
        }),
      );
      this.logger.log('Created viewer role');
      return role;
    }

    const haveIds = new Set((role.permissions ?? []).map((permission) => permission.id));
    const missing = readOnly.filter((permission) => !haveIds.has(permission.id));
    if (missing.length > 0 || !(role.permissions?.length)) {
      role.permissions = readOnly;
      role = await this.roles.save(role);
      this.logger.log(`Synced viewer role permissions (+${missing.length})`);
    }
    return role;
  }

  private async ensureOrganization(tenantId: string): Promise<OrganizationEntity> {
    const existing = await this.organizations.findOne({
      where: { tenantId, code: 'HQ' },
    });
    if (existing) {
      if (existing.type !== 'ORGANIZATION') {
        existing.type = 'ORGANIZATION';
        return this.organizations.save(existing);
      }
      return existing;
    }

    return this.organizations.save(
      this.organizations.create({
        tenantId,
        code: 'HQ',
        name: 'Headquarters',
        type: 'ORGANIZATION',
        parentId: null,
      }),
    );
  }

  private async ensureDemoDepartment(
    tenantId: string,
    parentId: string,
  ): Promise<OrganizationEntity> {
    const existing = await this.organizations.findOne({
      where: { tenantId, code: 'HQ-OPS' },
    });
    if (existing) {
      if (existing.type !== 'DEPARTMENT' || existing.parentId !== parentId) {
        existing.type = 'DEPARTMENT';
        existing.parentId = parentId;
        return this.organizations.save(existing);
      }
      return existing;
    }

    return this.organizations.save(
      this.organizations.create({
        tenantId,
        code: 'HQ-OPS',
        name: 'Operations',
        type: 'DEPARTMENT',
        parentId,
      }),
    );
  }

  private async ensureAdminUser(
    tenantId: string,
    organizationId: string,
    adminRole: RoleEntity,
  ): Promise<void> {
    const existing = await this.users.findOne({
      where: { tenantId, email: DEMO_ADMIN_EMAIL },
    });
    if (existing) {
      return;
    }

    const passwordHash = await bcrypt.hash(DEMO_ADMIN_PASSWORD, 10);
    await this.users.save(
      this.users.create({
        tenantId,
        email: DEMO_ADMIN_EMAIL,
        displayName: 'Silky Admin',
        passwordHash,
        isActive: true,
        organizationId,
        roles: [adminRole],
      }),
    );

    this.logger.log(
      `Seeded admin user ${DEMO_ADMIN_EMAIL} / ${DEMO_ADMIN_PASSWORD} (tenant slug: ${DEMO_TENANT_SLUG})`,
    );
  }

  private async ensureViewerUser(
    tenantId: string,
    organizationId: string,
    viewerRole: RoleEntity,
  ): Promise<void> {
    const existing = await this.users.findOne({
      where: { tenantId, email: DEMO_VIEWER_EMAIL },
    });
    if (existing) {
      return;
    }

    const passwordHash = await bcrypt.hash(DEMO_ADMIN_PASSWORD, 10);
    await this.users.save(
      this.users.create({
        tenantId,
        email: DEMO_VIEWER_EMAIL,
        displayName: 'Silky Viewer',
        passwordHash,
        isActive: true,
        organizationId,
        roles: [viewerRole],
      }),
    );

    this.logger.log(
      `Seeded viewer user ${DEMO_VIEWER_EMAIL} / ${DEMO_ADMIN_PASSWORD} (read-only demo)`,
    );
  }

  private async ensureMainWarehouse(tenantId: string): Promise<void> {
    let warehouse = await this.warehouses.findOne({
      where: { tenantId, code: 'MAIN' },
    });
    if (!warehouse) {
      warehouse = await this.warehouses.save(
        this.warehouses.create({
          tenantId,
          code: 'MAIN',
          name: 'Main Warehouse',
        }),
      );
    }
    await this.ensureDefaultBin(tenantId, warehouse.id);
    // Backfill DEFAULT bins for any other warehouses missing one.
    const all = await this.warehouses.find({ where: { tenantId } });
    for (const row of all) {
      await this.ensureDefaultBin(tenantId, row.id);
    }
  }

  private async ensureDefaultBin(tenantId: string, warehouseId: string): Promise<void> {
    const existing = await this.warehouseBins.findOne({
      where: { tenantId, warehouseId, isDefault: true },
    });
    if (existing) {
      return;
    }
    await this.warehouseBins.save(
      this.warehouseBins.create({
        tenantId,
        warehouseId,
        code: DEFAULT_BIN_CODE,
        name: 'Default',
        isDefault: true,
      }),
    );
  }
}
