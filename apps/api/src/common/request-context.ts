import { AsyncLocalStorage } from 'node:async_hooks';
import { UnauthorizedException } from '@nestjs/common';

export interface RequestActor {
  userId: string;
  tenantId: string;
  email: string;
  displayName: string;
  roles: string[];
  permissions: string[];
}

const storage = new AsyncLocalStorage<RequestActor>();

export class RequestContext {
  static run<T>(actor: RequestActor, fn: () => T): T {
    return storage.run(actor, fn);
  }

  static current(): RequestActor {
    const actor = storage.getStore();
    if (!actor) {
      throw new UnauthorizedException('Authentication context is missing');
    }
    return actor;
  }

  static currentTenantId(): string {
    return RequestContext.current().tenantId;
  }

  static currentUserId(): string {
    return RequestContext.current().userId;
  }

  static tryCurrent(): RequestActor | null {
    return storage.getStore() ?? null;
  }
}
