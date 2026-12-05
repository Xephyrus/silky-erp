/** Tenant-scoped document numbers: time + random suffix to avoid same-ms collisions. */
export function nextDocumentNumber(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}
