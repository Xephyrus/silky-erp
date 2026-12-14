import { describe, expect, it } from 'vitest';
import {
  CapacityScheduleMode,
  CapacityScheduleObjective,
} from '@silky/common';
import {
  addIsoDays,
  capacityMinutesForHorizon,
  capacityUtilization,
  isoDateRange,
  normalizeHorizonDays,
  normalizeScheduleMode,
  normalizeScheduleObjective,
  operationCountsTowardCapacityLoad,
  orderWorkOrdersForSchedule,
  parseScheduledSegments,
  requireIsoDate,
  scheduleCapacityOperations,
  scheduleOperationsOntoDays,
  scoreCapacitySchedule,
  serializeScheduledSegments,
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
    expect(packed.map((row) => ({ id: row.id, scheduledDate: row.scheduledDate }))).toEqual([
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
    expect(
      overflow.map((row) => ({ id: row.id, scheduledDate: row.scheduledDate })),
    ).toEqual([
      { id: 'x', scheduledDate: '2026-12-11' },
      { id: 'y', scheduledDate: '2026-12-12' },
      { id: 'z', scheduledDate: null },
    ]);
  });

  it('scheduleOperationsOntoDays places oversized op alone when not splitting', () => {
    const packed = scheduleOperationsOntoDays({
      operations: [
        { id: 'big', plannedMinutes: 600 },
        { id: 'small', plannedMinutes: 100 },
      ],
      capacityMinutesPerDay: 480,
      startDate: '2026-12-11',
      horizonDays: 3,
      allowSplit: false,
    });
    expect(
      packed.map((row) => ({ id: row.id, scheduledDate: row.scheduledDate })),
    ).toEqual([
      { id: 'big', scheduledDate: '2026-12-11' },
      { id: 'small', scheduledDate: '2026-12-12' },
    ]);
  });

  it('splits oversized op across days when allowSplit', () => {
    const packed = scheduleCapacityOperations({
      operations: [
        {
          id: 'big',
          plannedMinutes: 600,
          workOrderId: 'wo1',
          sequence: 10,
          workCenterId: 'wc1',
        },
      ],
      capacityByCenter: { wc1: 480 },
      startDate: '2026-12-11',
      horizonDays: 3,
      mode: CapacityScheduleMode.FORWARD,
      allowSplit: true,
    });
    expect(packed[0]!.scheduledDate).toBe('2026-12-11');
    expect(packed[0]!.scheduledEndDate).toBe('2026-12-12');
    expect(packed[0]!.segments).toEqual([
      { date: '2026-12-11', minutes: 480 },
      { date: '2026-12-12', minutes: 120 },
    ]);
  });

  it('BACKWARD packs from dueDate and respects sequence', () => {
    const packed = scheduleCapacityOperations({
      operations: [
        {
          id: 'op10',
          plannedMinutes: 200,
          workOrderId: 'wo1',
          sequence: 10,
          workCenterId: 'wc1',
          dueDate: '2026-12-13',
        },
        {
          id: 'op20',
          plannedMinutes: 200,
          workOrderId: 'wo1',
          sequence: 20,
          workCenterId: 'wc1',
          dueDate: '2026-12-13',
        },
      ],
      capacityByCenter: { wc1: 480 },
      startDate: '2026-12-11',
      horizonDays: 3,
      mode: CapacityScheduleMode.BACKWARD,
      allowSplit: true,
    });
    const byId = Object.fromEntries(packed.map((row) => [row.id, row]));
    // Higher seq lands on due day first; lower seq ends on/before that start.
    expect(byId.op20!.scheduledDate).toBe('2026-12-13');
    expect(byId.op10!.scheduledEndDate! <= byId.op20!.scheduledDate!).toBe(
      true,
    );
    expect(byId.op10!.scheduledDate).toBe('2026-12-13');
  });

  it('BACKWARD + split fills earlier days toward dueDate', () => {
    const packed = scheduleCapacityOperations({
      operations: [
        {
          id: 'long',
          plannedMinutes: 700,
          workOrderId: 'wo1',
          sequence: 10,
          workCenterId: 'wc1',
          dueDate: '2026-12-13',
        },
      ],
      capacityByCenter: { wc1: 480 },
      startDate: '2026-12-11',
      horizonDays: 3,
      mode: CapacityScheduleMode.BACKWARD,
      allowSplit: true,
    });
    expect(packed[0]!.segments).toEqual([
      { date: '2026-12-12', minutes: 220 },
      { date: '2026-12-13', minutes: 480 },
    ]);
    expect(packed[0]!.scheduledDate).toBe('2026-12-12');
    expect(packed[0]!.scheduledEndDate).toBe('2026-12-13');
  });

  it('normalizes mode and serializes segments', () => {
    expect(normalizeScheduleMode('backward')).toBe(CapacityScheduleMode.BACKWARD);
    expect(normalizeScheduleMode(undefined)).toBe(CapacityScheduleMode.FORWARD);
    expect(() => normalizeScheduleMode('SIDEWAYS')).toThrow(
      'manufacturing.capacity.invalidMode',
    );
    const json = serializeScheduledSegments([
      { date: '2026-12-11', minutes: 100 },
    ]);
    expect(parseScheduledSegments(json)).toEqual([
      { date: '2026-12-11', minutes: 100 },
    ]);
    expect(parseScheduledSegments(null)).toBeNull();
  });

  it('applies changeover minutes between different WOs on the same WC', () => {
    const packed = scheduleCapacityOperations({
      operations: [
        {
          id: 'a',
          plannedMinutes: 100,
          workOrderId: 'wo1',
          sequence: 10,
          workCenterId: 'wc1',
        },
        {
          id: 'b',
          plannedMinutes: 100,
          workOrderId: 'wo2',
          sequence: 10,
          workCenterId: 'wc1',
        },
      ],
      capacityByCenter: { wc1: 480 },
      changeoverByCenter: { wc1: 30 },
      startDate: '2026-12-11',
      horizonDays: 1,
      mode: CapacityScheduleMode.FORWARD,
      allowSplit: true,
    });
    const byId = Object.fromEntries(packed.map((row) => [row.id, row]));
    expect(byId.a!.changeoverMinutesApplied).toBe(0);
    expect(byId.b!.changeoverMinutesApplied).toBe(30);
    expect(
      byId.b!.segments!.reduce((sum, seg) => sum + seg.minutes, 0),
    ).toBe(130);
  });

  it('prefers FG→FG matrix rules over WC default changeover', () => {
    const packed = scheduleCapacityOperations({
      operations: [
        {
          id: 'a',
          plannedMinutes: 50,
          workOrderId: 'wo1',
          itemId: 'item-a',
          sequence: 10,
          workCenterId: 'wc1',
        },
        {
          id: 'b',
          plannedMinutes: 50,
          workOrderId: 'wo2',
          itemId: 'item-b',
          sequence: 10,
          workCenterId: 'wc1',
        },
      ],
      capacityByCenter: { wc1: 480 },
      changeoverByCenter: { wc1: 99 },
      changeoverRulesByCenter: {
        wc1: [{ fromItemId: 'item-a', toItemId: 'item-b', minutes: 12 }],
      },
      startDate: '2026-12-11',
      horizonDays: 1,
      mode: CapacityScheduleMode.FORWARD,
      allowSplit: true,
    });
    const byId = Object.fromEntries(packed.map((row) => [row.id, row]));
    expect(byId.a!.changeoverMinutesApplied).toBe(0);
    expect(byId.b!.changeoverMinutesApplied).toBe(12);
  });

  it('BACKWARD uses chronological changeover direction (earlier→later)', () => {
    // Pack order: wo-a first (later on timeline, item-b), then wo-b (earlier, item-a).
    // Chronological transition is A→B = 10, not B→A = 40.
    const packed = scheduleCapacityOperations({
      operations: [
        {
          id: 'later',
          plannedMinutes: 50,
          workOrderId: 'wo-a',
          itemId: 'item-b',
          sequence: 10,
          workCenterId: 'wc1',
          dueDate: '2026-12-11',
        },
        {
          id: 'earlier',
          plannedMinutes: 50,
          workOrderId: 'wo-b',
          itemId: 'item-a',
          sequence: 10,
          workCenterId: 'wc1',
          dueDate: '2026-12-11',
        },
      ],
      capacityByCenter: { wc1: 480 },
      changeoverByCenter: { wc1: 99 },
      changeoverRulesByCenter: {
        wc1: [
          { fromItemId: 'item-a', toItemId: 'item-b', minutes: 10 },
          { fromItemId: 'item-b', toItemId: 'item-a', minutes: 40 },
        ],
      },
      startDate: '2026-12-11',
      horizonDays: 1,
      mode: CapacityScheduleMode.BACKWARD,
      allowSplit: true,
      workOrderOrder: ['wo-a', 'wo-b'],
    });
    const byId = Object.fromEntries(packed.map((row) => [row.id, row]));
    expect(byId.later!.changeoverMinutesApplied).toBe(0);
    expect(byId.earlier!.changeoverMinutesApplied).toBe(10);
  });

  it('normalizeScheduleObjective accepts SEQUENCE/DUE_DATE/MIN_CHANGEOVER', () => {
    expect(normalizeScheduleObjective(undefined)).toBe(
      CapacityScheduleObjective.SEQUENCE,
    );
    expect(normalizeScheduleObjective('due_date')).toBe(
      CapacityScheduleObjective.DUE_DATE,
    );
    expect(normalizeScheduleObjective('MIN_CHANGEOVER')).toBe(
      CapacityScheduleObjective.MIN_CHANGEOVER,
    );
    expect(() => normalizeScheduleObjective('NOPE')).toThrow(/invalidObjective/);
  });

  it('orderWorkOrdersForSchedule sorts by due date then nearest changeover', () => {
    const dueOrdered = orderWorkOrdersForSchedule({
      workOrders: [
        { workOrderId: 'wo-b', dueDate: '2026-12-20', itemId: 'b' },
        { workOrderId: 'wo-a', dueDate: '2026-12-10', itemId: 'a' },
        { workOrderId: 'wo-c', dueDate: null, itemId: 'c' },
      ],
      objective: CapacityScheduleObjective.DUE_DATE,
    });
    expect(dueOrdered).toEqual(['wo-a', 'wo-b', 'wo-c']);

    const changeoverOrdered = orderWorkOrdersForSchedule({
      workOrders: [
        { workOrderId: 'wo1', dueDate: '2026-12-10', itemId: 'A' },
        { workOrderId: 'wo2', dueDate: '2026-12-11', itemId: 'B' },
        { workOrderId: 'wo3', dueDate: '2026-12-12', itemId: 'A' },
      ],
      objective: CapacityScheduleObjective.MIN_CHANGEOVER,
      changeoverByCenter: { wc1: 30 },
      changeoverRulesByCenter: {
        wc1: [{ fromItemId: 'A', toItemId: 'A', minutes: 0 }],
      },
      primaryCenterByWorkOrder: {
        wo1: 'wc1',
        wo2: 'wc1',
        wo3: 'wc1',
      },
    });
    expect(changeoverOrdered[0]).toBe('wo1');
    expect(changeoverOrdered[1]).toBe('wo3');
    expect(changeoverOrdered[2]).toBe('wo2');
  });

  it('workOrderOrder changes packing precedence and score prefers fewer changeovers', () => {
    const ops = [
      {
        id: 'a',
        plannedMinutes: 100,
        workOrderId: 'wo-a',
        itemId: 'A',
        sequence: 10,
        workCenterId: 'wc1',
        dueDate: '2026-12-11',
      },
      {
        id: 'b',
        plannedMinutes: 100,
        workOrderId: 'wo-b',
        itemId: 'B',
        sequence: 10,
        workCenterId: 'wc1',
        dueDate: '2026-12-11',
      },
      {
        id: 'c',
        plannedMinutes: 100,
        workOrderId: 'wo-c',
        itemId: 'A',
        sequence: 10,
        workCenterId: 'wc1',
        dueDate: '2026-12-11',
      },
    ];
    const common = {
      capacityByCenter: { wc1: 480 },
      changeoverByCenter: { wc1: 30 },
      changeoverRulesByCenter: {
        wc1: [{ fromItemId: 'A', toItemId: 'A', minutes: 0 }],
      },
      startDate: '2026-12-11',
      horizonDays: 1,
      mode: CapacityScheduleMode.FORWARD,
      allowSplit: true,
    };
    const seqPacked = scheduleCapacityOperations({
      ...common,
      operations: ops,
      workOrderOrder: ['wo-a', 'wo-b', 'wo-c'],
    });
    const nnPacked = scheduleCapacityOperations({
      ...common,
      operations: ops,
      workOrderOrder: ['wo-a', 'wo-c', 'wo-b'],
    });
    const seqScore = scoreCapacitySchedule({
      operations: ops,
      results: seqPacked,
    });
    const nnScore = scoreCapacitySchedule({
      operations: ops,
      results: nnPacked,
    });
    expect(nnScore.changeoverMinutes).toBeLessThan(seqScore.changeoverMinutes);
    expect(nnScore.score).toBeLessThan(seqScore.score);
  });

  it('scoreCapacitySchedule uses real dueDate (not pack clamp)', () => {
    const operations = [
      {
        id: 'op1',
        plannedMinutes: 60,
        workOrderId: 'wo1',
        dueDate: '2026-12-20',
        workCenterId: 'wc1',
        sequence: 10,
      },
    ];
    // Packed at horizon end while real due is later → on time.
    const onTime = scoreCapacitySchedule({
      operations,
      results: [
        {
          id: 'op1',
          scheduledDate: '2026-12-17',
          scheduledEndDate: '2026-12-17',
          segments: [{ date: '2026-12-17', minutes: 60 }],
          changeoverMinutesApplied: 0,
        },
      ],
    });
    expect(onTime.tardinessDays).toBe(0);

    // Packed after real due → tardiness counts calendar days late.
    const late = scoreCapacitySchedule({
      operations: [{ ...operations[0]!, dueDate: '2026-12-11' }],
      results: [
        {
          id: 'op1',
          scheduledDate: '2026-12-14',
          scheduledEndDate: '2026-12-14',
          segments: [{ date: '2026-12-14', minutes: 60 }],
          changeoverMinutesApplied: 0,
        },
      ],
    });
    expect(late.tardinessDays).toBe(3);
  });
});
