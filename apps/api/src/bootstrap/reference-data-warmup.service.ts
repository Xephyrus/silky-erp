import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { loadEnv } from '@silky/config';
import { IdentityService } from '../modules/identity/identity.service.js';
import { OrganizationService } from '../modules/organization/organization.service.js';
import { RbacService } from '../modules/rbac/rbac.service.js';

/**
 * Warms the read-mostly RBAC/identity/organization lists once during boot.
 * Without this, the first visit to the organization page pays the full
 * Postgres round trip (and 100+ permission join) before the TTL cache kicks in.
 */
@Injectable()
export class ReferenceDataWarmupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReferenceDataWarmupService.name);

  constructor(
    private readonly organizations: OrganizationService,
    private readonly rbac: RbacService,
    private readonly identity: IdentityService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const env = loadEnv();
    if (env.NODE_ENV === 'test') {
      return;
    }

    try {
      const startedAt = Date.now();
      await this.rbac.listPermissions();
      const tenants = await this.organizations.listTenants();
      const warmTenants = tenants.slice(0, 10);
      await Promise.all(
        warmTenants.flatMap((tenant) => [
          this.rbac.listRoles(tenant.id, { page: 1, pageSize: 20 }),
          this.rbac.listRoles(tenant.id, { page: 1, pageSize: 100 }),
          this.identity.listUsers(tenant.id, { page: 1, pageSize: 20 }),
          this.identity.listUsers(tenant.id, { page: 1, pageSize: 100 }),
          this.organizations.listOrganizations(tenant.id),
        ]),
      );
      this.logger.log(
        `Reference caches warmed for ${warmTenants.length} tenant(s) in ${Date.now() - startedAt}ms`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Reference cache warm-up failed: ${message}`);
    }
  }
}
