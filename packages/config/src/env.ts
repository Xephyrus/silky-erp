import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3333),
    API_PREFIX: z.string().default('/api/v1'),
    DB_TYPE: z.enum(['sqlite', 'postgres']).default('sqlite'),
    SQLITE_PATH: z.string().default('./data/silky-local.sqlite'),
    /** Neon / Postgres connection URL. Required when DB_TYPE=postgres. */
    DATABASE_URL: z.string().optional(),
    DB_SSL: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    JWT_SECRET: z.string().min(16).default('dev-only-change-me-32b'),
    /** Access token TTL (e.g. 15m, 1h). */
    JWT_EXPIRES_IN: z.string().default('15m'),
    /** Refresh token TTL (e.g. 7d). */
    JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
    CORS_ORIGIN: z.string().default('http://localhost:3000'),
    WEB_URL: z.string().default('http://localhost:3000'),
  })
  .superRefine((value, ctx) => {
    if (value.DB_TYPE === 'postgres' && !value.DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL is required when DB_TYPE=postgres',
      });
    }
  });

export type SilkyEnv = z.infer<typeof envSchema>;

let cached: SilkyEnv | null = null;

/** Resolve .env from cwd or monorepo root when running from apps/* */
function resolveEnvPath(explicit?: string): string | undefined {
  if (explicit) {
    return explicit;
  }
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
    resolve(process.cwd(), '../.env'),
  ];
  return candidates.find((path) => existsSync(path));
}

export function loadEnv(options?: { path?: string; override?: boolean }): SilkyEnv {
  if (cached && !options?.override) {
    return cached;
  }

  const envPath = resolveEnvPath(options?.path);
  loadDotenv({ path: envPath, override: options?.override ?? false });
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  cached = parsed.data;
  return cached;
}

export function resetEnvCache(): void {
  cached = null;
}
