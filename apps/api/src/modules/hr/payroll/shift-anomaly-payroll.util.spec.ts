import { LeaveDaySession } from '@silky/common';
import { describe, expect, it } from 'vitest';
import {
  aggregateShiftAnomalyMinutes,
  anomalyMinutesForRow,
  leaveCoverageForWorkDate,
  leaveFractionForWorkDate,
  workDateOverlapsLeave,
} from './shift-anomaly-payroll.util.js';

describe('shift-anomaly-payroll', () => {
  it('counts late/early minutes and full expected for missing kinds', () => {
    expect(
      anomalyMinutesForRow({
        kind: 'LATE',
        lateMinutes: 15,
        earlyLeaveMinutes: 0,
        expectedMinutes: 480,
      }),
    ).toBe(15);
    expect(
      anomalyMinutesForRow({
        kind: 'LATE_AND_EARLY',
        lateMinutes: 10,
        earlyLeaveMinutes: 20,
        expectedMinutes: 480,
      }),
    ).toBe(30);
    expect(
      anomalyMinutesForRow({
        kind: 'NO_PUNCH',
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        expectedMinutes: 480,
      }),
    ).toBe(480);
    expect(
      anomalyMinutesForRow({
        kind: 'MISSING_OUT',
        lateMinutes: 30,
        earlyLeaveMinutes: 0,
        expectedMinutes: 480,
      }),
    ).toBe(480);
    expect(
      anomalyMinutesForRow({
        kind: 'OK',
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        expectedMinutes: 480,
      }),
    ).toBe(0);
  });

  it('detects leave overlap on work date', () => {
    expect(
      workDateOverlapsLeave('2024-01-15', [{ startDate: '2024-01-10', endDate: '2024-01-16' }]),
    ).toBe(true);
    expect(
      workDateOverlapsLeave('2024-01-17', [{ startDate: '2024-01-10', endDate: '2024-01-16' }]),
    ).toBe(false);
  });

  it('prorates partial-day FULL leave for missing-punch kinds only', () => {
    expect(
      leaveFractionForWorkDate('2024-01-10', [
        { startDate: '2024-01-10', endDate: '2024-01-10', days: 0.5 },
      ]),
    ).toBe(0.5);
    expect(
      leaveFractionForWorkDate('2024-01-11', [
        { startDate: '2024-01-10', endDate: '2024-01-11', days: 1 },
      ]),
    ).toBe(0.5);
    expect(
      anomalyMinutesForRow(
        { kind: 'NO_PUNCH', lateMinutes: 0, earlyLeaveMinutes: 0, expectedMinutes: 480 },
        0.5,
      ),
    ).toBe(240);
    expect(
      anomalyMinutesForRow(
        { kind: 'MISSING_OUT', lateMinutes: 0, earlyLeaveMinutes: 0, expectedMinutes: 480 },
        0.5,
      ),
    ).toBe(240);
    expect(
      anomalyMinutesForRow(
        { kind: 'LATE', lateMinutes: 15, earlyLeaveMinutes: 0, expectedMinutes: 480 },
        0.5,
      ),
    ).toBe(15);
    expect(
      anomalyMinutesForRow(
        { kind: 'NO_PUNCH', lateMinutes: 0, earlyLeaveMinutes: 0, expectedMinutes: 480 },
        1,
      ),
    ).toBe(0);
  });

  it('waives late on AM half-day and early on PM half-day', () => {
    const am = leaveCoverageForWorkDate('2024-01-10', [
      {
        startDate: '2024-01-10',
        endDate: '2024-01-10',
        days: 0.5,
        session: LeaveDaySession.AM,
      },
    ]);
    expect(am).toEqual({ fraction: 0.5, session: LeaveDaySession.AM });
  expect(
    anomalyMinutesForRow(
      { kind: 'LATE', lateMinutes: 15, earlyLeaveMinutes: 0, expectedMinutes: 480 },
      am,
    ),
  ).toBe(0);
  expect(
    anomalyMinutesForRow(
      { kind: 'LATE', lateMinutes: 300, earlyLeaveMinutes: 0, expectedMinutes: 480 },
      am,
    ),
  ).toBe(60);
  expect(
    anomalyMinutesForRow(
      { kind: 'EARLY_LEAVE', lateMinutes: 0, earlyLeaveMinutes: 20, expectedMinutes: 480 },
      am,
    ),
  ).toBe(20);
  expect(
    anomalyMinutesForRow(
      { kind: 'LATE_AND_EARLY', lateMinutes: 300, earlyLeaveMinutes: 500, expectedMinutes: 480 },
      am,
    ),
  ).toBe(560);
    expect(
      anomalyMinutesForRow(
        { kind: 'LATE_AND_EARLY', lateMinutes: 15, earlyLeaveMinutes: 20, expectedMinutes: 480 },
        am,
      ),
    ).toBe(20);
    expect(
      anomalyMinutesForRow(
        { kind: 'NO_PUNCH', lateMinutes: 0, earlyLeaveMinutes: 0, expectedMinutes: 480 },
        am,
      ),
    ).toBe(240);

    const pm = leaveCoverageForWorkDate('2024-01-10', [
      {
        startDate: '2024-01-10',
        endDate: '2024-01-10',
        days: 0.5,
        session: LeaveDaySession.PM,
      },
    ]);
    expect(pm).toEqual({ fraction: 0.5, session: LeaveDaySession.PM });
  expect(
    anomalyMinutesForRow(
      { kind: 'LATE', lateMinutes: 15, earlyLeaveMinutes: 0, expectedMinutes: 480 },
      pm,
    ),
  ).toBe(15);
  expect(
    anomalyMinutesForRow(
      { kind: 'LATE', lateMinutes: 300, earlyLeaveMinutes: 0, expectedMinutes: 480 },
      pm,
    ),
  ).toBe(300);
  expect(
    anomalyMinutesForRow(
      { kind: 'EARLY_LEAVE', lateMinutes: 0, earlyLeaveMinutes: 20, expectedMinutes: 480 },
      pm,
    ),
  ).toBe(0);
  expect(
    anomalyMinutesForRow(
      { kind: 'EARLY_LEAVE', lateMinutes: 0, earlyLeaveMinutes: 300, expectedMinutes: 480 },
      pm,
    ),
  ).toBe(60);
    expect(
      anomalyMinutesForRow(
        { kind: 'LATE_AND_EARLY', lateMinutes: 15, earlyLeaveMinutes: 20, expectedMinutes: 480 },
      pm,
    ),
  ).toBe(15);
  expect(
    anomalyMinutesForRow(
      { kind: 'LATE_AND_EARLY', lateMinutes: 300, earlyLeaveMinutes: 300, expectedMinutes: 480 },
      pm,
    ),
  ).toBe(360);
  });

  it('treats AM+PM on the same day as a full waive', () => {
    const coverage = leaveCoverageForWorkDate('2024-01-10', [
      {
        startDate: '2024-01-10',
        endDate: '2024-01-10',
        days: 0.5,
        session: LeaveDaySession.AM,
      },
      {
        startDate: '2024-01-10',
        endDate: '2024-01-10',
        days: 0.5,
        session: LeaveDaySession.PM,
      },
    ]);
    expect(coverage).toEqual({ fraction: 1, session: LeaveDaySession.FULL });
    expect(
      anomalyMinutesForRow(
        { kind: 'LATE_AND_EARLY', lateMinutes: 15, earlyLeaveMinutes: 20, expectedMinutes: 480 },
        coverage,
      ),
    ).toBe(0);
  });

  it('aggregates minutes with per-row deduct flag and leave waiver', () => {
    const leaveRangesByEmployee = new Map([
      ['e1', [{ startDate: '2024-01-10', endDate: '2024-01-10', days: 1 }]],
      [
        'e3',
        [
          {
            startDate: '2024-01-10',
            endDate: '2024-01-10',
            days: 0.5,
            session: LeaveDaySession.AM,
          },
        ],
      ],
    ]);
    const totals = aggregateShiftAnomalyMinutes({
      rows: [
        {
          employeeId: 'e1',
          workDate: '2024-01-09',
          shiftId: 's1',
          kind: 'LATE',
          lateMinutes: 15,
          earlyLeaveMinutes: 0,
          expectedMinutes: 480,
          payrollDeductAnomalies: true,
        },
        {
          employeeId: 'e1',
          workDate: '2024-01-10',
          shiftId: 's1',
          kind: 'NO_PUNCH',
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          expectedMinutes: 480,
          payrollDeductAnomalies: true,
        },
        {
          employeeId: 'e1',
          workDate: '2024-01-11',
          shiftId: 's2',
          kind: 'LATE',
          lateMinutes: 60,
          earlyLeaveMinutes: 0,
          expectedMinutes: 480,
          payrollDeductAnomalies: false,
        },
        {
          employeeId: 'e2',
          workDate: '2024-01-09',
          shiftId: 's1',
          kind: 'NO_PUNCH',
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          expectedMinutes: 420,
          payrollDeductAnomalies: true,
        },
        {
          employeeId: 'e3',
          workDate: '2024-01-10',
          shiftId: 's1',
          kind: 'LATE',
          lateMinutes: 30,
          earlyLeaveMinutes: 0,
          expectedMinutes: 480,
          payrollDeductAnomalies: true,
        },
      ],
      leaveRangesByEmployee,
    });
    expect(totals.get('e1')).toBe(15);
    expect(totals.get('e2')).toBe(420);
    expect(totals.has('e3')).toBe(false);
  });
});
