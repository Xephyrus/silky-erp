import type { EntityManager } from 'typeorm';
import { SerialNumberStatus } from '@silky/common';
import { ItemEntity, SerialNumberEntity } from '@silky/database';
import { describe, expect, it, vi } from 'vitest';
import { SerialNumberService } from './serial-number.service.js';

describe('SerialNumberService.consumeOutbound', () => {
  it('returns grouped bin/lot allocations for the consumed serial rows', async () => {
    const rows = [
      {
        code: 'SN-2',
        binId: 'bin-b',
        lotCode: 'LOT-2',
        status: SerialNumberStatus.AVAILABLE,
      },
      {
        code: 'SN-1',
        binId: 'bin-a',
        lotCode: 'LOT-1',
        status: SerialNumberStatus.AVAILABLE,
      },
      {
        code: 'SN-3',
        binId: 'bin-b',
        lotCode: 'LOT-2',
        status: SerialNumberStatus.AVAILABLE,
      },
    ];
    const serialRepo = {
      find: vi.fn().mockResolvedValue(rows),
      save: vi.fn().mockResolvedValue(rows),
    };
    const manager = {
      getRepository: (entity: unknown) =>
        entity === ItemEntity
          ? { findOne: vi.fn().mockResolvedValue({ serialTracked: true }) }
          : serialRepo,
    } as unknown as EntityManager;
    const service = new SerialNumberService({} as never, {} as never);

    const allocations = await service.consumeOutbound('tenant-1', {
      itemId: 'item-1',
      warehouseId: 'wh-1',
      quantity: 3,
      serialNumbers: ['SN-1', 'SN-2', 'SN-3'],
      sourceType: 'work_order' as never,
      sourceId: 'wo-1',
      manager,
    });

    expect(allocations).toEqual([
      { binId: 'bin-a', lotCode: 'LOT-1', quantity: 1 },
      { binId: 'bin-b', lotCode: 'LOT-2', quantity: 2 },
    ]);
    expect(serialRepo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          itemId: 'item-1',
          warehouseId: 'wh-1',
        }),
      }),
    );
    expect(
      rows.every((row) => row.status === SerialNumberStatus.CONSUMED),
    ).toBe(true);
  });
});
