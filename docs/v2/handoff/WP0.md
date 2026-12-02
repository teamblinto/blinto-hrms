# WP0 — Foundation: hand-off

Branch `feat/v2-rewrite` (uncommitted; the coordinator commits). Scope: SPEC §8.3 "WP0 — Foundation".

## Delivered

**Contracts**

- `packages/types`: every file of §4.1 with the §4.2–4.8 definitions verbatim (`common`, `auth`, `api-keys`, `files`, `people`, `attendance`, `leave`, `leave-rules`, `calendar`, `notifications`, `integration`) and the barrel. V1 files deleted.
- `packages/domain` (`@repo/domain`, new; tsup + vitest like `packages/utils`): `time.ts`, `format.ts`, `policy.ts` (§3.2 verbatim) with tests (50, incl. a table-driven pass over every §3.3 row), and empty `attendance/` and `leave/` folders whose `index.ts` the barrel already re-exports.

**API (`apps/api`)**

- Migrations T1–T11 (`1796194061087`…`1796194071087`), raw SQL, varchar + CHECK (no new enums), `down()` for rehearsal (lossy parts noted in each file).
- V2 entities only (22). Dead V1 tables have no entity and are untouched (nothing is dropped or truncated).
- `CoreModule` (global): `DirectoryService`, `HolidaysService`, `ApprovedLeaveReader`.
- `FilesModule`: `POST /files`, `GET /files/:id`, magic-byte sniffing, 5 MB limit with the prototype message, avatar size check, `canReadFile` (incl. the linked-leave check for `LEAVE_ATTACHMENT`), R2 / local-disk / memory storage, `files-sweep` job.
- Auth fixes §5.3: lockout checked before verifying (uniform `INVALID_CREDENTIALS` otherwise, decoy hash for unknown emails), trust proxy (`TRUST_PROXY_HOPS`), login throttle keyed by IP + email, Google = existing ACTIVE members only (`NOT_A_MEMBER`), `SessionResponse` everywhere, audit `LOGIN_SUCCEEDED`/`LOGIN_FAILED`/`PASSWORD_CHANGED`. `/auth/set-password` and `/auth/logout-all` removed.
- `RequestUser` = `{kind:'user'…} | {kind:'apiKey'…}`; `actorOf(req)` / `assertUser(req)`; `ApiKeyScopeGuard` + `@ApiKeyScope(scope)`. Guard chain: throttle → JWT → password-change → API-key scope. Existing `api_keys` rows keep working (the V1 `permissions` column is mapped as `scopes`).
- `common/jobs.ts`: `JOB_LOCK` + `runExclusive()` (transaction-scoped `pg_try_advisory_xact_lock`).
- Seed hardening (`seed.ts`) and `seed-demo.ts` (fictional org, refuses production).
- Health adds a DB ping. Empty `@Module({})` shells for people, attendance, leave, calendar, notifications; `app.module.ts` is final.
- Scripts `scripts/create-api-key.ts`, `scripts/revoke-api-key.ts`.
- Deleted: every module in the §5.1 deleted list, V1 contents of attendance/leave/notifications/calendar, rbac, roles/permissions decorators and guards, `csv`, `domain-events`, `lifecycle*`, `enums.ts`, `quotes.ts`, V1 e2e specs, api-keys controller/DTOs, audit controller.

**Web**: §6.6 deletions; `app.tsx` is a placeholder; kept auth files adapted to `SessionResponse` (unstyled `ChangePasswordGate`).

**Infra**: `deploy/blinto-hrms-deploy.sh` takes `pg_dump -Fc` to `/var/backups/blinto-hrms/pre-migrate-<ts>.dump` before `up` (keeps 14, aborts on failure); prod `migrate` runs `migration:run` only; R2 + `TRUST_PROXY_HOPS` in the prod compose; `provision-server.sh` creates the backup dir and stops writing seed credentials; `deploy/README.md` documents dump restore and the one-off first-administrator command. `ci.yml`: Postgres 18 service + `pnpm test:it` in the `quality` job (pnpm store cache unchanged). `cd.yml` unchanged.

**Dependencies (all V2 deps, §8.2 rule 5)**: api `@aws-sdk/client-s3`, `@repo/domain`, `multer` (+ dev `@types/multer`); web `react-hook-form`, `@hookform/resolvers`, `@repo/domain`; root dev `@playwright/test`. Versions are ≥ 2 weeks old.

## Evidence

