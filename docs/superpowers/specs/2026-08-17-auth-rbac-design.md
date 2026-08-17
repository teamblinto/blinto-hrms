# Auth & RBAC Foundation — Design

Date: 2026-08-17
Status: Approved
Scope: `apps/api` (backend only)

## Purpose

Give the HRMS a production-ready authentication and authorization foundation: sign up,
sign in, logout, and role-based access control for `ADMIN`, `HR`, and `EMPLOYEE`. Every
later HRMS feature (employees, departments, leave, payroll) builds on the primitives
defined here, so the interfaces matter more than the feature surface.

Out of scope: frontend work, password reset, email verification, MFA, SSO, and all
non-auth HRMS domains.

## Decisions

| Decision         | Choice                                                            | Rationale                                                                    |
| ---------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Persistence      | Prisma 7 + PostgreSQL                                             | Type-safe client, first-class migrations, relational fit for HRMS            |
| Session model    | Short-lived access JWT + rotating opaque refresh token            | Stateless authorization with real, revocable logout                          |
| Transport        | `httpOnly` cookies (Bearer accepted as fallback)                  | Defeats XSS token theft; Bearer keeps Swagger and non-browser clients usable |
| RBAC             | Role persisted on the user, role to permission map in code        | No join per request, permissions reviewable in git, still extensible         |
| Password hashing | argon2id                                                          | OWASP first choice; memory-hard                                              |
| Signup policy    | Public signup always creates `EMPLOYEE`; initial `ADMIN` via seed | Removes the privilege-escalation path entirely                               |

## Architecture

```
apps/api/
  prisma.config.ts             Prisma 7 CLI config (schema path, migrations, datasource URL)
  prisma/
    schema.prisma              User, Session, Role, UserStatus
    seed.ts                    Idempotent initial ADMIN provisioning
  src/
    generated/prisma/          Generated client (git-ignored, CJS module format)
    config/environment.ts      Zod-validated environment, including production hardening rules
    database/
      prisma.module.ts         @Global module exposing PrismaService
      prisma.service.ts        Client lifecycle over the pg driver adapter
    common/
      decorators/              @Public @Roles @Permissions @CurrentUser
      guards/                  JwtAuthGuard, RolesGuard, PermissionsGuard
      filters/                 AllExceptionsFilter (includes the Prisma mapping)
      validation/              Field-keyed validation error factory
      types/                   RequestUser request shape
    modules/
      rbac/                    Permission registry + ROLE_PERMISSIONS map
      auth/                    Controller, AuthService, TokenService, PasswordService,
                               CookieService, DTOs
      users/                   RBAC-protected user administration surface
packages/types/src/auth.ts     Wire contracts shared with the future React client
```

Layering rule: controllers depend on services, services depend on `PrismaService`.
`UsersService` owns every read and write against the `users` table, and `TokenService` is
the single place that knows the shape of a refresh token. `TokenService` lives in its own
module so `AuthModule` (which creates sessions) and `UsersModule` (which revokes them on
suspension) can both depend on it without a circular import.

## Data model

```prisma
enum Role       { ADMIN HR EMPLOYEE }
enum UserStatus { ACTIVE SUSPENDED }

model User {
  id                  String     @id @default(uuid()) @db.Uuid
  email               String     @unique
  passwordHash        String
  firstName           String
  lastName            String
  role                Role       @default(EMPLOYEE)
  status              UserStatus @default(ACTIVE)
  failedLoginAttempts Int        @default(0)
  lockedUntil         DateTime?
  lastLoginAt         DateTime?
  createdAt           DateTime   @default(now())
  updatedAt           DateTime   @updatedAt
  sessions            Session[]
}

model Session {
  id               String    @id @default(uuid()) @db.Uuid
  userId           String    @db.Uuid
  familyId         String    @db.Uuid
  refreshTokenHash String
  expiresAt        DateTime
  revokedAt        DateTime?
  replacedById     String?   @db.Uuid
  userAgent        String?
  ipAddress        String?
  createdAt        DateTime  @default(now())
}
```

`Session` holds authentication state only. Future HRMS entities attach to `User` and
never to `Session`, which keeps the auth subsystem independently replaceable.

