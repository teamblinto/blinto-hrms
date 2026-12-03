# Integration 2 — web halves + WP6 cleanup

Branch `feat/v2-rewrite`, uncommitted. This pass applies the cross-package requests in the web hand-offs (WP2/3/4/5-web) and does WP6 (removal and cleanup). Then it verifies the repo and runs a browser smoke test against a `seed-demo` database.

## Part A — requests applied

| #   | Request                                     | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | WP4 → WP1: `data-filter` on `Select`        | `design/select.tsx` takes a `dataFilter` prop and puts it on the hidden native select as `data-filter`. `FilterSelect` passes it through. The leave-history employee picker sets `lemp`, so tasky.css:248 makes it full width on phones. Checked at phone width: `flex-basis: 100%`.                                                                                                                                                                                      |
| 2   | WP4: clear per-user state on session change | New `lib/user-scope.ts` provides `onUserChange(reset)` / `resetUserState()`. `SessionProvider` watches the signed-in user id. When it changes (sign-out, expired session, another person signs in), it removes every React Query entry except the session and runs the registered resets. `leave/form-store.ts` registers a reset for the typed form and the decision note. I found no other module-level per-user state (searched `features/**`, `lib/**`, `design/**`). |
| 3   | WP2: a leave hook for one person            | `features/leave/index.ts` now exports `useLeaveHistory` (and `useLeaveRules`). Member detail uses `useLeaveHistory`, and the member form uses `useLeaveRules`. I removed the duplicate `usePersonLeave` and `useLeaveRules` from `people/api.ts`.                                                                                                                                                                                                                         |
| 4   | WP3: `excuse` dialog                        | `features/leave/excuse-dialog.tsx` exists. My Leave history and the queue's policy cell link to it (`?d=excuse&id=`), and it is covered by `leave.test.tsx`. `dialog-host.tsx` maps all 16 prototype ids (find, notes, details, kind, event, correct, fixyes, fixno, attexc, summary, policy, approve, reject, excuse, lead), and each one has an opener in the UI. No broadcast or adjust code exists anywhere in `apps/web`.                                            |
| 5   | Lint                                        | `leave-form.tsx` no longer calls RHF `watch()`. It uses `useWatch` for rendering, `subscribe` for the form-store mirror, and `getValues` in handlers. `pnpm lint` reports 0 errors and 0 warnings.                                                                                                                                                                                                                                                                        |

**Contradictions, resolved in favour of SPEC and the prototype**

- WP4 deviation 1: the request detail shows a "Medical certificate" link. The prototype has no such line, but SPEC §3.3 ("Open medical certificate", above) and §4.6 (`certificate` on the detail) specify it. Kept.
- Nothing else conflicted.

## Part B — WP6 removal and cleanup

Before removing each item I searched for it (import counts per dependency, an orphan-file scan, and every env key against the code).

- **Dependencies (3 removed):**
  - `@nestjs/event-emitter` from the api.
  - `tailwindcss` and `@tailwindcss/vite` from the web.
  - Their 3 pnpm catalog entries. The lockfile was regenerated (9 packages fewer).
  - No resend, telegram or mail packages were left to remove.
  - Every other dependency has importers. `pino-http` stays as the peer of `nestjs-pino`.
  - The web bundle contains no "tailwind" string.
- **Unused code (2 items):**
  - `VITE_APP_NAME` was never read by the app. I removed it from `lib/env.ts`, `vite-env.d.ts`, `apps/web/.env.example`, `apps/web/Dockerfile`, the `cd.yml` build-args, `deploy/README.md`, `provision-server.sh` and `turbo.json`. The turbo `build` env now lists `VITE_GOOGLE_CLIENT_ID` instead, because Vite inlines it at build time.
  - `isNonEmptyString` and its test in `@repo/utils` had no callers and were removed.
- **Stale config (2):**
  - Removed the Prisma entries from `.gitignore` and `.prettierignore`.
- **Docs:**
  - Deleted `docs/shift-reminders.md` (Telegram) and `docs/superpowers/specs/2026-08-17-auth-rbac-design.md` (V1 RBAC).
  - Rewrote `README.md` for V2.
  - `deploy/README.md`: "Resend" is now "Cloudflare R2".
  - `deploy/.env.production.example`: removed the "outgoing mail" wording.
  - `docs/01-vision.md` is kept. It is the product vision, not a V1 implementation reference.
- **`packages/types`:** every export is either used or part of a spec'd V2 or frozen integration contract (`LoginRequest`, health types, integration criteria). Nothing removed.
- **No orphaned source files** in `apps/api/src`, `apps/web/src` or `packages/domain`. The admin scripts and `test/setup.ts` are entry points.

### Contract migration

`apps/api/src/database/migrations-contract/1796199745831-ArchiveV1Tables.ts` is written but **not registered**.

**What `up()` does:**

