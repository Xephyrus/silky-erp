import { describe, expect, it } from 'vitest';
import {
  addIsoDays,
  capacityMinutesForHorizon,
  capacityUtilization,
  isoDateRange,
  normalizeHorizonDays,
  operationCountsTowardCapacityLoad,
  requireIsoDate,
  scheduleOperationsOntoDays,
} from './capacity.util.js';

describe('capacity.util', () => {
  it('normalizeHorizonDays defaults and clamps', () => {
    expect(normalizeHorizonDays(undefined)).toBe(7);
    expect(normalizeHorizonDays(3.9)).toBe(3);
    expect(normalizeHorizonDays(0)).toBe(7);
    expect(normalizeHorizonDays(200)).toBe(90);
  });

  it('requireIsoDate validates calendar dates', () => {
    expect(requireIsoDate('2026-12-11')).toBe('2026-12-11');
    expect(() => requireIsoDate('2026-13-01')).toThrow(/invalid/);
    expect(() => requireIsoDate('nope')).toThrow(/invalid/);
  });

  it('isoDateRange lists consecutive days', () => {
    expect(isoDateRange('2026-12-30', 3)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(addIsoDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('capacityMinutesForHorizon scales daily capacity', () => {
    expect(capacityMinutesForHorizon(480, 7)).toBe(3360);
    expect(capacityMinutesForHorizon(0, 7)).toBe(0);
  });

  it('capacityUtilization is 0 when capacity is 0', () => {
    expect(capacityUtilization(100, 0)).toBe(0);
    expect(capacityUtilization(1680, 3360)).toBe(0.5);
  });

  it('excludes DRAFT WOs and DONE ops from load', () => {
    expect(
      operationCountsTowardCapacityLoad({
        workOrderStatus: 'RELEASED',
        operationStatus: 'PENDING',
      }),
    ).toBe(true);
    expect(
      operationCountsTowardCapacityLoad({
        workOrderStatus: 'DRAFT',
        operationStatus: 'PENDING',
      }),
    ).toBe(false);
    expect(
      operationCountsTowardCapacityLoad({
        workOrderStatus: 'IN_PROGRESS',
        operationStatus: 'DONE',
      }),
    ).toBe(false);
  });

  it('scheduleOperationsOntoDays packs greedily and overflows horizon', () => {
    const packed = scheduleOperationsOntoDays({
      operations: [
        { id: 'a', plannedMinutes: 300 },
        { id: 'b', plannedMinutes: 180 },
        { id: 'c', plannedMinutes: 200 },
        { id: 'd', plannedMinutes: 100 },
      ],
      capacityMinutesPerDay: 480,
      startDate: '2026-12-11',
      horizonDays: 2,
    });
    expect(packed).toEqual([
      { id: 'a', scheduledDate: '2026-12-11' },
      { id: 'b', scheduledDate: '2026-12-11' },
      { id: 'c', scheduledDate: '2026-12-12' },
      { id: 'd', scheduledDate: '2026-12-12' },
    ]);

    const overflow = scheduleOperationsOntoDays({
      operations: [
        { id: 'x', plannedMinutes: 400 },
        { id: 'y', plannedMinutes: 400 },
        { id: 'z', plannedMinutes: 400 },
      ],
      capacityMinutesPerDay: 480,
      startDate: '2026-12-11',
      horizonDays: 2,
    });
    expect(overflow).toEqual([
      { id: 'x', scheduledDate: '2026-12-11' },
      { id: 'y', scheduledDate: '2026-12-12' },
      { id: 'z', scheduledDate: null },
    ]);
  });

  it('scheduleOperationsOntoDays places oversized op alone', () => {
    const packed = scheduleOperationsOntoDays({
      operations: [
        { id: 'big', plannedMinutes: 600 },
        { id: 'small', plannedMinutes: 100 },
      ],
      capacityMinutesPerDay: 480,
      startDate: '2026-12-11',
      horizonDays: 3,
    });
    expect(packed).toEqual([
      { id: 'big', scheduledDate: '2026-12-11' },
      { id: 'small', scheduledDate: '2026-12-12' },
    ]);
  });
});