Emails are stored lowercase and trimmed; the unique constraint therefore enforces
case-insensitive uniqueness without a functional index.

## Token and session flow

**Access token** — JWT, HS256, 15 minutes by default. Claims: `sub`, `email`, `role`,
`sid` (session id), `fid` (session family id), `jti`, `iss`, `aud`. The signature is
verified statelessly, then the guard loads the live session and its user so suspension
and role changes take effect immediately.

**Refresh token** — deliberately not a JWT. Format `<sessionId>.<32 random bytes base64url>`.
The database stores only `sha256(secret)`, compared with `timingSafeEqual`. Default
lifetime 7 days.

**Rotation** — `POST /auth/refresh` marks the presented session revoked, writes a
successor row sharing the same `familyId`, links them via `replacedById`, and returns a
new pair.

**Reuse detection** — presenting a refresh token whose session is already revoked means
the token leaked. The whole `familyId` is revoked and the request fails with 401, so a
stolen token is usable at most once before both parties are logged out.

**Logout** — `POST /auth/logout` revokes the whole session family and clears both cookies.
`POST /auth/logout-all` revokes every family belonging to the user.

**Why authorization checks the family, not the session.** The guard must load the user on
every request anyway, to honour role and suspension changes without waiting for the token
to expire. Since that costs a query regardless, it resolves the access token's `fid`
against live sessions in the same query. Two things follow: logout takes effect
immediately rather than lingering for the access token's remaining lifetime, and rotation
does not invalidate access tokens already in flight, because the successor session shares
the family. The cost is that authorization is not purely stateless — an accepted trade,
since the freshness requirement already ruled that out.

**Cookies** — `httpOnly`, `sameSite` configurable (default `strict`), `secure` forced in
production, refresh cookie path-scoped to the auth routes so it is never sent to ordinary
endpoints. CSRF is addressed by `SameSite=strict` plus the pre-existing explicit CORS
origin allowlist.

## Authorization

```ts
enum Permission {
  USER_READ_SELF, USER_READ_ANY, USER_LIST,
  USER_UPDATE_ANY, USER_MANAGE_ROLES, USER_MANAGE_STATUS,
  SESSION_REVOKE_ANY,
}

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN:    [...every permission],
  HR:       [USER_READ_SELF, USER_READ_ANY, USER_LIST, USER_UPDATE_ANY],
  EMPLOYEE: [USER_READ_SELF],
};
```

Four guards run globally through `APP_GUARD`, in registration order:

1. `ThrottlerGuard` — rate limiting first, so abusive traffic is rejected before it costs
   a signature verification or a query.
2. `JwtAuthGuard` — bypassed for `@Public()` routes; otherwise validates the token, loads
   the live session and user, rejects suspended accounts, and attaches `request.user`.
3. `RolesGuard` — enforces `@Roles(...)`.
4. `PermissionsGuard` — enforces `@Permissions(...)`.

Authentication is implemented as a plain guard over `@nestjs/jwt` rather than through
Passport. With a single strategy, Passport would add three dependencies and a layer of
indirection without buying anything; the guard is the approach the current NestJS
authentication documentation uses.

The system is **secure by default**: an endpoint with no decorator requires
authentication. Only the root, health, and auth entry points opt out with `@Public()`.

## Security controls

| Concern              | Control                                                                                                                                                                                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Password storage     | argon2id, env-tuned (default m=19456, t=2, p=1), rehash on login when parameters change                                                                                                                                                                                                                                              |
| Password policy      | 12–128 characters, upper + lower + digit + symbol                                                                                                                                                                                                                                                                                    |
| User enumeration     | Login failures return the same 401 whether or not the account exists; a decoy hash verification runs for unknown addresses so timing does not leak either. `ACCOUNT_LOCKED` and `ACCOUNT_SUSPENDED` are reported only once the correct password has been supplied, so a caller who does not already know the password learns nothing |
| Brute force          | Per-route throttle on login (5/min per IP) plus per-account lockout after N failures                                                                                                                                                                                                                                                 |
| Privilege escalation | `RegisterDto` has no role field, and `forbidNonWhitelisted` rejects one if supplied                                                                                                                                                                                                                                                  |
| Secret strength      | Zod requires ≥32 character JWT secret and rejects the example secret when `NODE_ENV=production`                                                                                                                                                                                                                                      |
| Transport            | `COOKIE_SECURE` must be true in production                                                                                                                                                                                                                                                                                           |
| Information leakage  | Global filter emits a uniform body and never returns stack traces or raw Prisma errors                                                                                                                                                                                                                                               |

