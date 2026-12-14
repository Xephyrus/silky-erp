import { describe, expect, it } from 'vitest';
import {
  collectPunchesForShiftDay,
  evaluateShiftDay,
  expectedMinutes,
  isOvernightShift,
  isWorkday,
  parseHhMm,
  resolveShiftForDay,
  shiftWindowBounds,
} from './shift-attendance.util.js';

const dayShift = {
  startTime: '09:00',
  endTime: '18:00',
  breakMinutes: 60,
  lateGraceMinutes: 0,
  earlyLeaveGraceMinutes: 0,
  workWeekdays: 31, // Mon–Fri
};

describe('parseHhMm / expectedMinutes / isWorkday', () => {
  it('parses HH:mm', () => {
    expect(parseHhMm('09:00')).toBe(540);
    expect(parseHhMm('18:30')).toBe(1110);
    expect(parseHhMm('9:00')).toBeNull();
  });

  it('computes expected minutes overnight-aware', () => {
    expect(expectedMinutes('09:00', '18:00', 60)).toBe(480);
    expect(expectedMinutes('22:00', '06:00', 0)).toBe(480);
    expect(isOvernightShift('22:00', '06:00')).toBe(true);
    expect(isOvernightShift('09:00', '18:00')).toBe(false);
  });

  it('weekday bitmask (Mon–Fri)', () => {
    expect(isWorkday(31, '2026-12-14')).toBe(true); // Mon
    expect(isWorkday(31, '2026-12-19')).toBe(false); // Sat
    expect(isWorkday(31, '2026-12-20')).toBe(false); // Sun
  });
});

describe('evaluateShiftDay', () => {
  it('marks OFF on non-workday', () => {
    const result = evaluateShiftDay({
      shift: dayShift,
      workDate: '2026-12-19',
      timeZone: 'UTC',
      punches: [new Date('2026-12-19T01:00:00.000Z')],
    });
    expect(result.kind).toBe('OFF');
    expect(result.expectedMinutes).toBe(0);
  });

  it('marks NO_PUNCH when empty', () => {
    expect(
      evaluateShiftDay({
        shift: dayShift,
        workDate: '2026-12-14',
        timeZone: 'UTC',
        punches: [],
      }).kind,
    ).toBe('NO_PUNCH');
  });

  it('marks MISSING_OUT for single punch', () => {
    expect(
      evaluateShiftDay({
        shift: dayShift,
        workDate: '2026-12-14',
        timeZone: 'UTC',
        punches: [new Date('2026-12-14T01:00:00.000Z')],
      }).kind,
    ).toBe('MISSING_OUT');
  });

  it('detects LATE beyond grace (UTC wall clock)', () => {
    const result = evaluateShiftDay({
      shift: dayShift,
      workDate: '2026-12-14',
      timeZone: 'UTC',
      punches: [
        new Date('2026-12-14T09:15:00.000Z'),
        new Date('2026-12-14T18:00:00.000Z'),
      ],
    });
    expect(result.kind).toBe('LATE');
    expect(result.lateMinutes).toBe(15);
  });

  it('detects EARLY_LEAVE (UTC wall clock)', () => {
    const result = evaluateShiftDay({
      shift: dayShift,
      workDate: '2026-12-14',
      timeZone: 'UTC',
      punches: [
        new Date('2026-12-14T09:00:00.000Z'),
        new Date('2026-12-14T17:30:00.000Z'),
      ],
    });
    expect(result.kind).toBe('EARLY_LEAVE');
    expect(result.earlyLeaveMinutes).toBe(30);
  });

  it('respects late grace', () => {
    const result = evaluateShiftDay({
      shift: { ...dayShift, lateGraceMinutes: 15 },
      workDate: '2026-12-14',
      timeZone: 'UTC',
      punches: [
        new Date('2026-12-14T09:10:00.000Z'),
        new Date('2026-12-14T18:00:00.000Z'),
      ],
    });
    expect(result.kind).toBe('OK');
    expect(result.lateMinutes).toBe(0);
  });

  it('handles overnight shift across midnight (UTC)', () => {
    const result = evaluateShiftDay({
      shift: {
        startTime: '22:00',
        endTime: '06:00',
        breakMinutes: 0,
        lateGraceMinutes: 0,
        earlyLeaveGraceMinutes: 0,
        workWeekdays: 31,
      },
      workDate: '2026-12-14',
      timeZone: 'UTC',
      punches: [
        new Date('2026-12-14T22:00:00.000Z'),
        new Date('2026-12-15T06:00:00.000Z'),
      ],
    });
    expect(result.kind).toBe('OK');
    expect(result.expectedMinutes).toBe(480);
  });

  it('interprets shift HH:mm in Asia/Shanghai against real offsets', () => {
    // 09:00 Shanghai = 01:00Z; late by 15 → 01:15Z; end 18:00 = 10:00Z
    const result = evaluateShiftDay({
      shift: dayShift,
      workDate: '2026-12-14',
      timeZone: 'Asia/Shanghai',
      punches: [
        new Date('2026-12-14T01:15:00.000Z'),
        new Date('2026-12-14T10:00:00.000Z'),
      ],
    });
    expect(result.kind).toBe('LATE');
    expect(result.lateMinutes).toBe(15);
  });

  it('roster ignoreWeekdayMask evaluates weekend as workday', () => {
    const result = evaluateShiftDay({
      shift: dayShift,
      workDate: '2026-12-19', // Sat
      timeZone: 'UTC',
      ignoreWeekdayMask: true,
      punches: [
        new Date('2026-12-19T09:00:00.000Z'),
        new Date('2026-12-19T18:00:00.000Z'),
      ],
    });
    expect(result.kind).toBe('OK');
  });
});

