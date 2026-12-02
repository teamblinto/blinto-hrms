# V2 cut-over: run order and go/no-go

Generic tooling for the one-time V1 → V2 production cut-over (SPEC §2.4–2.6). This folder holds
only generic SQL. The data-specific script (owner, system account, leads, suspensions, balance
oracle) names real people and lives in the operator's workspace, **never in this repo**.

| File         | What                                                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `verify.sql` | Read-only checks V-C1 … V-X1. Detects V1 or V2 schema itself; output is ordered and clock-free, so `diff` of two runs shows only real changes. |

```bash
psql -X -v ON_ERROR_STOP=1 -P pager=off -d "$DB" -f verify.sql > verify-<phase>.txt
```

Inside the prod `db` container use `docker compose exec -T db psql -U "$DB_USERNAME" -d "$DB_DATABASE" … < verify.sql`.
Keep every output file outside the repo (it lists employee codes).

## Production run order

Pick a window outside office hours (ideally a weekend evening) so nobody is clocked in. The deploy
script will not migrate unless the operator allows it (`deploy/README.md`, "Schema migrations").

1. **Freeze.** Announce the window and block users at **Cloudflare** (WAF rule allowing only the
   operator's IP; not at Traefik, so the server's pinned checks still work). V1 keeps serving the
   operator for step 2 only.
2. **Oracle (V1's own figures).** With a V1 admin session (the `Authorization: Bearer …` value
   from the browser), run the kit's exporter against V1's API:
   `TOKEN=… node oracle.mjs export https://hrms.blinto.co 2026 > v1-balances-2026.json`. It calls
   `GET /api/v1/users?status=ACTIVE` and `GET /api/v1/leave/balances/:userId?leaveYear=2026` and
   saves `{userId, employeeCode, leaveTypeCode, allocated, carriedForward, adjustments, openingUsed,
used, remaining}` per user × Annual/Casual/Sick. Keep it in the operator workspace. Then stop the
   V1 `api` service (the `db` service stays up).
3. **Verify before.** `verify.sql` → `verify-before.txt`.
4. **Allow the migration.** In `/opt/blinto-hrms/.env`:
   `ALLOW_SCHEMA_MIGRATIONS=V2CalendarAndNotifications1796194071087` and
   `HOLD_API_AFTER_MIGRATE=true`.
5. **Backup + migrate.** Merge to `main` (or run CD via `workflow_dispatch`). The deploy takes
   `pg_dump -Fc` → `/var/backups/blinto-hrms/pre-migrate-<ts>.dump` (aborts if it cannot), runs
   `migration:run` only (11 migrations, 49 rows in `migrations`, one transaction), leaves `api`
   and `web` stopped and prints "API HELD" and the dump path. Copy the dump off the server and
   **restore-test** it (`deploy/README.md`, "Restoring the pre-migration dump", steps 2–3 with a
   scratch name): `verify.sql` on the copy must equal `verify-before.txt`.
6. **Verify after migrate.** `verify.sql` → `verify-after-migrate.txt`; `diff` against before
   (expectations below).
7. **Cut-over script** (operator workspace, one transaction, idempotent):
   `psql -X -v ON_ERROR_STOP=1 -v oracle_file=v1-balances-2026.json -f cutover.sql`. Any failed
   assertion rolls everything back; fix the config and re-run.
8. **Verify after cut-over.** `verify.sql` → `verify-after-cutover.txt`; `diff` against
   after-migrate.
