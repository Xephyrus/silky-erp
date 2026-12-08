/** Detect Postgres / SQLite unique-constraint failures across drivers. */
export function isUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const anyErr = err as {
    code?: string;
    driverError?: { code?: string; message?: string };
    message?: string;
  };
  const code = anyErr.code ?? anyErr.driverError?.code;
  if (
    code === '23505' ||
    code === 'SQLITE_CONSTRAINT' ||
    code === 'SQLITE_CONSTRAINT_UNIQUE'
  ) {
    return true;
  }
  const msg = String(anyErr.message ?? anyErr.driverError?.message ?? '');
  return /unique|duplicate/i.test(msg);
}