## Error handling

`AllExceptionsFilter` produces:

```json
{
  "statusCode": 401,
  "code": "INVALID_CREDENTIALS",
  "message": "Invalid email or password.",
  "path": "/api/v1/auth/login",
  "timestamp": "2026-08-17T10:00:00.000Z",
  "requestId": "..."
}
```

A single `@Catch()` filter handles everything, including the Prisma mapping (`P2002` to
409, `P2025` to 404, `P2003` to 400). Separate narrower filters were considered and
rejected: global filter precedence is easy to get subtly wrong, whereas one filter makes
the mapping order explicit and readable in one place.

Validation failures are field-keyed rather than a flat array of sentences:

```json
{
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "Request validation failed.",
  "details": { "password": ["password must contain a digit"] }
}
```

Anything unrecognised becomes a logged 500 carrying a correlation id, with no internal
detail in the response.

## API surface

| Method | Path                | Access                  | Purpose                                          |
| ------ | ------------------- | ----------------------- | ------------------------------------------------ |
| POST   | `/auth/register`    | Public                  | Create an `EMPLOYEE` account and start a session |
| POST   | `/auth/login`       | Public                  | Verify credentials and start a session           |
| POST   | `/auth/refresh`     | Public (refresh cookie) | Rotate the session                               |
| POST   | `/auth/logout`      | Public (refresh cookie) | Revoke the current session                       |
| POST   | `/auth/logout-all`  | Authenticated           | Revoke every session for the user                |
| GET    | `/auth/me`          | Authenticated           | Current user profile                             |
| GET    | `/users`            | `USER_LIST`             | Paginated user list                              |
| GET    | `/users/:id`        | `USER_READ_ANY` or self | Single user                                      |
| PATCH  | `/users/:id/role`   | `USER_MANAGE_ROLES`     | Change a role                                    |
| PATCH  | `/users/:id/status` | `USER_MANAGE_STATUS`    | Suspend or reactivate                            |

## Testing

Unit tests only, no database required in CI: the permission registry, both authorization
guards' allow and deny paths, the argon2 hash/verify round trip, and `TokenService`
rotation plus reuse detection against a mocked Prisma client. The existing end-to-end
spec continues to pass unchanged because the root and health routes stay public.

## Infrastructure

`compose.yaml` gains a `postgres` service with a healthcheck and a named volume. Schema
changes run as a one-shot `migrate` job that the `api` service waits on via
`service_completed_successfully`, rather than on API start-up, so scaling the API to
several replicas cannot have them racing each other.

The generated Prisma client is git-ignored and produced by a `postinstall` hook, so
build, lint, typecheck, and test all find it without an extra CI step. Prisma 7 emits
TypeScript rather than compiled JavaScript, so the client is generated into
`src/generated/prisma` with `moduleFormat = "cjs"` and compiled by the normal Nest build.

## Deviations from the original design

| Original                                           | Built                            | Reason                                                                                                                          |
| -------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `AllExceptionsFilter` plus `PrismaExceptionFilter` | One `@Catch()` filter            | Global filter precedence is error-prone; one filter keeps the mapping order explicit                                            |
| Passport with a JWT strategy                       | Plain guard over `@nestjs/jwt`   | One strategy does not justify three dependencies and an indirection layer                                                       |
| Authorization resolves the session id              | Resolves the session _family_    | Makes logout immediate and stops rotation from invalidating in-flight access tokens                                             |
| Login throttle configurable via env                | Constants in `auth.constants.ts` | `@Throttle` is evaluated at class-definition time, before configuration exists; pretending otherwise would have been misleading |
