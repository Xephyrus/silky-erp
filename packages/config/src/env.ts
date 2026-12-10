import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

/** Public placeholder used only for local development. */
export const DEV_JWT_SECRET = 'dev-only-change-me-32b';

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
    /** node-postgres pool size (Postgres only). */
    DB_POOL_MAX: z.coerce.number().int().positive().max(50).default(10),
    /** TCP/connect timeout passed to node-postgres (milliseconds). */
    DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(20_000),
    /**
     * Optional dev-only Neon keepalive. When unset, development Postgres pings
     * every 4 minutes; set 0 to disable or a positive minute value to override.
     */
    DB_KEEPALIVE_MINUTES: z.coerce.number().int().min(0).optional(),
    /** In-process TTL for read-mostly reference lists (0 disables caching). */
    CACHE_TTL_MS: z.coerce.number().int().min(0).default(300_000),
    JWT_SECRET: z.string().min(16).default(DEV_JWT_SECRET),
    /** Access token TTL (e.g. 15m, 1h). */
    JWT_EXPIRES_IN: z.string().default('15m'),
    /** Refresh token TTL (e.g. 7d). */
    JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
    CORS_ORIGIN: z.string().default('http://localhost:3000'),
    WEB_URL: z.string().default('http://localhost:3000'),
    /** IANA timezone used for business-date calculations (journals/payroll). */
    BUSINESS_TIMEZONE: z.string().default('Asia/Shanghai'),
    /**
     * Seed demo tenant + admin/viewer. Defaults on in non-production, off in
     * production. Never commit real passwords; demo password is local-only.
     */
    SEED_DEMO: z.preprocess((val) => {
      if (val === undefined || val === '') {
        return process.env.NODE_ENV === 'production' ? 'false' : 'true';
      }
      return val;
    }, z.enum(['true', 'false']).transform((v) => v === 'true')),
    /** One-shot production admin when SEED_DEMO=false. */
    BOOTSTRAP_ADMIN_EMAIL: z.string().default(''),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().default(''),
    BOOTSTRAP_TENANT_SLUG: z.string().default(''),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production') {
      if (
        value.JWT_SECRET === DEV_JWT_SECRET ||
        value.JWT_SECRET.length < 32
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_SECRET'],
          message:
            'JWT_SECRET must be set to a non-default value of at least 32 characters in production',
        });
      }
    }
    if (value.DB_TYPE === 'postgres' && !value.DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL is required when DB_TYPE=postgres',
      });
    }
    try {
      new Intl.DateTimeFormat('en-CA', {
        timeZone: value.BUSINESS_TIMEZONE,
      }).format(new Date());
    } catch {
      ctx.addIssue({
        code: 'custom',
        path: ['BUSINESS_TIMEZONE'],
        message: 'BUSINESS_TIMEZONE must be a valid IANA time zone',
      });
    }
    const email = value.BOOTSTRAP_ADMIN_EMAIL.trim();
    const password = value.BOOTSTRAP_ADMIN_PASSWORD.trim();
    if ((email && !password) || (!email && password)) {
      ctx.addIssue({
        code: 'custom',
        path: ['BOOTSTRAP_ADMIN_EMAIL'],
        message:
          'BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must be set together',
      });
    }
    if (email && !z.string().email().safeParse(email).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['BOOTSTRAP_ADMIN_EMAIL'],
        message: 'BOOTSTRAP_ADMIN_EMAIL must be a valid email',
      });
    }
    if (password && password.length < 8) {
      ctx.addIssue({
        code: 'custom',
        path: ['BOOTSTRAP_ADMIN_PASSWORD'],
        message: 'BOOTSTRAP_ADMIN_PASSWORD must be at least 8 characters',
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
