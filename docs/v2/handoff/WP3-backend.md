# WP3 — Attendance (backend half): hand-off

Branch `feat/v2-rewrite` (uncommitted). Scope: SPEC §7.2–7.7, §4.9 attendance endpoints, §4.10 attendance scores, §5.2 `AttendanceQueryService`, §5.5 `award-close`. The web half (`apps/web/src/features/attendance/**`) is not started.

## Delivered

**`packages/domain/src/attendance/`** (pure, no I/O; `today`/`nowMinutes` are parameters)

| File             | Contents                                                                                                                                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `office-time.ts` | `officeTimeOn`, `upcomingOfficeTime`, `shiftText`, `fullDay`, `TIME_FIELDS`, `timeShow`, `officeTimePreview`, `validateOfficeTime` (prototype order + copy), `officeTimeBase`, `officeTimeDiff`, `officeTimeUnchanged`, `officeTimeConfirmText`, `upcomingBanner`, `onTimeBy` |
| `day-record.ts`  | `arrival`, `baseDay` (§7.4 steps 1–7), `dayRecords` (late numbering per month + plain `LATE`), `excusableDay`, `isLate`, `RESULT_LABEL`, `RESULT_CHIP`, `whereabouts`                                                                                                         |
| `late.ts`        | `LATE_STEPS`, `lateStepText` (D12), `lateNote`, `ordinal`, `followUpFooter`, `lateFollowUp`                                                                                                                                                                                   |
| `corrections.ts` | `fixDays` (D2: 2 working days), `canCorrect`, `notEligibleMessage`, `validateCorrectionTimes`, `recordedText`, `exceptionNote`, `exceptionReason`                                                                                                                             |
| `award.ts`       | `awardState` (D3), `AWARD_LABEL`, `awardText`, `awardHeading`, `championRule`, `missRule`                                                                                                                                                                                     |
| `scores.ts`      | `attendanceScore` (§7.6.1), `monthKpis`, `lateAllowanceText`, `leaveDaysIn`, `integrationCounts` (§4.10)                                                                                                                                                                      |

**`apps/api/src/modules/attendance/`**

