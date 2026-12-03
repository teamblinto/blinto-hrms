# WP5 (backend): Calendar and notifications, hand-off

Scope: the API half of SPEC §8.3 WP5. The web half (calendar page, notifications panel, search dialog, dashboards) is not done yet. Nothing is committed.

## Delivered

**Calendar** (`apps/api/src/modules/calendar/`)

- `GET /calendar/month?month=`: returns `CalendarMonth`. `month` is optional and defaults to the current month. It is validated with `month must look like 2026-09.`
  - Holidays: active holidays in the month.
  - Events: events that overlap the month and are not cancelled. Department-scoped V1 events are visible only to that department and to `canManage`.
  - Leave: APPROVED leave of ACTIVE, non-system people that overlaps the month. Privacy follows `canSeeLeaveDetailsOnCalendar`: anyone else gets `type: null` and `half: null` ("On leave").
  - Ordering: leave is sorted by `from`, then name. Events are sorted by start date, then title.
  - Legend kind lists: there is no separate endpoint. The web filters `CalendarMonth` the way `monthItems` does (`screens.js:58-65`).
- `GET /calendar/upcoming`: the "Coming up" list. Takes the next 4 items from visible events with `end ≥ today` (date = max(start, today), sub = time text) and holidays `≥ today` (sub "Public holiday").
- `GET /calendar/holidays?from=&to=`: both dates are required. A range with `to < from` or longer than 731 days → 400.
- `GET /calendar/events/:id`: returns 404 when the event is missing, cancelled or not visible to the caller.
- `POST /calendar/events` and `PATCH /calendar/events/:id`:
  - Permission: `canManageEvents`, else 403.
  - Validation messages: `This field is required.` (title), `End date must be on or after the start date.` (`details.endDate`), `Choose an event type.`, `Enter a valid date.`
  - Defaults on create: no times, no location, scope ALL (D9).
  - Text fields are trimmed. An empty description is stored as null.
  - Audit: `EVENT_CREATED` with the new fields. `EVENT_UPDATED` stores only the fields that changed (old and new); an edit that changes nothing writes no audit row.
  - There is no delete endpoint (D9, §10.4).
- `scripts/load-holidays.ts <file.csv> [--replace-year YYYY]`:
  - The logic lives in `holidays-loader.ts`, so it is unit- and integration-tested.
  - Input: optional `date,name` header; the name may be quoted and may contain commas. Bad dates, empty names and duplicate dates are rejected with the line number.
  - Behaviour: upserts by active date (insert, or rename). With `--replace-year`, that year's active holidays missing from the file are deactivated, and every date in the file must be in that year.
  - It runs in one transaction and writes a `HOLIDAYS_LOADED_BY_SCRIPT` audit row only when something changed. A second run with the same file changes nothing.

**Notifications** (`apps/api/src/modules/notifications/`)

- `GET /notifications` follows §7.14:
  - `notification-items.ts` is a pure builder that ports `topbar.js:4-24` plus D11 and returns every key in the §7.14 order.
  - `NotificationsService` loads the data that builder needs.
  - Subjects are limited to ACTIVE, non-system staff, never the caller.
  - "Clocked in/out" items have no times, and their text is the department name.
  - "Recent" means 30 business days. Lead and employment changes use the caller's latest change. A "You now lead" item appears only while the caller still leads that department.
- `POST /notifications/read`:
  - Takes 1..500 keys, each at most 200 characters.
  - Keys are intersected with the caller's current keys, so unknown keys are ignored and never stored.
  - Stored with `INSERT … ON CONFLICT DO NOTHING`.
- `GET /nav-counts`:
  - `team` = decidable leave, plus review requests when `canManage`.
  - `teamattendance` = reviewable corrections when `canManage`, else 0.
- `notification-reads-prune` job: daily at 03:30 Dhaka time and once 30 s after boot, under `runExclusive(JOB_LOCK.READS_PRUNE)`.

**Search and dashboard:** SPEC defines no server endpoints for these. Search is client-side (§7.18), and the dashboards compose WP3/WP4 hooks plus `/calendar/upcoming` and `/nav-counts`.

## Building against §5.2 (important)