describe('collectPunchesForShiftDay', () => {
  it('pulls overnight out-punch from the next calendar day', () => {
    const night = {
      startTime: '22:00',
      endTime: '06:00',
    };
    const collected = collectPunchesForShiftDay({
      workDate: '2026-12-14',
      shift: night,
      timeZone: 'Asia/Shanghai',
      punches: [
        new Date('2026-12-14T14:00:00.000Z'), // 22:00 Shanghai
        new Date('2026-12-14T22:00:00.000Z'), // 06:00 Shanghai next day
        new Date('2026-12-15T01:00:00.000Z'), // 09:00 Shanghai next day (outside pad? 6h after end=12:00Z... end is 22:00Z Dec14, +6h = 04:00Z Dec15). 01:00Z is within pad
      ],
    });
    expect(collected[0]!.toISOString()).toBe('2026-12-14T14:00:00.000Z');
    expect(collected[1]!.toISOString()).toBe('2026-12-14T22:00:00.000Z');
  });

  it('shiftWindowBounds adds a day for overnight end', () => {
    const bounds = shiftWindowBounds({
      workDate: '2026-12-14',
      startTime: '22:00',
      endTime: '06:00',
      timeZone: 'UTC',
    });
    expect(bounds!.start.toISOString()).toBe('2026-12-14T22:00:00.000Z');
    expect(bounds!.end.toISOString()).toBe('2026-12-15T06:00:00.000Z');
  });
});

describe('resolveShiftForDay', () => {
  it('prefers roster over default; null roster = OFF', () => {
    expect(
      resolveShiftForDay({
        hasRoster: true,
        rosterShiftId: 's-night',
        defaultShiftId: 's-day',
      }),
    ).toEqual({
      source: 'ROSTER',
      shiftId: 's-night',
      ignoreWeekdayMask: true,
    });
    expect(
      resolveShiftForDay({
        hasRoster: true,
        rosterShiftId: null,
        defaultShiftId: 's-day',
      }),
    ).toEqual({ source: 'OFF', shiftId: null, ignoreWeekdayMask: true });
  });

  it('falls back to default then NO_SHIFT', () => {
    expect(
      resolveShiftForDay({
        hasRoster: false,
        rosterShiftId: undefined,
        defaultShiftId: 's-day',
      }),
    ).toEqual({
      source: 'DEFAULT',
      shiftId: 's-day',
      ignoreWeekdayMask: false,
    });
    expect(
      resolveShiftForDay({
        hasRoster: false,
        rosterShiftId: undefined,
        defaultShiftId: null,
      }),
    ).toEqual({ source: 'NO_SHIFT', shiftId: null, ignoreWeekdayMask: false });
  });
});
