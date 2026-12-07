import { describe, expect, it } from 'vitest';
import { TtlCache } from './ttl-cache.js';

describe('ttl-cache', () => {
  it('serves a cached value until the TTL expires', async () => {
    const cache = new TtlCache(50);
    let loads = 0;
    const load = async () => {
      loads += 1;
      return ['a'];
    };

    expect(await cache.getOrLoad('items:t1', load)).toEqual(['a']);
    expect(await cache.getOrLoad('items:t1', load)).toEqual(['a']);
    expect(loads).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(await cache.getOrLoad('items:t1', load)).toEqual(['a']);
    expect(loads).toBe(2);
  });

  it('dedupes concurrent misses', async () => {
    const cache = new TtlCache(1_000);
    let loads = 0;
    let release!: (value: string[]) => void;
    const pending = new Promise<string[]>((resolve) => {
      release = resolve;
    });
    const load = async () => {
      loads += 1;
      return pending;
    };

    const first = cache.getOrLoad('vendors:t1', load);
    const second = cache.getOrLoad('vendors:t1', load);
    release(['v']);

    expect(await first).toEqual(['v']);
    expect(await second).toEqual(['v']);
    expect(loads).toBe(1);
  });

  it('invalidates by prefix and does not let an old in-flight load repopulate', async () => {
    const cache = new TtlCache(1_000);
    let releaseFirst!: (value: string[]) => void;
    const firstLoad = cache.getOrLoad(
      'customers:t1:active',
      () =>
        new Promise<string[]>((resolve) => {
          releaseFirst = resolve;
        }),
    );

    cache.deletePrefix('customers:t1:');
    releaseFirst(['stale']);
    expect(await firstLoad).toEqual(['stale']);

    const fresh = await cache.getOrLoad('customers:t1:active', async () => ['fresh']);
    expect(fresh).toEqual(['fresh']);
  });

  it('bypasses the cache when TTL is zero', async () => {
    const cache = new TtlCache(0);
    let loads = 0;
    const load = async () => {
      loads += 1;
      return loads;
    };

    expect(await cache.getOrLoad('x', load)).toBe(1);
    expect(await cache.getOrLoad('x', load)).toBe(2);
  });
});
