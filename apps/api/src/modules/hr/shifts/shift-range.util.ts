export type ShiftCompareRange = {
  from: string;
  to: string;
};

/**
 * Intersect a requested shift-compare window with an employee's employment
 * dates and an optional maximum work date. Used by payroll so pre-hire,
 * post-termination and not-yet-completed days never become missing punches.
 */
export function effectiveShiftRange(input: {
  from: string;
  to: string;
  hireDate?: string | null;
  terminationDate?: string | null;
  maxDate?: string | null;
}): ShiftCompareRange | null {
  let from = input.from;
  let to = input.to;
  if (input.hireDate && input.hireDate > from) {
    from = input.hireDate;
  }
  if (input.terminationDate && input.terminationDate < to) {
    to = input.terminationDate;
  }
  if (input.maxDate && input.maxDate < to) {
    to = input.maxDate;
  }
  return from <= to ? { from, to } : null;
}
