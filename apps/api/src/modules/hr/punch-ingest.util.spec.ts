import { describe, expect, it } from 'vitest';
import {
  parsePunchCsv,
  parsePunchRowInput,
  uniqueEmployeeWorkDates,
  workDateFromPunchedAt,
} from './punch-ingest.util.js';

describe('workDateFromPunchedAt', () => {
  it('uses the business timezone calendar date', () => {
    expect(workDateFromPunchedAt(new Date('2026-06-15T08:30:00.000Z'))).toBe(
      '2026-06-15',
    );
    expect(workDateFromPunchedAt(new Date('2026-06-14T23:30:00.000Z'))).toBe(
      '2026-06-15',
    );
  });
});

describe('parsePunchRowInput', () => {
  it('normalizes code and external key', () => {
    const row = parsePunchRowInput(
      {
        employeeCode: ' emp-01 ',
        punchedAt: '2026-06-15T09:00:00.000Z',
        externalKey: '  k1  ',
      },
      3,
    );
    expect(row.employeeCode).toBe('EMP-01');
    expect(row.workDate).toBe('2026-06-15');
    expect(row.externalKey).toBe('k1');
    expect(row.line).toBe(3);
  });

  it('rejects missing code / bad datetime', () => {
    expect(() =>
      parsePunchRowInput({ employeeCode: '', punchedAt: '2026-01-01T00:00:00Z' }, 1),
    ).toThrow('hr.punch.employeeCodeRequired');
    expect(() =>
      parsePunchRowInput({ employeeCode: 'E1', punchedAt: 'not-a-date' }, 2),
    ).toThrow('hr.punch.invalidPunchedAt');
  });
});

describe('parsePunchCsv', () => {
  it('skips header and blank lines', () => {
    const { rows, errors } = parsePunchCsv(
      [
        'employeeCode,punchedAt,externalKey',
        '',
        'E1,2026-06-15T08:00:00.000Z,a',
        'E1,2026-06-15T18:00:00.000Z,b',
        'bad-row-only-code',
      ].join('\n'),
    );
    expect(rows).toHaveLength(2);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(5);
  });
});

describe('uniqueEmployeeWorkDates', () => {
  it('dedupes same employee+day', () => {
    expect(
      uniqueEmployeeWorkDates([
        { employeeCode: 'E1', workDate: '2026-06-15' },
        { employeeCode: 'E1', workDate: '2026-06-15' },
        { employeeCode: 'E2', workDate: '2026-06-15' },
      ]),
    ).toEqual([
      { employeeCode: 'E1', workDate: '2026-06-15' },
      { employeeCode: 'E2', workDate: '2026-06-15' },
    ]);
  });
});