| Check                                                    | Result                                                                                                                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` | green (domain 50, api 91, web 9, utils 3 tests)                                                                                                                         |
| `pnpm format:check`                                      | every file WP0 touched passes; see "Known issues"                                                                                                                       |
| `pnpm test:it` (Docker `postgres:18-alpine`)             | 3 files, 28 tests green                                                                                                                                                 |
| `migration:run` on an empty DB                           | CLI ✔; also done by the IT global setup every run                                                                                                                       |
| `migration:run` on a V1-shaped DB + backfill asserts     | `test/foundation/migrations.it-spec.ts` ✔ (38 V1 migrations + fictional fixture)                                                                                        |
| `migration:revert` to `1790700000000`                    | IT test ✔ (schema enums restored, row counts unchanged) and CLI ✔ ×11 on a scratch DB; a `pg_dump -s` diff after revert matches V1 except an equivalent CHECK rendering |
| built API smoke (`node dist/main.js`, seed-demo DB)      | `/health` up incl. database; login + `/auth/me` return `SessionResponse`                                                                                                |
| backup function                                          | exercised against local Postgres: valid `-Fc` dump, retention keeps 14                                                                                                  |

## Deviations from SPEC (with reasons)

1. **T5** inserts one version per `effective_from` (`DISTINCT ON`, the highest V1 version wins a tie): `office_time_versions.effective_from` is UNIQUE (§1.6) but V1 allows two versions on one date.
2. **T6** collapses sessions _before_ setting the `V1` sources, so a day whose open session nulls the clock-out gets `clock_out_source = NULL` (consistent with "no clock-out").
3. **T9** drops the V1 `DEFAULT 'DRAFT'` on `leave_requests.status` (SPEC gives no default; V2 always writes the status).
4. **T11** adds no `audit_logs (entity_type, entity_id)` index: V1 InitialSchema already has it (`IDX_7421efc…`). It adds `ix_notification_reads_read_at` for the 90-day prune.
5. **Change password**: SPEC gives `OkResponse` and no wrong-current copy. Wrong current → 400 `INVALID_CURRENT_PASSWORD` "The current password is incorrect." (+ `details.currentPassword`), not 401, so the web's session-expired handler does not fire. Other sessions are revoked; the current one is kept.
6. **Seed** also creates the `organization_settings` row when missing (a fresh DB has none; the API needs it). The admin's first name is the email's local part, last name `''` (no hard-coded name). A weak password prints "Seed skipped." and exits 0, as §5.3 says.
7. **Audit actions**: added `API_KEY_CREATED_BY_SCRIPT` / `API_KEY_REVOKED_BY_SCRIPT` (not in §5.4) so script-managed credentials leave a trail.
8. **Replacing an avatar**: `FilesService.remove()` soft-deletes and deletes the object at once (the sweep only handles unattached uploads, so a "sweep later" would never run for attached files).
9. `ObjectStorage.get()` returns `Promise<Readable>` (S3 is async).
10. `DirectoryService`'s `personRef`, `subjectOf`, `fullNameOf` are exported pure functions, not methods.
11. Env: `APP_URL` removed too (only mail used it). Production requires R2, so the local `compose.yaml` API (which runs in production mode) needs `R2_*` exported (blank values keep `compose up postgres` working; the API then refuses to boot with a clear message).
12. Additive type: `PASSWORD_RULE_MESSAGE` in `packages/types/src/auth.ts` (D6 copy, shared by DTO and web).
13. `multer` is a direct API dependency: `SingleFileInterceptor` needs it to answer 413 with "The file is larger than 5 MB." (Nest's built-in interceptor says "File too large").
14. WP0's own integration tests live in `apps/api/test/foundation/` (no domain owns them). `apps/api/eslint.config.mjs` turns off the three `no-unsafe-*` rules for `test/**` (supertest bodies are `any`).
15. Web: `features/auth/login-page.tsx`, `features/auth/permissions.ts` and `src/test/api-mock.ts` were deleted too (V1 code, not in the keep list, no longer compile). `lib/api-client.ts` still has the CSV `downloadFile` (WP1 owns `lib`).

## What domain WPs must know

- **Modules**: fill your shell in `modules/<name>/<name>.module.ts`; register your entities with `TypeOrmModule.forFeature([...])`. `CoreModule`, `SettingsModule`, `AuditModule` are global. Import `FilesModule` for `FilesService` (and `SingleFileInterceptor`, used by WP2's `PUT /me/avatar`) and `TokenModule` for `TokenService.revokeAllForUser`.
- **People reads** (`DirectoryService`): `activeStaff(date)`, `findActive(id)`, `usersById(ids)`, `leadOfDepartment(deptId)`, `leadOfUser(user)`, `departmentLedBy(userId)`, `departmentsById()`; loaders include `user.department`, which `personRef(user)` needs.
- **Calendar**: `HolidaysService.holidaysBetween/lookup/isOff/workingDays`; `lookup()` returns a `Map` that satisfies `@repo/domain`'s `HolidayLookup`. `ApprovedLeaveReader.approvedLeaveBetween(from, to)`.
- **Clock**: only `OrganizationSettingsService.today()` / `nowMinutes()` / `minutesOf(instant)` read the clock; `freezeToday()` in tests mocks them.
- **Authorization**: `actorOf(req)` → domain `Actor`; throw `new ForbiddenException(FORBIDDEN)` / `new NotFoundException(NOT_FOUND)` from `common/actor.ts`. Integration routes add `@ApiKeyScope('attendance:read:any' | 'leave:read:any')` and read `@Req()` (`req.user.kind`); `@CurrentUser()` refuses API keys.
- **Files**: link an upload inside your transaction with `filesService.attach(manager, fileId, { uploadedById, purpose })`; build `FileRef`s with `toFileRef(await filesService.findLive(id))`.
- **Jobs**: `@Cron(expr, { timeZone: 'Asia/Dhaka' })` + `runExclusive(dataSource, JOB_LOCK.X, fn)`; see `files.sweeper.ts` for the bootstrap-delay pattern.
- **Audit**: `audit.record({ actorUserId, action, entityType, entityId, oldValues, newValues }, manager)`; `action` is typed to the §5.4 list.
- **Domain**: shared helpers live in `time.ts` (`addDays`, `eachDay`, `isOff`, `workingDays`, `monthDays` = MONTH_DAYS, `parseTime`, `toMinutes`, `threeMonths`, `span`) and `format.ts` (`fmt`, `md`, `wd`, `clock`, `hm`, `dayLabel`, `paidDays`, `range`, `MONTHS`, `leaveTypeName` = Name, `typeLabel`, `period`, `Period`). Put new helpers in your own domain folder and export them from its `index.ts`.

### Integration tests

```bash
docker run -d --name hrms-it-pg -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:18-alpine
IT_DATABASE_URL=postgres://postgres:postgres@localhost:55432/postgres pnpm test:it
```

Files: `apps/api/test/<domain>/*.it-spec.ts`. A global setup migrates `hrms_it_template` once per run; `createTestApp()` clones it per file (`FILES_DRIVER=memory`, throttle limit raised) and `close()` drops it. Helpers from `test/support`: `createTestApp`, `login(app, user)` (supertest agent with cookies), `freezeToday(app, date, minutes)`, `makeUser`, `makeDepartment`, `setLead`, `makeOfficeTime`, `makeLeaveRequest`, `makeAttendanceRecord`, `TEST_PASSWORD`. Login is throttled at 5/min per IP + email, so reuse agents.

### Environment

Added: `FILES_DRIVER` (r2 | local | memory; default local in development, memory in test, **production requires r2**), `FILES_LOCAL_DIR` (`.data/files`, git-ignored), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `TRUST_PROXY_HOPS` (1 in production, else 0). Scripts/tests: `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `DEMO_PASSWORD`, `IT_DATABASE_URL`. Removed: `RESEND_API_KEY`, `MAIL_FROM`, `APP_URL`, `TELEGRAM_BOT_TOKEN`, `SEED_ADMIN_RESET_PASSWORD`, `SEED_ADMIN_FIRST_NAME/LAST_NAME`.

## Known issues and gaps

- **`docs/v2/SPEC.md` is not Prettier-formatted** (coordinator-owned). On a Linux checkout it is the only file `pnpm format:check` flags, so CI's "Check formatting" step fails until it is formatted (`pnpm exec prettier --write docs/v2/SPEC.md`) or `docs/v2` is added to `.prettierignore`. On this Windows checkout (`core.autocrlf=true`) a further 115 untouched files fail only on CRLF endings; `prettier --check --end-of-line auto .` flags only SPEC.md.
- Before the first V2 deploy: R2 bucket and keys in `/opt/blinto-hrms/.env` (the deploy script and compose both refuse to start without them) and `/var/backups/blinto-hrms` owned by `deploy` (re-run provisioning or create it by hand).
- The deploy script's automatic rollback only repoints images; after the cut-over the V1 image cannot run on the V2 schema, so rollback = restore the pre-migrate dump (documented in `deploy/README.md`).
- `R2Storage` is untested against a real bucket (no credentials here); memory storage is covered by the IT tests, local disk only by the dev boot.
- `seed-demo.ts` was run by hand (10 people, 89 attendance days, leave in every status), not in CI.
- `common/time/business-date.ts` is unchanged and still exports V1-only helpers (`leaveYearOf`, `compareClockMinute`, `employmentPeriodEnd`); WP6 can prune them.
- Not provable locally: V-A3 classification parity and V-B1 against the V1 oracle need the production copy (WP8).
- Pre-existing: shellcheck SC2155 in `provision-server.sh`; Nest's `/api/*` route-conversion warning at boot.
