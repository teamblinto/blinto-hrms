# WP5 (web): Calendar, notifications, search and dashboards, hand-off

Scope: the web half of SPEC §8.3 WP5 (the backend half is in `WP5-backend.md`). Nothing is committed. Files are under `apps/web/src/features/{calendar,notifications,search,dashboard}/**`. The WP1 placeholders were filled in, and no file was renamed.

## Delivered

**Calendar** (`features/calendar/`)

- `calendar-page.tsx` follows `screens.js:66-85` and `mobile.js:18-32`:
  - Header: "Blinto calendar", with a "Manage…" or "See…" subtitle. "Export PDF" (`window.print()`) and "Create event" appear only for `canManage`.
  - Month card: previous/next month buttons and the legend buttons (`monthKinds`: leave types for HR-family, "On leave" for others).
  - Phone dot calendar, built with WP1's `PhoneCalendar` and `companyDay`.
  - Desktop grid, built with WP1's `MonthGrid`:
    - Holidays appear as `ev holiday`.
    - Events appear on every day they cover (D9).
    - Approved leave appears on working days as `First: Type` or `First: On leave`, with class `annual|casual|sick|leave`.
  - The month on screen is kept in `?m=YYYY-MM`, so it survives opening and closing dialogs; every dialog link carries it.
- `kind-dialog.tsx` (`?d=kind&id=`), `event-details-dialog.tsx` (`?d=details&id=`), `event-dialog.tsx` (`?d=event[&id=]`):
  - Copy is verbatim from `screens.js:124-136`. Saving the event dialog shows the toast "Event saved" and navigates to `/calendar?m=<start month>` (`app.js:178`).
  - The event dialog renders nothing unless the user has `canManageEvents`. The kind dialog renders nothing for an unknown kind or one the user may not see.
  - Server `details` messages are shown under the matching fields.
- `UpcomingCard` ("Coming up", `attendance.js:29-32`) is exported from `features/calendar/index.ts`.
- `api.ts` holds the calendar hooks. The save mutation goes through `useDomainMutation('calendar')`.

**Notifications** (`features/notifications/notifications-dialog.tsx`)

- Port of `topbar.js:26-29`: `.back.clear > .dlg.npop`, "Mark all as read", All / Action (red count) / Information tabs, and the empty state "No notifications".
- It reads `GET /notifications` under WP1's `NOTIFICATIONS_KEY`, the same cache entry as the bell.
- Opening an item, or its button, marks that key read. "Mark all as read" sends every current key.
- The read state updates the shared cache immediately, so the bell dot follows before the server answers; the list is then refetched.

**Search** (`features/search/`)

- `findItems` ports `topbar.js:35` without payroll and announcements. It lists the nav items, then:
  - "Apply for leave" (`canApplyLeave`).
  - "Correct my time today" (from `TodayStatus.day.canRequestCorrection`).
  - "Create event" (`canManage`).
  - "Notifications" and "Profile settings".
- Matching is a substring match. Enter opens the first match; no match shows "No matches".

**Dashboards** (`features/dashboard/`, §7.18)

- HR, Admin and Owner see:
  - A hero: avatar, date, greeting, WP3's `ClockCard`, and tiles. The tiles are Today's attendance; Present today (`clockedIn/staff` from `useWorkforceClock`); Waiting for you (nav counts `team`/`teamattendance`, with `zero` styling); and, for the HR role only, Your leave balance.
  - "Workforce clock in today", ordered and tabbed as in `attendance.js:120-126`.
  - "Coming up", except for ADMIN.
- Everyone else sees:
  - The hero with Leave balance and Monthly late allowance (`N left` / "None left" / "Over, HR review").
  - "Team leave waiting for you" for leads (WP4's `TeamLeaveTable`, in the card with "All team requests").
  - Attendance and Leave score cards (`home.js:18-46`, from `useAttendanceMonth(...).kpis` and `useLeaveOverview(...).score`).
  - "Workforce Status": my department first, then people in the office, then by name. It has tabs and shows no times (D7).
- Workforce clock rows and the leave overview are fetched only by the tiles that show them, so employees never call the HR-only `workforce/clock` endpoint.

## Dependencies on other features

Everything is used through the public `index.ts` files only:

- `@/features/attendance`: `ClockCard`, `useTodayStatus`, `useWorkforce`, `useWorkforceClock`, `useAttendanceMonth`.
- `@/features/leave`: `TeamLeaveTable`, `useLeaveOverview`.

When I finished, both index files had WP3's and WP4's real implementations, not stubs. Their signatures match what I used: no-prop components, and `useAttendanceMonth(userId, month)`.

## Checks (my files)

| Check                                  | Result                                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `eslint` on the four feature folders   | clean                                                                                                                    |
| `tsc -b` (web)                         | clean                                                                                                                    |
| `prettier --check` on the four folders | clean                                                                                                                    |
| `vitest` on the four folders           | 4 files, 27 tests pass                                                                                                   |
| whole web suite                        | 23 files, 145 tests pass (an earlier run had one failure in WP4's `leave.test.tsx`, which they were editing at the time) |

The tests cover:

- Calendar: privacy (colleagues see "On leave", my own leave and HR see the type), multi-day events on each day, weekends left empty, legends per role, Export PDF calls `print`, month navigation keeps `?m=`, the kind dialog per role, and the event dialog (employee gets nothing, required fields, end-date rule, the PATCH body, redirect and toast).
- Notifications: tabs and badge, marking one item read, mark all, the update showing while the POST is still in flight, and the empty state.
- Search: items per role, matching, "No matches", and Enter.
- Dashboards: ordering, tab counts, the score formula, both dashboards per role (the lead card, late chips, waiting links, no "Coming up" for Admin). WP3/WP4 surfaces are mocked at their `index.ts`.

**Browser check.** I built the API, ran it against Docker Postgres (`hrms-v2-wp5-pg`, seeded with `seed-demo`), and ran the Vite dev server. I compared side by side with the prototype on :4173:

- HR dashboard, lead dashboard, calendar, notifications panel and event dialog at 1280 px. Layout and copy match.
- Phone calendar at 390 px. It renders the dot grid and the selected day's list with the tab bar.

The container and the servers were stopped and removed afterwards.

## Deviations and notes

1. **Grid days outside the month** show holidays (fetched for the whole 6-week grid) and any month data that overlaps them. Events or leave that sit only in the neighbouring month are not drawn, because `/calendar/month` is scoped to the month.
2. **Print styles:** the prototype has no `@media print` rules, so "Export PDF" is just `window.print()`. No print CSS was added (§0.1).
3. **Kind-dialog date for events and leave** that started in the previous month is the 1st of the shown month, the same as the prototype's leave handling.
4. **No design changes are requested.**
