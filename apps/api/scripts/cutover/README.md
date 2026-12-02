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

Pick a window outside office hours (ideally a weekend evening) so nobody is clocked in.

1. **Freeze.** Announce the window and block users at the proxy (maintenance page), keeping the
   V1 `api` service up for step 2 only.
2. **Oracle.** For every active user call V1 `GET /api/v1/leave/balances/:userId` (2026) with an
   admin session and save
   `[{userId, employeeCode, leaveTypeCode, allocated, carriedForward, adjustments, openingUsed, remaining}]`
   as `v1-balances-2026.json` in the operator workspace. Then stop the V1 `api` service (the
   `db` service stays up).
3. **Verify before.** `verify.sql` → `verify-before.txt`.
4. **Backup.** `pg_dump -Fc` → `/var/backups/blinto-hrms/pre-migrate-<ts>.dump` (the deploy script
   does this and aborts if it fails). Copy it off the server. **Restore-test it** into a scratch
   database (`createdb x && pg_restore --no-owner --exit-on-error -d x <dump>`; exit 0 and
   `verify.sql` on `x` equals `verify-before.txt` apart from the `sessions` row).
5. **Migrate.** Deploy V2; the `migrate` service runs `migration:run` only (no seed). Expect 11
   new migrations (49 rows in `migrations`).
6. **Verify after migrate.** `verify.sql` → `verify-after-migrate.txt`; `diff` against before
   (expectations below).
7. **Cut-over script** (operator workspace, one transaction, idempotent):
   `psql -X -v ON_ERROR_STOP=1 -v oracle_file=v1-balances-2026.json -f cutover.sql`. Any failed
   assertion rolls everything back; fix the config and re-run.
8. **Verify after cut-over.** `verify.sql` → `verify-after-cutover.txt`; `diff` against
   after-migrate.
9. **Start the API** and run the smoke checks.
10. **Go / no-go** (below). No-go → rollback.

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
- V-B1 `diff` is **not** expected to be 0 yet: the migration's opening backfill is not V1's
  figure for granted types (see the rehearsal report); the cut-over script replaces it.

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
- [ ] `migration:run` finished; 49 rows in `migrations`.
- [ ] V-H1: no V1 history table checksum changed by the migration.
- [ ] V-C1, V-H2, V-U1, V-U4, V-K1, V-L1–L3, LEDGER, V-A1, V-X1 equal before/after migrate.
- [ ] V-U2 = 0, V-D1 = 0, V-O1 unresolved = 0, V-A3 mismatches = 0.
- [ ] Cut-over script committed; a second run reports 0 changes for every step.
- [ ] Exactly one OWNER; system account flagged; V-B1 diff = 0 for every active FULL_TIME row (oracle check inside the script passed).
- [ ] Integration endpoints 200 with the existing key, legacy shape.
- [ ] Role smoke sign-ins pass; queue and Team members as expected.
- [ ] Owner sign-off.

## Rollback

There is no in-place rollback after step 5 (V1 code cannot run on the V2 schema):

1. Stop `api`.
2. `dropdb`/`createdb` the database (or restore into a new one and repoint), then
   `pg_restore --no-owner --exit-on-error -d <db> pre-migrate-<ts>.dump`.
3. Redeploy the previous V1 image.
4. Run `verify.sql` and diff against `verify-before.txt` (expect equality).

Anything written between step 1 and the rollback is lost; that is why the window is frozen.
