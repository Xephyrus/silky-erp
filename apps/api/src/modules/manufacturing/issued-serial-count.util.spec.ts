import type { EntityManager } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { expectedIssuedSerialCount } from './issued-serial-count.util.js';

describe('expectedIssuedSerialCount', () => {
  it('sums tracked items and tolerates fractional legacy issued quantities', async () => {
    const manager = {
      getRepository: () => ({
        find: async () => [
          { id: 'tracked', serialTracked: true },
          { id: 'plain', serialTracked: false },
        ],
      }),
    } as unknown as EntityManager;

    await expect(
      expectedIssuedSerialCount(
        'tenant-1',
        new Map([
          ['tracked', 1.5],
          ['plain', 9],
          ['missing', 4],
        ]),
        manager,
      ),
    ).resolves.toBe(1.5);
  });
});
