import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import {
  LeaveAccrualMode,
  LeaveType,
  PermissionAction,
  PermissionResource,
} from '@silky/common';
import { loadEnv } from '@silky/config';
import {
  LeavePolicyEntity,
  OrganizationEntity,
  PermissionEntity,
  RoleEntity,
  TenantEntity,
  UserEntity,
  WarehouseBinEntity,
  WarehouseEntity,
} from '@silky/database';

const DEMO_ANNUAL_LEAVE_DAYS = 10;

const DEMO_TENANT_SLUG = 'demo';
const DEMO_ADMIN_EMAIL = 'admin@silky.local';
const DEMO_VIEWER_EMAIL = 'viewer@silky.local';
const DEMO_ADMIN_PASSWORD = 'admin123456';
const DEFAULT_BIN_CODE = 'DEFAULT';
const DEFAULT_BOOTSTRAP_TENANT_SLUG = 'default';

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
    @InjectRepository(LeavePolicyEntity)
    private readonly leavePolicies: Repository<LeavePolicyEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    const env = loadEnv();
    const permissionRows = await this.ensurePermissions();

    if (env.SEED_DEMO) {
      await this.ensureDemoTenant(permissionRows);
      return;
    }

    const email = env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
    const password = env.BOOTSTRAP_ADMIN_PASSWORD?.trim() ?? '';
    if (email && password) {
      const slug = (
        env.BOOTSTRAP_TENANT_SLUG?.trim() || DEFAULT_BOOTSTRAP_TENANT_SLUG
      ).toLowerCase();
      await this.ensureBootstrapAdmin(slug, email, password, permissionRows);
      return;
    }

    this.logger.log(
      'SEED_DEMO=false and no BOOTSTRAP_ADMIN_* — synced permissions only',
    );
  }

  private async ensureDemoTenant(
    permissionRows: PermissionEntity[],
  ): Promise<void> {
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

    const adminRole = await this.ensureAdminRole(tenant.id, permissionRows);
    const viewerRole = await this.ensureViewerRole(tenant.id, permissionRows);
    const org = await this.ensureOrganization(tenant.id, 'Silky HQ', 'HQ');
    await this.ensureDemoDepartment(tenant.id, org.id);
    await this.ensureDemoUser(
      tenant.id,
      org.id,
      adminRole,
      DEMO_ADMIN_EMAIL,
      'Silky Admin',
      DEMO_ADMIN_PASSWORD,
    );
    await this.ensureDemoUser(
      tenant.id,
      org.id,
      viewerRole,
      DEMO_VIEWER_EMAIL,
      'Silky Viewer',
      DEMO_ADMIN_PASSWORD,
    );
    await this.ensureMainWarehouse(tenant.id);
    await this.ensureAnnualLeavePolicy(tenant.id);
  }

  private async ensureBootstrapAdmin(
    tenantSlug: string,
    email: string,
    password: string,
    permissionRows: PermissionEntity[],
  ): Promise<void> {
    let tenant = await this.tenants.findOne({ where: { slug: tenantSlug } });
    if (!tenant) {
      tenant = await this.tenants.save(
        this.tenants.create({
          name: tenantSlug,
          slug: tenantSlug,
        }),
      );
      this.logger.log(`Created bootstrap tenant (${tenantSlug})`);
    }

    const adminRole = await this.ensureAdminRole(tenant.id, permissionRows);
    const org = await this.ensureOrganization(tenant.id, 'Headquarters', 'HQ');
    const existing = await this.users.findOne({
      where: { tenantId: tenant.id, email },
    });
    if (existing) {
      this.logger.log(`Bootstrap admin already exists (${email})`);
      await this.ensureMainWarehouse(tenant.id);
      await this.ensureAnnualLeavePolicy(tenant.id);
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await this.users.save(
      this.users.create({
        tenantId: tenant.id,
        email,
        displayName: 'Administrator',
        passwordHash,
        isActive: true,
        organizationId: org.id,
        roles: [adminRole],
      }),
    );
    this.logger.log(`Created bootstrap admin (${email}, tenant ${tenantSlug})`);
    await this.ensureMainWarehouse(tenant.id);
    await this.ensureAnnualLeavePolicy(tenant.id);
  }

  private async ensurePermissions(): Promise<PermissionEntity[]> {
    const existing = await this.permissions.find();
    const have = new Set(existing.map((row) => `${row.resource}:${row.action}`));
    const missing: Array<{ resource: PermissionResource; action: PermissionAction }> =
      [];

    for (const resource of Object.values(PermissionResource)) {
      for (const action of Object.values(PermissionAction)) {
        const key = `${resource}:${action}`;
        if (!have.has(key)) {
          missing.push({ resource, action });
        }
      }
    }

    if (missing.length > 0) {
      await this.permissions.save(
        missing.map((row) => this.permissions.create(row)),
      );
      this.logger.log(`Seeded ${missing.length} missing permission(s)`);
    }

    return this.permissions.find({
      order: { resource: 'ASC', action: 'ASC' },
    });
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

    const have = new Set(role.permissions.map((p) => p.id));
    const missing = permissionRows.filter((p) => !have.has(p.id));
    if (missing.length > 0) {
      role.permissions = [...role.permissions, ...missing];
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
      (row) => row.action === PermissionAction.READ,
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

    const have = new Set(role.permissions.map((p) => p.id));
    const missing = readOnly.filter((p) => !have.has(p.id));
    if (missing.length > 0) {
      role.permissions = [...role.permissions, ...missing];
      role = await this.roles.save(role);
      this.logger.log(`Synced viewer role permissions (+${missing.length})`);
    }
    return role;
  }

  private async ensureOrganization(
    tenantId: string,
    name: string,
    code: string,
  ): Promise<OrganizationEntity> {
    const existing = await this.organizations.findOne({
      where: { tenantId, code },
    });
    if (existing) {
      return existing;
    }
    return this.organizations.save(
      this.organizations.create({
        tenantId,
        name,
        code,
        type: 'ORGANIZATION',
        parentId: null,
      }),
    );
  }

  private async ensureDemoDepartment(
    tenantId: string,
    parentId: string,
  ): Promise<void> {
    const existing = await this.organizations.findOne({
      where: { tenantId, code: 'HQ-OPS' },
    });
    if (existing) {
      return;
    }
    await this.organizations.save(
      this.organizations.create({
        tenantId,
        name: 'Operations',
        code: 'HQ-OPS',
        type: 'DEPARTMENT',
        parentId,
      }),
    );
  }

  private async ensureDemoUser(
    tenantId: string,
    organizationId: string,
    role: RoleEntity,
    email: string,
    displayName: string,
    password: string,
  ): Promise<void> {
    const existing = await this.users.findOne({
      where: { tenantId, email },
    });
    if (existing) {
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await this.users.save(
      this.users.create({
        tenantId,
        email,
        displayName,
        passwordHash,
        isActive: true,
        organizationId,
        roles: [role],
      }),
    );

    this.logger.log(`Seeded user ${email} (tenant slug: ${DEMO_TENANT_SLUG})`);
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
    const all = await this.warehouses.find({ where: { tenantId } });
    for (const row of all) {
      await this.ensureDefaultBin(tenantId, row.id);
    }
  }

  private async ensureAnnualLeavePolicy(tenantId: string): Promise<void> {
    const existing = await this.leavePolicies.findOne({
      where: { tenantId, leaveType: LeaveType.ANNUAL },
    });
    if (existing) {
      return;
    }
    await this.leavePolicies.save(
      this.leavePolicies.create({
        tenantId,
        leaveType: LeaveType.ANNUAL,
        annualDays: String(DEMO_ANNUAL_LEAVE_DAYS),
        accrualMode: LeaveAccrualMode.FULL,
        carryoverMaxDays: '0',
      }),
    );
    this.logger.log(
      `Seeded leave policy ANNUAL=${DEMO_ANNUAL_LEAVE_DAYS} for tenant ${tenantId}`,
    );
  }

  private async ensureDefaultBin(
    tenantId: string,
    warehouseId: string,
  ): Promise<void> {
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
