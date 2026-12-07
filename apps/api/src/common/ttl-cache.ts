import { loadEnv } from '@silky/config';

interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

/**
 * Small in-process TTL cache for read-mostly reference lists.
 *
 * `getOrLoad` dedupes concurrent misses (the sales/purchase panels load many
 * lists in parallel), and `deletePrefix` invalidates every list variant for a
 * tenant after a write. Values are DTOs, never TypeORM entities.
 */
export class TtlCache {
  private readonly values = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private version = 0;

  constructor(private readonly ttlMs: number = 30_000) {}

  get<T>(key: string): T | undefined {
    const entry = this.values.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= Date.now()) {
      this.values.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T): void {
    if (this.ttlMs <= 0) {
      return;
    }
    this.values.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  deletePrefix(prefix: string): void {
    this.version += 1;
    for (const key of [...this.values.keys()]) {
      if (key.startsWith(prefix)) {
        this.values.delete(key);
      }
    }
    // Drop matching in-flight loads too; their version check prevents them
    // from writing a stale value after the invalidation.
    for (const key of [...this.inFlight.keys()]) {
      if (key.startsWith(prefix)) {
        this.inFlight.delete(key);
      }
    }
  }

  clear(): void {
    this.version += 1;
    this.values.clear();
    this.inFlight.clear();
  }

  async getOrLoad<T>(key: string, loader: () => Promise<T>): Promise<T> {
    if (this.ttlMs <= 0) {
      return loader();
    }
    const cached = this.get<T>(key);
    if (cached !== undefined) {
      return cached;
    }
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const version = this.version;
    const promise = loader()
      .then((value) => {
        if (version === this.version) {
          this.set(key, value);
        }
        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });
    this.inFlight.set(key, promise);
    return promise;
  }
}

/** Cache configured by CACHE_TTL_MS; a value of 0 disables caching. */
let sharedReferenceCache: TtlCache | null = null;

/**
 * Shared by all reference-list services so a write in one module (for
 * example assigning user roles in RBAC) can invalidate another module's list.
 */
export function createReferenceCache(): TtlCache {
  if (!sharedReferenceCache) {
    sharedReferenceCache = new TtlCache(loadEnv().CACHE_TTL_MS);
  }
  return sharedReferenceCache;
}