1. Saves every FK in `public` that has exactly one end on a §1.20 table into `archive_v1.dropped_foreign_keys`, then drops it. That is 37 FKs on a fresh schema: 9 from live tables into dead ones and 28 from dead tables into live ones. Their DDL is also listed in the file header. The FKs are found at runtime, so constraint names that drifted in production are handled too.
2. Moves the 31 tables with `ALTER TABLE IF EXISTS … SET SCHEMA archive_v1`. FKs between two dead tables move with them.
3. Copies the 11 `organization_settings.telegram_*` columns into `archive_v1.organization_settings_telegram`, then sets `telegram_bot_token` to NULL.

It drops no table and leaves the enum types in place.

**What `down()` does:** it reverses all of the above. The FKs are re-added as `NOT VALID`, and the file comments explain why.

**Not picked up by `data-source.ts`.** The glob there is `migrations/*.{ts,js}`. The new IT spec `test/foundation/contract-migration.it-spec.ts` asserts this and runs up/down on a migrated database. It checks:

- After `up()`: 0 dead tables left in `public`, 31 in `archive_v1`, 0 cross-schema FKs, and the token is NULL and archived.
- After `down()`: the tables are back in `public`, the schema is gone, the FK count matches the original and the token is restored.

## Verification

Throwaway container `hrms-v2-int2-pg` (postgres:18-alpine, port 55438), removed afterwards.

| Check                                             | Result                                                    |
| ------------------------------------------------- | --------------------------------------------------------- |
| `pnpm exec prettier --check --end-of-line auto .` | clean                                                     |
| `pnpm lint`                                       | 8/8 tasks, 0 problems                                     |
| `pnpm typecheck`                                  | 8/8                                                       |
| `pnpm test`                                       | 7/7: domain 242, api 134, web 146 (24 files), utils 2     |
| `pnpm build`                                      | 5/5                                                       |
| `IT_DATABASE_URL=… pnpm test:it`                  | 11 files, 112 tests (adds the 2 contract-migration tests) |

**Smoke test.** I ran the built API (`node dist/main.js`, port 3023, because 3000 was held by Docker Desktop) and `vite preview` with an `/api` proxy, against a migrated, `seed-demo` database, in Chrome at 1280 px.

- **Employee:**
  - Login, dashboard.
  - Clock in: toast plus the late banner. Clock out: confirm dialog.
  - My Attendance row.
  - Apply Annual: summary, then Apply gives "Request sent to Lead Person".
  - Sign-out, then sign-in as Lead in the same tab: the leave form is empty.
- **Lead:**
  - Nav includes Team attendance and Team leave.
  - Queue, then approve gives "Approved and sent to HR".
  - Team attendance, calendar.
- **HR:**
  - Dashboard, then approve gives "Leave approved".
  - Notifications, then Mark all as read: the bell shows 0 unread.
  - Team members, calendar (shows "Employee: Annual"), Team attendance, Leave rules.
- **Admin:** dashboard without "Coming up", Change lead dialog.
- **Owner:** no My Leave in the nav.
- **Probation:** Casual-only form with Emergency/Sickness.
- **Intern, Designer:** the calendar shows colleagues as "On leave".
- **Phone width:** the lead's employee picker is full width, and the tab bar is correct.
- **Console:** expected 401s only (`/auth/me` before login, refreshes after logout) and the "Google sign-in is hidden" warning (no client id at build time). No other console errors.
- **Prototype on :4173:** HR Leave management and the employee dashboard match it in layout and copy.

## Integration bugs fixed

1. **Leave submit and draft save returned 400 "Request validation failed."** The form snapshot also carries `attachment`/`certificate` file refs, and the API whitelist rejects them. Unit tests had missed this because the mocks accept any body.
   - Fix: `leave/api.ts` now sends only the `LeaveDraftInput` fields.
   - Test: `leave.test.tsx` asserts that neither body carries those keys.
2. **"Log out" kept the person signed in on screen.** It sent you back to `/dashboard` with empty data and 401s. The cause: `queryClient.clear()` removed the session query from under its observer.
   - Fix: `signOut` now sets the session to null, and the user-change effect wipes the rest.
   - Test: `features/auth/session-provider.test.tsx` fails with the old code.
3. **Flaky `login-page.test.tsx`** (WP2 reported it). The navigation assertion now waits with `waitFor`.

## Remaining issues

- I did not run the side-by-side prototype check at 390 px per screen. Only the phone picker and the tab bar were checked.
- I did not click through the `excuse`, `attexc` and `fixyes`/`fixno` dialogs in the browser. Unit tests cover them.
- The contract migration is not run in any pipeline. Moving it into `migrations/` is a later, signed-off release.
- `compose.yaml` and the root `package.json` are still named `production-monorepo`. Renaming the compose project would orphan existing local volumes, so I left it.
- Strict `pnpm format:check` still fails on CRLF only on this Windows checkout (as in INTEGRATION-1).