- `DayRecordsService.load(users, from, to, actor)` is the single path from rows to day records: loads records, corrections, exceptions, approved leave (Core `ApprovedLeaveReader`), holidays and office-time versions, runs `dayRecords` from the 1st of the month (so late numbers are right), and returns wire `AttendanceDay`s with `canRequestCorrection` / `canMarkException` for `actor` and the exception note per `canSeeExceptionNote`.
- Endpoints exactly as §4.9: clock-in / clock-out / today, `users/:userId/month` (`me`, month clamped to joining month..this month), roster (canManage: all staff + department/employee filters; lead: own department minus self, filters ignored; date ≤ today), workforce (whereabouts only), workforce/clock (canManage), late-follow-ups, corrections list/create/approve/reject, exceptions, office-time GET/PUT/DELETE upcoming, `GET /attendance/scores` (`@ApiKeyScope('attendance:read:any')` or canManage human).
- Clock: business date in org TZ, server instant, one row per day via `INSERT … ON CONFLICT DO UPDATE … WHERE first_clock_in_at IS NULL`; clock-out is a conditional `UPDATE … WHERE last_clock_out_at IS NULL`. Rejects on approved full-day leave; half-day leave may clock in.
- Corrections: eligibility via `canCorrect` (one per day ever, latest 2 working days, not leave/half-day/not-employed, not the owner); TIME validation per prototype; snapshot of the recorded times; evidence attached through `FilesService.attach` (purpose `CORRECTION_EVIDENCE`). Approve/reject are conditional updates (`WHERE status='PENDING'`); review needs `above` (HR cannot review HR, Admin can); approving TIME rewrites the record (sources `CORRECTION`, keeps the existing out when none was requested); EXCEPTION or "as exception" inserts `attendance_exceptions` with `reason + ' ' + note`.
- Direct exception: `canMarkAttendanceException` (no date window), evidence purpose `ATTENDANCE_EXCEPTION_EVIDENCE` and its `subject_user_id` must be the excused person.
- Office time: versions, one pending change, apply/remove in a transaction under `pg_advisory_xact_lock(JOB_LOCK.OFFICE_TIME)`, break copied from the current version, one `office_time_changes` row per changed field (cascade on remove), "Nothing has changed".
- Awards: live state for the month card (stored result wins once closed), `lastMonth` = stored else computed live; `award-close` job (daily 00:15 Dhaka + 30 s after boot, `runExclusive(JOB_LOCK.AWARD_CLOSE)`), closes the previous month from the 3rd working day when no correction dated in it is pending, else from the 10th; `INSERT … ON CONFLICT DO NOTHING`; owner excluded.
- Audit (§5.4): `CLOCKED_IN`, `CLOCKED_OUT`, `CORRECTION_REQUESTED` (old = recorded times, new = request), `CORRECTION_APPROVED/REJECTED` (old = original record + request incl. requester and reason, actor = reviewer, new = decision, note, as-exception; `created_at` = decision date), `ATTENDANCE_EXCEPTION_MARKED` (old = the day's result and times), `OFFICE_TIME_SAVED` (old = base, new = values + diff), `OFFICE_TIME_CHANGE_REMOVED`, `AWARDS_CLOSED`.
- `AttendanceQueryService` (exported) with the exact §5.2 signatures. **Nav count contribution:** `teamattendance = canManage(actor) ? (await attendanceQuery.correctionsReviewableBy(actor)).length : 0` (it already filters to rows the actor can decide).

`packages/types/src/attendance.ts` and `integration.ts` are unchanged (the §4.5 / §4.8 shapes were sufficient).

## Evidence

| Check                                                                   | Result                                                                                                   |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `packages/domain` vitest                                                | 7 files, 242 tests green (WP3: `day-record.test.ts`, `office-time.test.ts`, `rules.test.ts` = 63 tests)  |
| `apps/api` IT, own Docker `postgres:18-alpine` (port 55434, `*_it` DBs) | `test/attendance/*` 3 files, 23 tests green; whole IT suite 9 files, 93 tests green                      |
| eslint / prettier on owned paths                                        | clean                                                                                                    |
| `tsc --noEmit` (domain, api)                                            | no errors in WP3 files (api shows one WP4 error in `modules/leave/person-today.service.ts`, in progress) |

IT coverage: clock conflicts (`ALREADY_CLOCKED_IN`, `ALREADY_CLOCKED_OUT`, `NOT_CLOCKED_IN`, `ON_LEAVE_TODAY`, half-day allowed), month derivation (grace, late #1–3, D12 step, plain Late, leave, half day, KPIs, award over, clamp, 404 for others' months, owner nulls), correction window / duplicate / validation, approve TIME → "Corrected" + record sources + SOP audit, HR-cannot-review-HR / Admin can / lead 404, reject requires reason, approve-as-exception + note visibility, exception request with evidence, direct exception rights/repeat/not-excusable, office time validation/pending/replace/remove/cascade/today-replaces-today, roster scopes + filters + KPIs + weekend, follow-ups, workforce sort and privacy, query service, scores shape snapshot (API key, HR, 403 employee/lead/wrong scope, month validation), award-close closing rule (2nd day no, 3rd day + pending no, 10th yes), idempotency, advisory-lock skip, closed award on the month card, `lastMonth`.

## Deviations (small, with reasons)

1. Clock-out without a clock-in → 409 `NOT_CLOCKED_IN` "You have not clocked in today." (§7.3 only names `ALREADY_CLOCKED_OUT`; the distinct code lets the web pick the right copy).
2. Correction not eligible → 409 `CORRECTION_EXISTS` / `OUTSIDE_CORRECTION_WINDOW` with the prototype toast text as `message`. Office-time "Nothing has changed" → 400 `NOTHING_CHANGED`. Not excusable → 400 `NOT_EXCUSABLE`; already excused → 409 `ALREADY_EXCUSED`; decided correction → 409 `CORRECTION_DECIDED`.
3. `awardState` returns `NONE` when the person was not employed on any working day of the month (otherwise a new joiner's `lastMonth` would read "Perfect Attendant").
4. Extra files beyond §5.1's list to keep services under ~400 lines: `month.service.ts`, `team.service.ts`, `scores.service.ts`, `dto/attendance.dto.ts`.
5. `latestOfficeTimeChange().changeId` = the version id; migrated versions (`created_by_id IS NULL`) are never reported.
6. Integration `freeLateAllowance` uses the office time of each person's last counted working day (falls back to the month's last counted calendar day when none).
7. KPI `limit` for a past month = limit in force on that month's last day (current month: today).
8. Approving an exception for a day that already has one keeps the existing exception (`ON CONFLICT DO NOTHING`); the correction is still marked approved.
9. Direct exceptions only for working days; `monthly_awards.working_days` stores the person's employed working days.
10. Clock-in before `joined_on` is not refused (spec is silent); such days still show "Not employed yet".

## Requests for files I do not own

1. **WP0 — test harness** (`apps/api/test/support/app.ts`): `freezeToday` says "for the rest of the test file", but `vitest.it.config.mts` has `restoreMocks: true`, which restores the spies before every test. Domain WPs must call it in `beforeEach` (WP3 does). Suggested doc fix:
   ```diff
   -/** Freezes the business clock (`today`, `nowMinutes`) for the rest of the test file. */
   +/** Freezes the business clock (`today`, `nowMinutes`) for the current test (restoreMocks undoes it; call in beforeEach). */
   ```
2. **WP5 — nav counts**: use `correctionsReviewableBy(actor).length` for `teamattendance` (canManage only), and `clockEventsToday()` for the `in:`/`out:` notification items.

## For the WP3 web half

Use `@repo/domain` for previews and copy: `officeTimePreview`, `validateOfficeTime`, `officeTimeConfirmText`, `upcomingBanner`, `shiftText`, `RESULT_LABEL`/`RESULT_CHIP`, `lateNote`, `followUpFooter`, `recordedText`, `notEligibleMessage`, `awardText`/`awardHeading`/`championRule`/`missRule`, `lateAllowanceText`, `validateCorrectionTimes`. Field-level 400s carry `details` keyed by the DTO field names (`end`, `graceMinutes`, `latestArrival`, `monthlyLateLimit`, `startsOn`, `clockIn`, `clockOut`, `reason`, `date`).

## Not checked

- No API unit specs (integration tests cover the services against real Postgres).
- `pnpm build` / repo-wide `pnpm check` not run (other WPs are mid-edit).