WP3 and WP4 have not exported `AttendanceQueryService` or `LeaveQueryService` yet. `query-ports.ts` declares their §5.2 signatures as the abstract-class tokens `AttendanceQueries` and `LeaveQueries`. `notifications.module.ts` currently binds both to `null`: the app boots, and the items that depend on them are left out (a warning is logged at boot).

When both services land, change only `notifications.module.ts`:

```diff
+import { AttendanceModule } from '../attendance/attendance.module';
+import { AttendanceQueryService } from '../attendance/attendance-query.service';
+import { LeaveModule } from '../leave/leave.module';
+import { LeaveQueryService } from '../leave/leave-query.service';
 …
-    CalendarModule,
+    CalendarModule, AttendanceModule, LeaveModule,
 …
-    { provide: AttendanceQueries, useFactory: () => null },
-    { provide: LeaveQueries, useFactory: () => null },
+    { provide: AttendanceQueries, useExisting: AttendanceQueryService },
+    { provide: LeaveQueries, useExisting: LeaveQueryService },
```

The integration tests already override both tokens with stubs (`test/notifications/stub-app.ts`), so they keep working after the switch. Expectations of the real services that the tests assume:

- `clockEventsToday` returns active staff.
- `decidableBy` returns both PENDING_MANAGER and PENDING_FINAL requests.
- `CorrectionRow.requestedIn` is set for TIME corrections.

## Deviations and decisions

1. **Clock reminder.** It needs today to be a working day, the caller to be active staff who has joined, no clock-in (`todayFor`), and no full-day APPROVED leave (`ApprovedLeaveReader`, `half = null`). The time is `officeTimeOn(today).start`. System accounts get no reminder.
2. **`rules:` item.** Like the prototype, only the newest version with a line for my employment type (or everyone) is shown, not one item per version.
3. **Icons.** In/out items use `clock`. D11 has no prototype icon.
4. **Calendar leave `half`** is hidden as well as `type` for people who cannot see details.
5. **Calendar reads `leave_requests` directly** (as a read-only entity), because `ApprovedLeaveReader` does not return the request `id`, and `CalendarLeaveEntry` needs it.
6. **`POST /notifications/read` writes no audit row.** §5.4 has no action for it; it is read state only.
7. **Copy not in the prototype:** `Enter a valid date.`, `Choose an event type.`, `Use 200 characters or fewer.` / `Use 2000 characters or fewer.` (title and description bounds), and `Choose a range of at most 731 days.`
8. **`packages/types`** is unchanged; the WP0 definitions were enough.

## Requests for files owned by others

- WP0 (optional): add `id` to `ApprovedLeaveReader.approvedLeaveBetween` rows, so the calendar can use it instead of its own query (deviation 5).

## Evidence

All results are from this checkout, using the Docker `postgres:18-alpine` container `hrms-v2-wp5-pg` on port 55436, which has since been removed.

| Check                                                                       | Result                                                                                               |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `vitest run` (API unit suite)                                               | 16 files, 134 tests green. WP5 adds 23 of them: `notification-items.spec.ts` and `calendar.spec.ts`. |
| `vitest run --config vitest.it.config.mts test/calendar test/notifications` | 2 files, 18 tests green                                                                              |
| `tsc --noEmit`, `eslint`, `prettier` on WP5 files                           | clean. Remaining `tsc` errors are in `test/people/people.it-spec.ts` (WP2's, in progress).           |
| `scripts/load-holidays.ts` on a freshly migrated scratch DB                 | first run "2 added", second run "2 unchanged"; one audit row                                         |

The integration tests cover:

- Calendar: privacy for a colleague, the owner and HR; suspended people and pending leave excluded; multi-day events; department scoping and cancelled events; validation copy; 403 for employees; audit rows; holiday range limits; "Coming up"; and the loader being idempotent and replacing a year.
- Notifications: the clock reminder (including on leave and on a holiday); in/out items without times, excluding suspended and system accounts; trial items only for active people below the caller; the `p:` item text; lead and employment items; events within four days; read state across two sessions, per user, with unknown keys ignored and "mark all" working; body validation; nav counts for HR and for a lead; the prune job; and 401 without a session.

## Not done / risks

- Nothing has run against the real WP3/WP4 services; the integration tests use stubs.
- No web work.
