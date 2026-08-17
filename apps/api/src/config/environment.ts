import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

/// Shipped in `.env.example`. Refused outright in production so a copied example
/// file can never become a live signing key.
export const EXAMPLE_JWT_SECRET = 'replace-this-with-a-32-plus-character-random-secret';

export const environmentSchema = z
  .object({
    API_PREFIX: z.string().trim().min(1).default('api'),
    API_VERSION: z.string().trim().min(1).default('1'),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    SWAGGER_ENABLED: booleanString.default(true),
    THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
    THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),

    // Persistence
    DATABASE_URL: z.string().trim().min(1),

    // Access tokens
    JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().max(3_600).default(900),
    JWT_ISSUER: z.string().trim().min(1).default('hrms-api'),
    JWT_AUDIENCE: z.string().trim().min(1).default('hrms-client'),

    // Refresh tokens
    REFRESH_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(60 * 60 * 24 * 7),

    // Cookies
    COOKIE_DOMAIN: z.string().trim().min(1).optional(),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('strict'),
    COOKIE_SECURE: booleanString.default(true),

    // Password hashing (OWASP argon2id baseline)
    ARGON2_MEMORY_COST: z.coerce.number().int().min(8_192).default(19_456),
    ARGON2_TIME_COST: z.coerce.number().int().min(2).default(2),
    ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(16).default(1),

    // Brute-force controls
    AUTH_MAX_FAILED_ATTEMPTS: z.coerce.number().int().positive().default(5),
    AUTH_LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15),

    // Seeding
    SEED_ADMIN_EMAIL: z.string().trim().toLowerCase().email().default('admin@hrms.local'),
    SEED_ADMIN_PASSWORD: z.string().min(12).optional(),
    SEED_ADMIN_FIRST_NAME: z.string().trim().min(1).default('System'),
    SEED_ADMIN_LAST_NAME: z.string().trim().min(1).default('Administrator'),
  })
  .superRefine((environment, context) => {
    if (environment.NODE_ENV !== 'production') {
      return;
    }

    if (environment.JWT_ACCESS_SECRET === EXAMPLE_JWT_SECRET) {
      context.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'the example secret cannot be used in production',
      });
    }

    if (!environment.COOKIE_SECURE) {
      context.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'must be true in production so auth cookies are HTTPS-only',
      });
    }

    if (environment.COOKIE_SAME_SITE === 'none' && !environment.COOKIE_SECURE) {
      context.addIssue({
        code: 'custom',
        path: ['COOKIE_SAME_SITE'],
        message: '"none" requires COOKIE_SECURE to be true',
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

export function validateEnvironment(config: Record<string, unknown>): Environment {
  const result = environmentSchema.safeParse(config);

  if (!result.success) {
    throw new Error(`Invalid environment configuration: ${z.prettifyError(result.error)}`);
  }

  return result.data;
}

export function parseCorsOrigins(value: string): string[] {
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
