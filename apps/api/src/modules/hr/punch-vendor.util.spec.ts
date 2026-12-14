import { describe, expect, it } from 'vitest';
import { PunchVendorFormat } from '@silky/common';
import {
  devicePunchSource,
  normalizeVendorFormat,
  parseAttlogText,
  parseHikJson,
  parseVendorPunchPayload,
} from './punch-vendor.util.js';

describe('punch-vendor.util', () => {
  it('normalizes vendor formats and device source', () => {
    expect(normalizeVendorFormat('attlog')).toBe(PunchVendorFormat.ATTLOG);
    expect(normalizeVendorFormat(undefined)).toBe(PunchVendorFormat.GENERIC);
    expect(() => normalizeVendorFormat('FOO')).toThrow(
      'hr.punch.invalidVendorFormat',
    );
    expect(devicePunchSource('gate-a')).toBe('DEVICE:GATE-A');
  });

  it('parses ATTLOG date+time lines as business-TZ wall clock', () => {
    const { rows, errors } = parseAttlogText(
      ['E001 2026-12-03 09:30:00 1 0 0 0', 'E001 2026-12-03 18:00:00 1 0 0 0'].join(
        '\n',
      ),
    );
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0].employeeCode).toBe('E001');
    // Asia/Shanghai 09:30 → 01:30Z
    expect(rows[0].punchedAt.toISOString()).toBe('2026-12-03T01:30:00.000Z');
    expect(rows[0].externalKey).toBe('attlog:E001:2026-12-03T01:30:00.000Z');
    expect(rows[1].punchedAt.toISOString()).toBe('2026-12-03T10:00:00.000Z');
  });

  it('parses ATTLOG ISO datetime single-field lines', () => {
    const { rows, errors } = parseAttlogText('E002 2026-12-03T10:00:00.000Z');
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0].employeeCode).toBe('E002');
    expect(rows[0].workDate).toBe('2026-12-03');
  });

  it('parses HIK_JSON AccessControllerEvent and events[]', () => {
    const single = parseHikJson({
      AccessControllerEvent: {
        employeeNoString: 'E003',
        time: '2026-12-03T09:30:00.000Z',
        serialNo: 42,
      },
    });
    expect(single.errors).toEqual([]);
    expect(single.rows).toHaveLength(1);
    expect(single.rows[0].employeeCode).toBe('E003');
    expect(single.rows[0].externalKey).toBe('hik:42');

    const multi = parseHikJson({
      events: [
        {
          employeeCode: 'E004',
          time: '2026-12-03T18:00:00.000Z',
          eventId: 'ev-1',
        },
      ],
    });
    expect(multi.errors).toEqual([]);
    expect(multi.rows[0].externalKey).toBe('hik:ev-1');
  });

  it('dispatches GENERIC csv via parseVendorPunchPayload', () => {
    const { rows, errors } = parseVendorPunchPayload(PunchVendorFormat.GENERIC, {
      csv: 'employeeCode,punchedAt,externalKey\nE005,2026-12-03T09:00:00.000Z,k1\n',
    });
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0].employeeCode).toBe('E005');
    expect(rows[0].externalKey).toBe('k1');
  });
});
