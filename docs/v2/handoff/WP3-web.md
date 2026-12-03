# WP3 — Attendance (web half): hand-off

Branch `feat/v2-rewrite` (uncommitted). Scope: SPEC §6.1 attendance routes/dialogs and §8.3 WP3 screens. Files: `apps/web/src/features/attendance/**` only (the four WP1 placeholders filled, not renamed).

## Delivered

| File                                              | What                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api.ts`                                          | Typed queries under `queryKeys.attendance` and `useDomainMutation('attendance', …)` mutations for every §4.9 attendance endpoint                                                                                                                                                          |
| `clock-card.tsx`                                  | `ClockCard` (clock.js:24-35): live `h:mm:ss` clock, chip, worked hours ticking on a live day, Clock in / Clock out (confirm "Clock out?"), toasts, "Correct time" link, late banner with D12 text, pending/rejected correction calls                                                      |
| `my-attendance-page.tsx`                          | My Attendance: header with `shiftText`, KPIs (always this month), award card, history with Month/Year picks                                                                                                                                                                               |
| `award-card.tsx`                                  | Award card with D3 (Perfect Attendant = no late, trophy; Time Champion = 1..L, medal), "Last month: …" chip (no preview cycling), miss tile                                                                                                                                               |
| `history-card.tsx`                                | `AttendanceHistoryCard` (own/other/bare titles, Late #n notes, Corrected chip, exception note, "Mark as exception", Correction column, footer with the **2**-day text), `MonthOverview` (member detail KPIs, attendance.js:48-56)                                                         |
| `team-attendance-page.tsx`                        | Team attendance: KPIs for the roster day, Correction requests (canManage), Late arrival follow-ups (footer from the limit), roster (prev/next working day, Today, Department/Employee filters for canManage, Corrected chip), monthly history with employee picker, "No team members yet" |
| `team-head.tsx`                                   | Header + `Team                                                                                                                                                                                                                                                                            | Office time`segmented control (canManage) switching`/team-attendance`↔`/team-attendance/office-time` |
| `office-time-page.tsx`                            | Office time tab: time pickers, live preview, validation order and copy from `@repo/domain`, "Nothing has changed", confirm text, pending-change banner + Remove change, Changes log                                                                                                       |
| `correction-dialog.tsx` (`correct`)               | Request a correction / exception (evidence upload), time validation, `Send to {finalBy}`, server 409 → toast                                                                                                                                                                              |
| `review-correction-dialog.tsx` (`fixyes`/`fixno`) | Approve (Note, "Mark as exception instead" when `canMarkAsException`) / Reject (Reason required); prototype toasts                                                                                                                                                                        |
| `attendance-exception-dialog.tsx` (`attexc`)      | Mark as exception (evidence with `subjectUserId`, reason required)                                                                                                                                                                                                                        |
| `parts.tsx`, `format.ts`                          | `DayResultChip`, `MonthPicks`, `PersonCell`; cell texts `inText`/`outText`/`workedText`, `clampMonth`, `monthKey`                                                                                                                                                                         |
| `index.ts`                                        | Public surface: `ClockCard`, `DayResultChip`, `AttendanceHistoryCard`, `MonthOverview`, `MonthPicks`, `useTodayStatus`, `useAttendanceMonth(userId, month?)`, `useWorkforce`, `useWorkforceClock`, `inText`/`outText`/`workedText`                                                        |

**For WP2 (member detail, people.js:33-43):** `const { data } = useAttendanceMonth(id, month)`; header right = `<MonthPicks range={data} value={data.month} onChange={…} />`; then `<MonthOverview data={data} />` and `<AttendanceHistoryCard data={data} bare />`.
**For WP5 (dashboards):** `<ClockCard />` is self-contained; `useWorkforce()` / `useWorkforceClock()` return server-sorted rows; use `inText`/`outText`/`workedText` for the clock table cells.

## Checks (my files)

| Check                                                       | Result                                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `vitest` `src/features/attendance`                          | 13 tests green (whole web suite: 23 files, 145 tests green)                                                                     |
| eslint / `tsc --noEmit` / prettier on `features/attendance` | clean                                                                                                                           |
| Browser, 1280 px, vs prototype on :4173                     | Team attendance, My Attendance, correction dialog, Office time match layout and copy (real API + Docker Postgres + `seed-demo`) |
| Browser, 390 px                                             | My Attendance: phone cards, KPI rows, award tiles OK                                                                            |

The local stack used `hrms-v2-wp3-pg` (port 55434, DB `hrms_wp3_demo_it`), API on 3013, web on 5183 (3000 was taken); all stopped and the container removed.

## Deviations

1. **`excuse` dialog not built here**: SPEC §6.1 assigns `features/leave/excuse-dialog.tsx` to WP4 (leave exception, leave.js:132-135); I own only attendance files.
2. Clock card with a pending **exception** request reads "Exception request sent. Waiting for {finalBy}." (the prototype only had the time variant, which would print an empty time).
3. Month pickers in the team history send the picked month and let the server clamp (same result as `histMonth`); My Attendance clamps on the client.
4. Picker/filter/day state lives in component state (the prototype's `S`), not the URL; dialogs keep it because they only add `?d=`.
5. Roster employee filter is applied on the client over the department-filtered server rows (the server's `userId` filter is not used), so the Employee options always list the department.

## Not checked

Prototype side-by-side at 390 px for Team attendance and dialogs; keyboard-only run of the flows (relies on WP1 components); axe check (WP7).
