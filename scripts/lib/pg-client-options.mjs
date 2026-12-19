/**
 * Build node-postgres Client options for Neon / Aiven / managed Postgres.
 * node-pg ≥8.16 treats sslmode=require as verify-full; strip it when we
 * intentionally use rejectUnauthorized:false (project default for managed TLS).
 */
export function buildPgClientOptions(url, { ssl = true, connectionTimeoutMillis = 15_000 } = {}) {
  let connectionString = url;
  let sslOption = false;

  if (ssl) {
    try {
      const parsed = new URL(url);
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('ssl');
      connectionString = parsed.toString();
    } catch {
      connectionString = url;
    }
    sslOption = { rejectUnauthorized: false };
  }

  return {
    connectionString,
    ssl: sslOption,
    connectionTimeoutMillis,
  };
}
