import { z } from 'zod';

/** Blank counts as unset: compose passes an unset variable as an empty string. */
const blankAsUndefined = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === undefined || value.length === 0 ? undefined : value));

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

/// Shipped in `.env.example`. Refused outright in production so a copied example
/// file can never become a live signing key.
export const EXAMPLE_JWT_SECRET = 'replace-this-with-a-32-plus-character-random-secret';

/**
 * The project's own Google OAuth client id, and the value the API uses unless one is
 * configured.
 *
 * Committed on purpose, and not as a convenience. An OAuth *client id* is public: Vite
 * compiles this exact string into the JavaScript bundle every visitor downloads, so it is
 * already served to the internet. The client secret is the sensitive half and this flow has
 * none -- the browser receives a signed identity token and the API checks it against
 * Google's public keys, so there is no authorization code to exchange.
 *
 * It lives here, in the image, because that is the only place the deployment pipeline can
 * put it. The stack directory on the production host is root-owned so that the CI key can
 * move image pointers and nothing else, which means neither the host's `.env` nor its
 * compose file can be rewritten by a deploy. A host provisioned from the template ran with
 * a blank value, and every Google sign-in answered "not configured on this server" with no
 * way for the pipeline to correct it. The API image, by contrast, is rebuilt and shipped on
 * every push -- so a default here reaches production, and a default in a host file does not.
 */
export const DEFAULT_GOOGLE_CLIENT_ID =
  '133864967467-5i7i6400kku0caigaqc8k488ba7cfqqu.apps.googleusercontent.com';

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
    DB_HOST: z.string().trim().min(1).default('localhost'),
    DB_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
    DB_USERNAME: z.string().trim().min(1).default('postgres'),
    DB_PASSWORD: z.string().default(''),
    DB_DATABASE: z.string().trim().min(1).default('blinto_hrms'),
    /// Escape hatch only. The schema is owned by migrations; leave this false.
    DB_SYNCHRONIZE: booleanString.default(false),
    DB_LOGGING: booleanString.default(false),

    // Reverse proxies in front of the API (express "trust proxy"). Defaults: 1 in production
    // (one Traefik hop), 0 elsewhere.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),

    // File storage (SPEC §5.7). Production requires r2; the bucket is private.
    FILES_DRIVER: z.enum(['r2', 'local', 'memory']).optional(),
    FILES_LOCAL_DIR: z.string().trim().min(1).default('.data/files'),
    R2_ACCOUNT_ID: blankAsUndefined,
    R2_ACCESS_KEY_ID: blankAsUndefined,
    R2_SECRET_ACCESS_KEY: blankAsUndefined,
    R2_BUCKET: blankAsUndefined,

    // Google sign-in. The OAuth *client ID* is all this flow needs: the browser obtains a
    // signed identity token and the server verifies it against Google's public keys, so
    // there is no authorization code to exchange and no client secret to keep.
    //
    // Absent or blank means DEFAULT_GOOGLE_CLIENT_ID, so a fresh checkout and a host whose
    // .env never mentions the key both get a working button. Set it to point this
    // deployment at a different Google project; it must then match the client id the web
    // bundle was built with, because the API rejects a token minted for any other.
    //
    // Blank is handled here rather than by `.default()` deliberately. A zod default fires
    // for `undefined` alone, and an empty `.env` line does not arrive as `undefined`:
    // compose passes it into the container as a present, empty string. That is precisely
    // the shape the production host was sending, so defaulting only the absent case would
    // have left the bug in place.
    GOOGLE_CLIENT_ID: z
      .string()
      .trim()
      .optional()
      .transform((value) =>
        value === undefined || value.length === 0 ? DEFAULT_GOOGLE_CLIENT_ID : value,
      ),

    // Comma-separated company domains (e.g. `blinto.co`). When set, Google sign-in accepts
    // only Workspace accounts whose hosted domain (`hd`) and verified email domain are listed,
    // so a personal Gmail can never sign in as a member. Blank or absent: no restriction.
    GOOGLE_ALLOWED_DOMAINS: z
      .string()
      .optional()
      .transform((value) =>
        (value ?? '')
          .split(',')
          .map((d) => d.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(
        z.array(
          z
            .string()
            .regex(
              /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/,
              'must be comma-separated domains, for example blinto.co',
            ),
        ),
      ),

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
  })
  .superRefine((environment, context) => {
    const driver = filesDriverOf(environment);

    if (driver === 'r2') {
      for (const key of [
        'R2_ACCOUNT_ID',
        'R2_ACCESS_KEY_ID',
        'R2_SECRET_ACCESS_KEY',
        'R2_BUCKET',
      ] as const) {
        if (!environment[key]) {
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'is required when FILES_DRIVER is r2',
          });
        }
      }
    }

    if (environment.NODE_ENV !== 'production') {
      return;
    }

    if (driver !== 'r2') {
      context.addIssue({
        code: 'custom',
        path: ['FILES_DRIVER'],
        message: 'must be r2 in production',
      });
    }

    if (environment.JWT_ACCESS_SECRET === EXAMPLE_JWT_SECRET) {
      context.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'the example secret cannot be used in production',
      });
    }

    if (environment.DB_SYNCHRONIZE) {
      context.addIssue({
        code: 'custom',
        path: ['DB_SYNCHRONIZE'],
        message: 'must be false in production; schema changes belong in reviewed migrations',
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
  })
  .transform((environment) => ({
    ...environment,
    FILES_DRIVER: filesDriverOf(environment),
    TRUST_PROXY_HOPS:
      environment.TRUST_PROXY_HOPS ?? (environment.NODE_ENV === 'production' ? 1 : 0),
  }));

function filesDriverOf(environment: {
  NODE_ENV: 'development' | 'test' | 'production';
  FILES_DRIVER?: 'r2' | 'local' | 'memory' | undefined;
}): 'r2' | 'local' | 'memory' {
  return (
    environment.FILES_DRIVER ??
    { production: 'r2' as const, test: 'memory' as const, development: 'local' as const }[
      environment.NODE_ENV
    ]
  );
}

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