9. **Start the API** (`ssh deploy@<host> start`; users are still blocked at Cloudflare) and run the
   smoke checks, including the **oracle comparison against V2's own figures**:
   `TOKEN=<V2 owner session> node oracle.mjs compare https://hrms.blinto.co v1-balances-2026.json`.
   It reads `GET /api/v1/leave/overview/:userId` for every exported user and compares V2's
   `left − over` (= total − used − booked, V2's balance code) with V1's `remaining`; it exits 1 on
   any full-time row differing by more than 0.01.
10. **Go / no-go** (below). Go: remove the Cloudflare rule and both `.env` keys. No-go → rollback.

### Expected diffs

before → after migrate:

- V-C1: every V1 table keeps its count; new V2 tables appear; `migrations` +11;
  `leave_rule_versions` 1; `office_time_versions` = number of distinct default-policy dates;
  `leave_year_balances` = number of 2026 `leave_balances` rows.
- V-H1: identical checksum for every table except the altered ones (`users`, `departments`,
  `attendance_records`, `leave_requests`, `migrations`; `company_events` too if it has rows).
  Any other changed checksum = a V1 history table was modified → **no-go**.
- V-H2 (kept columns of altered tables), V-U1, V-U3, V-U4, V-K1, V-L1, V-L2, V-L3, LEDGER,
  V-A1, V-X1: identical (V-A1 `with_out` may drop only by V-A2 `records_with_open_session`
  whose V1 row still had a clock-out).
- V2-only block: V-U2 = 0, V-D1 = 0, V-O1 `unresolved_days` = 0, V-A3 `mismatches` = 0,
  V-A4 all `V1`, V-L6 `no_applied_on` = 0.
- V-B1 `diff` is 0.00 on every row on the 2026-12-02 copy (the T10 backfill already matches V1);
  the cut-over script rewrites the opening rows from V1's figures either way.

after migrate → after cut-over (all explained by the cut-over config):

- V-U1: one ADMIN becomes OWNER; listed accounts move ACTIVE → SUSPENDED.
- V-C1/V-H1: `audit_logs` +1 (`V2_CUTOVER`), `department_lead_changes` + leads assigned,
  `departments`, `users`, `sessions` (revoked sessions of suspended accounts),
  `leave_year_balances` (opening rows upserted). Nothing else.
- V-B1: `diff` = 0.00 for every FULL_TIME row (trial staff use the trial Casual rule in V2, so
  their V1 rows are informational).

## Smoke checks (after step 9)

- `GET /api/v1/health` → 200 with `database: up`.
- With the **existing** production API key (`Authorization: Bearer hrms_ak_…`):
  `GET /api/v1/attendance/scores?month=<current>` and `GET /api/v1/leave/scores?month=<current>`
  → 200, array, items with the legacy keys (attendance: `employee, month, score,
calculatedScore, adjusted, criteria, lateCount, excessLateCount, unauthorizedAbsenceCount,
freeLateAllowance, countedFrom`; leave: `employee, month, score, calculatedScore, adjusted,
criteria, outOfPolicyRequestCount, missingHandoverCount, unapprovedLeaveCount, approvedDays`).
  A non-integration route with the key → 403.
- Sign in once per role (Owner, Admin/system, HR, Employee) in a browser: Team members excludes
  former members and the system account; the leave queue shows the V1 pending requests of active
  staff at the final step; a few people's leave balances equal the oracle's `remaining`.

## Go / no-go checklist

Go only if every line holds:

- [ ] Pre-migrate dump exists off-server and its restore-test passed.
- [ ] The deploy reported "API HELD"; nothing served V2 before step 9.
- [ ] `migration:run` finished; 49 rows in `migrations`.
- [ ] V-H1: no V1 history table checksum changed by the migration.
- [ ] V-C1, V-H2, V-U1, V-U4, V-K1, V-L1–L3, LEDGER, V-A1, V-X1 equal before/after migrate.
- [ ] V-U2 = 0, V-D1 = 0, V-O1 unresolved = 0, V-A3 mismatches = 0.
- [ ] Cut-over script committed; a second run reports 0 changes for every step.
- [ ] Exactly one OWNER; system account flagged; V-B1 diff = 0 for every active FULL_TIME row (oracle check inside the script passed).
- [ ] `oracle.mjs compare` against the V2 API: 0 mismatches (V2's own balances equal V1's exported `remaining`).
- [ ] Integration endpoints 200 with the existing key, legacy shape.
- [ ] Role smoke sign-ins pass; queue and Team members as expected.
- [ ] Owner sign-off.

## Rollback

There is no in-place rollback after step 5 (V1 code cannot run on the V2 schema; the deploy script
refuses to start the previous image on it). Follow `deploy/README.md`, "Restoring the pre-migration
dump":

1. Stop `api` and `web`.
2. Restore the dump into a **new** database (`--no-owner --exit-on-error`); never
   `pg_restore --clean` into the migrated one (V2 tables and foreign keys survive it).
3. `verify.sql` on the restored copy; it must equal `verify-before.txt`.
4. Swap the names (the migrated database is kept as `<db>_failed_<ts>`; nothing is dropped).
5. `ssh deploy@<host> rollback` starts the previous V1 image, which the script now accepts.

Anything written between the dump and the rollback is lost (it stays in the `_failed_` database);
that is why the window is frozen. Rehearsed on the 2026-12-02 copy: after migrate + cut-over the
restored database's `verify.sql` output was identical to the original's.
