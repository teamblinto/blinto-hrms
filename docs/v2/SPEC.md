# Blinto HRMS V2: Implementation Spec

Status: **contract for implementation.** Date: 2026-12-02.
Audience: the 5–8 implementation agents and the reviewer. If this document and your judgement disagree, follow this document and raise the point in your hand-off note; do not improvise.

Inputs this spec is derived from (read-only, outside the repo):

- `phase1/PHASE1-ANALYSIS.md` (V1 audit), `phase1/DECISIONS.md` (product decisions; Round 2 and Round 3 override earlier rounds), `phase1/v2-prototype-inventory.md`, `phase1/prod-snapshot/SNAPSHOT-FINDINGS.md` + `schema.sql`.
- The V2 prototype `blinto-hrms-main/` (`index.html`, `js/*.js`, `css/*.css`). **It is the source of truth for UI, copy and behaviour**, except where this spec states a DECISIONS override. Citations look like `leave.js:50` (line numbers of the prototype source file).
- The V1 codebase (this repo).

Privacy rule for this repo: no real names, emails or employee codes appear in code, fixtures, tests, docs or commit messages. Fixtures use fictional people. Data-specific cut-over values (who is Owner, who leads what, who is suspended) live in a config file **outside** the repo (§2.6).

---

## 0. Global conventions (apply to every work package)

### 0.1 The one rule about scope

**If a screen or control is not in the prototype, it is not built.** Operations that have no prototype UI are DB/script-only: role assignment, add/rename department, holidays, suspend/offboard, API keys, password reset, event delete. Do not add buttons, filters, pages, tabs or fields that the prototype does not have. Payroll and announcements are **not built** (their prototype code is "switched off").

### 0.2 Decisions that override the prototype (summary; details in §7)

| #   | Prototype                                                                           | V2 behaviour                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | HR = "People & Culture" department; only the `manager` persona acts as line manager | HR authority = `role` column. **Any department lead** acts as line manager for members of the department they lead.                                                                                                      |
| D2  | Correction window = latest **3** working days (`attendance.js:14-15`)               | Latest **2** working days, today included. All copy saying "3" says "2".                                                                                                                                                 |
| D3  | Award: Time Champion = no late; Perfect Attendant = late ≤ limit                    | **Perfect Attendant = no late arrivals. Time Champion = 1..limit allowed late arrivals.** Other disqualifiers unchanged (§7.6).                                                                                          |
| D4  | No carry-forward                                                                    | Unused **Annual** carries forward to next year, carried days capped at **60**; automatic at each rollover.                                                                                                               |
| D5  | Balances: full yearly entitlement                                                   | **2026** uses V1's figures (opening balance from V1). V2 entitlements from **2027-01-01**.                                                                                                                               |
| D6  | Password rule 8+ chars (`app.js:200`)                                               | **12+ characters, 1 uppercase, 1 number.** Help text: "At least 12 characters, 1 uppercase letter and 1 number." Error: "Use at least 12 characters, 1 uppercase letter and 1 number." Current password **is** verified. |
| D7  | WFH whereabouts                                                                     | Removed. Whereabouts: On leave / Not in yet / Left for the day / In office.                                                                                                                                              |
| D8  | Profile saves name only; email editable                                             | Name, phone and photo are saved. **Email is read-only** for everyone on Profile.                                                                                                                                         |
| D9  | Events save only title/date/text                                                    | Store type, start and end date; time/place/audience take defaults (`All day`, `To be confirmed`, `All departments`). Multi-day events show on every day. No delete UI.                                                   |
| D10 | Employee ID `BL-000N` from array index                                              | `users.employee_code` (`BLT-####`), auto-generated for new members.                                                                                                                                                      |
| D11 | Notifications: prototype items                                                      | Prototype items + "X clocked in" / "X clocked out" for everyone (no time shown). Read state persisted per user.                                                                                                          |
| D12 | "After 9:30, HR review" hard-coded (`attendance.js:68`)                             | `After {latest arrival}, HR review` using the office time of that day.                                                                                                                                                   |
| D13 | Owner has no leave, corrections or award                                            | Same (kept).                                                                                                                                                                                                             |
| D14 | Leave type label `${type} leave`                                                    | Same, except Leave without pay displays as "Leave without pay" (no trailing "leave").                                                                                                                                    |
| D15 | "Forgot password?" toast says not in prototype                                      | Link kept; toast text: "Ask HR or Admin to reset your password." Reset is script-only (§5.6).                                                                                                                            |
| D16 | Google sign-in for any account                                                      | Existing ACTIVE members only. Unknown email → error "This Google account is not a Blinto team member." No signup queue.                                                                                                  |

### 0.3 Technical conventions

- **Stack (unchanged):** pnpm 11 + turbo; `apps/api` NestJS 11 + TypeORM 0.3 + Postgres 18; `apps/web` React 19 + Vite + react-router 7 + TanStack Query 5; `packages/types` (wire contract). New package: `packages/domain` (§0.4).
- **API prefix/version:** `/api/v1/...` (URI versioning, unchanged). Error envelope unchanged: `ApiErrorResponse { statusCode, code, message, path, timestamp, requestId?, details? }`. Field-level validation errors use `details: { <field>: [message] }` and the message is the **prototype copy** for that field so the web form can show it under the field verbatim.
- **Enums in Postgres:** new columns are `varchar(n)` + `CHECK (col IN (...))`. Never create a new PG enum. Existing V1 enum columns that V2 writes are converted to varchar+CHECK (§2).
- **Dates:** business dates are `date` columns, computed in the org timezone (`organization_settings.timezone`, `Asia/Dhaka`) with `apps/api/src/common/time/business-date.ts` (`businessDate`, `businessTime`, `instantAt`, `addDays`, `datesBetween`). Instants are `timestamptz`. On the wire: dates `YYYY-MM-DD`, months `YYYY-MM`, instants ISO-8601, clock times as **minutes since local midnight** (`number`, e.g. 510 = 8:30 AM).
- **Weekend:** Saturday and Sunday. A **non-working day** = weekend or an active holiday.
- **IDs:** uuid v4 PKs (existing `uuid_generate_v4()` default).
- **No pagination.** The org has < 50 people; every list is bounded by month/year or is small. Endpoints return arrays.
- **Server is authoritative** for every computed value (status, balances, checks, scores, awards, notifications). The web may preview using `@repo/domain` but always renders server results once they arrive.
- **Forms (web):** react-hook-form + zod (`@hookform/resolvers`). API DTOs: class-validator (existing pattern), with `whitelist` + `forbidNonWhitelisted` (existing global pipe).
- **Styling (web):** the prototype CSS is ported **verbatim** (§6.3); components emit the prototype's class names. Tailwind is removed from `apps/web`.
- **Copy:** every visible string comes from the prototype, quoted exactly, with the D-overrides above. When the prototype builds a string from data (e.g. `ui.js:84`), port the template literally into `@repo/domain` so server and web produce identical text.

### 0.4 New package `packages/domain` (`@repo/domain`)

Pure TypeScript, zero runtime dependencies, built with tsup exactly like `packages/utils` (copy its `package.json`, `tsup.config.ts`, `tsconfig.json`, `eslint.config.mjs`), tested with vitest. It holds:

- rule functions (time math, day records, late steps, awards, scores, leave day counting, balances, checks, policy breaks, auto-approval, office-time and rules validation),
- the **authorization policy functions** (§3),
- the copy templates those functions emit.

It imports types from `@repo/types` only. Both `apps/api` and `apps/web` depend on it (`"@repo/domain": "workspace:*"`). The API calls these functions after loading data; the web uses them for previews and for show/hide decisions. Nothing in `@repo/domain` does I/O or reads the clock: `today` and `nowMinutes` are always parameters.

---

## 1. Domain model

Naming: tables/columns snake_case (existing `SnakeNamingStrategy`); entity properties camelCase. "Kept" = V1 table V2 keeps using; "Altered" = kept with V2 columns added/converted; "New"; "Dead" = no V2 code reads or writes it (archived to schema `archive_v1` in a later, separate release; **never dropped**).

V2 entities map **only** V2 columns. Dead columns on altered tables are left in the table; when a dead column is `NOT NULL` without a default, the migration relaxes it (listed per table) so V2 inserts succeed.

### 1.1 `users` (Altered)

| Column                 | Type         | Null | Default / constraint                                                      | Notes                                                                                                                                                                                                                     |
| ---------------------- | ------------ | ---- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                     | uuid         | no   | PK                                                                        | kept                                                                                                                                                                                                                      |
| employee_code          | varchar(30)  | no*  | UNIQUE                                                                    | kept. *Backfill guarantees non-null for every row; then `SET NOT NULL`. Format `^[A-Z]+-\d{4,}$`. Generated by `nextEmployeeCode()` (existing `database/employee-code.ts`) for new members. Displayed as **Employee ID**. |
| email                  | varchar(255) | no   | UNIQUE (kept) + new `uq_users_email_lower` UNIQUE INDEX on `lower(email)` | stored lower-cased by V2                                                                                                                                                                                                  |
| password_hash          | varchar(255) | yes  |                                                                           | kept                                                                                                                                                                                                                      |
| google_sub             | varchar(255) | yes  | UNIQUE                                                                    | kept                                                                                                                                                                                                                      |
| first_name, last_name  | varchar(100) | no   |                                                                           | kept. V2 exposes **fullName** = `trim(first_name                                                                                                                                                                          |     | ' ' |     | last_name)`. On save, V2 splits the full name at the first space: first word → first_name, rest → last_name (may be `''`). |
| phone                  | varchar(30)  | yes  |                                                                           | kept                                                                                                                                                                                                                      |
| joined_on              | date         | no*  |                                                                           | kept; backfill null → `(created_at AT TIME ZONE tz)::date`, then `SET NOT NULL`                                                                                                                                           |
| role                   | varchar(20)  | no   | `'EMPLOYEE'`, CHECK IN ('EMPLOYEE','HR','ADMIN','OWNER')                  | converted from `users_role_enum`. `uq_users_single_owner` UNIQUE INDEX ON (role) WHERE role = 'OWNER'                                                                                                                     |
| status                 | varchar(20)  | no   | `'ACTIVE'`, CHECK IN ('ACTIVE','SUSPENDED','PENDING')                     | converted from `users_status_enum`. V2 only ever writes ACTIVE/SUSPENDED. Only ACTIVE may sign in.                                                                                                                        |
| is_system_account      | boolean      | no   | false                                                                     | **new**. Hidden from people lists, workforce, rosters, queues, notifications, calendars and scores. May still sign in.                                                                                                    |
| employment_type        | varchar(12)  | no   | `'FULL_TIME'`, CHECK IN ('FULL_TIME','PROBATION','INTERN')                | **new**                                                                                                                                                                                                                   |
| employment_type_since  | date         | no   |                                                                           | **new**. Date the current type started.                                                                                                                                                                                   |
| trial_ends_on          | date         | yes  | CHECK (`employment_type = 'FULL_TIME'` OR `trial_ends_on IS NOT NULL`)    | **new**. Probation/internship end date. Null for FULL_TIME.                                                                                                                                                               |
| job_title              | varchar(150) | yes  |                                                                           | **new**, free text (replaces designations)                                                                                                                                                                                |
| department_id          | uuid         | yes  | FK departments ON DELETE SET NULL                                         | kept                                                                                                                                                                                                                      |
| avatar_file_id         | uuid         | yes  | FK files ON DELETE SET NULL                                               | **new**                                                                                                                                                                                                                   |
| must_change_password   | boolean      | no   | false                                                                     | kept                                                                                                                                                                                                                      |
| failed_login_attempts  | int          | no   | 0                                                                         | kept                                                                                                                                                                                                                      |
| locked_until           | timestamptz  | yes  |                                                                           | kept                                                                                                                                                                                                                      |
| last_login_at          | timestamptz  | yes  |                                                                           | kept                                                                                                                                                                                                                      |
| created_at, updated_at | timestamptz  | no   | now()                                                                     | kept                                                                                                                                                                                                                      |
| deleted_at             | timestamptz  | yes  |                                                                           | kept, unused by V2 (no soft delete in V2)                                                                                                                                                                                 |
| employee_id            | varchar(30)  | yes  |                                                                           | **kept read-only**: V2 never displays or edits it, but the integration endpoints still return it as `employee.employeeId` (§4.10). Archived only after the integration consumer is confirmed not to read it.              |

Indexes: keep `role`, `department_id`; add `ix_users_active` on (status, is_system_account).

Dead columns: `employee_type_id, employment_duration_months, employment_period_start_date, employment_period_end_date, annual_leave_eligible_from, telegram_chat_id, telegram_username, telegram_linked_at, designation_id, team_id, manager_user_id, attendance_policy_id, approved_by_id, approved_at, avatar_url`.

"Active staff on date d" (used everywhere): `status='ACTIVE' AND is_system_account=false AND joined_on <= d`. "Active staff" without a date = `d = today`. Former (suspended) members are excluded from every list, queue, roster, calendar and notification; their rows (requests, records) are never changed.

### 1.2 `departments` (Altered)

| Column                                                                         | Type | Null | Notes                                                                                                                                                              |
| ------------------------------------------------------------------------------ | ---- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| id, name (varchar(100) UNIQUE), description, is_active, created_at, updated_at |      |      | kept                                                                                                                                                               |
| lead_user_id                                                                   | uuid | yes  | **new**. FK users ON DELETE RESTRICT. `uq_departments_lead` UNIQUE INDEX ON (lead_user_id) WHERE lead_user_id IS NOT NULL (a person leads at most one department). |

Service invariant (not DB): the lead is ACTIVE, non-system, FULL_TIME, a member of that department, and `joined_on <= today`. V2 lists only `is_active = true` departments.

### 1.3 `department_lead_changes` (New)

| Column           | Type        | Null | Notes                                       |
| ---------------- | ----------- | ---- | ------------------------------------------- |
| id               | uuid        | no   | PK                                          |
| department_id    | uuid        | no   | FK departments                              |
| previous_lead_id | uuid        | yes  | FK users                                    |
| new_lead_id      | uuid        | yes  | FK users                                    |
| changed_by_id    | uuid        | yes  | FK users; null = cut-over script ("System") |
| changed_at       | timestamptz | no   | now()                                       |

Index (new_lead_id, changed_at DESC).

### 1.4 `employment_type_changes` (New)

| Column             | Type        | Null | Notes                                                                                                                  |
| ------------------ | ----------- | ---- | ---------------------------------------------------------------------------------------------------------------------- |
| id                 | uuid        | no   | PK                                                                                                                     |
| user_id            | uuid        | no   | FK users                                                                                                               |
| from_type, to_type | varchar(12) | no   | CHECK IN the 3 types                                                                                                   |
| previous_since     | date        | no   | start of the previous period                                                                                           |
| previous_ends_on   | date        | yes  | end of the previous trial period (= change date − 1 day, per `people.js:106`); null if the previous type was FULL_TIME |
| changed_by_id      | uuid        | yes  | FK users                                                                                                               |
| changed_at         | timestamptz | no   | now()                                                                                                                  |
| effective_on       | date        | no   | business date of the change (= new `employment_type_since`)                                                            |

Index (user_id, effective_on DESC). The trial periods of a person (`people.js:106`, `home.js:23`) are: the current one (if trial) `[employment_type_since, trial_ends_on]`, plus every history row with `from_type <> 'FULL_TIME'`: `[previous_since, previous_ends_on]`.

### 1.5 `files` (New)

| Column          | Type         | Null | Notes                                                                                                                                         |
| --------------- | ------------ | ---- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| id              | uuid         | no   | PK                                                                                                                                            |
| storage_key     | varchar(200) | no   | UNIQUE. `files/{yyyy}/{mm}/{uuid}` — never derived from the user's filename                                                                   |
| original_name   | varchar(255) | no   | sanitized display name                                                                                                                        |
| content_type    | varchar(100) | no   | from magic-byte sniffing, not the client header                                                                                               |
| size_bytes      | int          | no   | CHECK (size_bytes > 0 AND size_bytes <= 5242880)                                                                                              |
| sha256          | char(64)     | no   |                                                                                                                                               |
| purpose         | varchar(40)  | no   | CHECK IN ('AVATAR','LEAVE_ATTACHMENT','MEDICAL_CERTIFICATE','CORRECTION_EVIDENCE','ATTENDANCE_EXCEPTION_EVIDENCE','LEAVE_EXCEPTION_EVIDENCE') |
| uploaded_by_id  | uuid         | no   | FK users                                                                                                                                      |
| subject_user_id | uuid         | no   | FK users; whose record the file belongs to (avatar: the user; certificate: requester; exception evidence: the excused person)                 |
| attached_at     | timestamptz  | yes  | set when the file is linked to a record; unattached files older than 24 h are swept (§5.5)                                                    |
| created_at      | timestamptz  | no   | now()                                                                                                                                         |
| deleted_at      | timestamptz  | yes  | soft delete (object removed from storage by the sweep)                                                                                        |

Index (purpose, attached_at). Max size 5 MB for everything. Allowed types: AVATAR = PNG/JPEG, ≥ 400×400 px; everything else = PNG, JPEG, WEBP, PDF.

### 1.6 `office_time_versions` (New)

| Column                               | Type        | Null | Notes                                                                                                                   |
| ------------------------------------ | ----------- | ---- | ----------------------------------------------------------------------------------------------------------------------- |
| id                                   | uuid        | no   | PK                                                                                                                      |
| effective_from                       | date        | no   | UNIQUE                                                                                                                  |
| start_minute                         | smallint    | no   | office starts (510 = 8:30 AM)                                                                                           |
| end_minute                           | smallint    | no   | CHECK (end_minute > start_minute)                                                                                       |
| break_start_minute, break_end_minute | smallint    | no   | CHECK (break_end_minute > break_start_minute). Not editable in UI; new versions copy them from the version they replace |
| grace_minutes                        | smallint    | no   | CHECK 0..120                                                                                                            |
| latest_arrival_minute                | smallint    | no   | CHECK (latest_arrival_minute >= start_minute + grace_minutes AND latest_arrival_minute < end_minute)                    |
| monthly_late_limit                   | smallint    | no   | CHECK 0..31                                                                                                             |
| created_by_id                        | uuid        | yes  | FK users                                                                                                                |
| created_at                           | timestamptz | no   |                                                                                                                         |

`officeTimeOn(d)` = row with the greatest `effective_from <= d`. At most one row with `effective_from > today` may exist ("one pending change"); enforced by the service inside a transaction with `pg_advisory_xact_lock(LOCK.OFFICE_TIME)`.

### 1.7 `office_time_changes` (New) — the "Changes" log (`time.js:30`)

| Column                  | Type        | Null | Notes                                                                                                   |
| ----------------------- | ----------- | ---- | ------------------------------------------------------------------------------------------------------- |
| id                      | uuid        | no   | PK                                                                                                      |
| version_id              | uuid        | no   | FK office_time_versions ON DELETE CASCADE (a removed pending change removes its log lines, `app.js:92`) |
| setting                 | varchar(60) | no   | the TIME_FIELDS label (`time.js:14-17`), e.g. "Grace period in minutes"                                 |
| before_text, after_text | varchar(60) | no   | rendered with `timeShow` (`time.js:18`)                                                                 |
| starts_on               | date        | no   |                                                                                                         |
| changed_by_id           | uuid        | yes  |                                                                                                         |
| changed_at              | timestamptz | no   |                                                                                                         |

### 1.8 `attendance_records` (Altered)

Kept columns used by V2: `id, user_id, attendance_date (date), first_clock_in_at (timestamptz null), last_clock_out_at (timestamptz null), note, created_at, updated_at`; UNIQUE (user_id, attendance_date) kept. Entity properties: `clockInAt` → `first_clock_in_at`, `clockOutAt` → `last_clock_out_at`.

New columns: `clock_in_source varchar(12) not null default 'WEB' CHECK IN ('WEB','CORRECTION','V1')`, `clock_out_source varchar(12) null CHECK IN ('WEB','CORRECTION','V1')`.

Dead: `attendance_status, total_work_seconds, policy_version_id, requires_review`. (`total_work_seconds` has default 0; `attendance_status` is nullable — no relaxing needed.)

One row per person per day; one clock-in and one clock-out; no clocking back in.

### 1.9 `attendance_corrections` (New)

| Column                          | Type         | Null | Notes                                                                                                                 |
| ------------------------------- | ------------ | ---- | --------------------------------------------------------------------------------------------------------------------- |
| id                              | uuid         | no   | PK                                                                                                                    |
| user_id                         | uuid         | no   | FK users (requester)                                                                                                  |
| attendance_date                 | date         | no   | UNIQUE (user_id, attendance_date): **one request per day ever** (a rejected one cannot be resent, `attendance.js:14`) |
| kind                            | varchar(10)  | no   | CHECK IN ('TIME','EXCEPTION')                                                                                         |
| requested_in_minute             | smallint     | yes  | required when kind=TIME                                                                                               |
| requested_out_minute            | smallint     | yes  | CHECK (requested_out_minute IS NULL OR requested_out_minute > requested_in_minute)                                    |
| recorded_in_at, recorded_out_at | timestamptz  | yes  | snapshot of the record at request time (SOP "original record")                                                        |
| reason                          | varchar(500) | no   |                                                                                                                       |
| evidence_file_id                | uuid         | yes  | FK files                                                                                                              |
| status                          | varchar(10)  | no   | 'PENDING', CHECK IN ('PENDING','APPROVED','REJECTED')                                                                 |
| approved_as_exception           | boolean      | no   | false. True when a TIME request was approved with "Mark as exception instead"                                         |
| decided_by_id                   | uuid         | yes  | FK users                                                                                                              |
| decided_at                      | timestamptz  | yes  |                                                                                                                       |
| decision_note                   | varchar(500) | yes  | rejection reason (required) or approval note                                                                          |
| created_at                      | timestamptz  | no   |                                                                                                                       |

Index (status), (user_id, attendance_date).

### 1.10 `attendance_exceptions` (New)

| Column           | Type        | Null | Notes                                                                   |
| ---------------- | ----------- | ---- | ----------------------------------------------------------------------- |
| id               | uuid        | no   | PK                                                                      |
| user_id          | uuid        | no   | FK users                                                                |
| attendance_date  | date        | no   | UNIQUE (user_id, attendance_date)                                       |
| reason           | text        | no   |                                                                         |
| evidence_file_id | uuid        | yes  | FK files                                                                |
| created_by_id    | uuid        | yes  | FK users (null = migrated)                                              |
| correction_id    | uuid        | yes  | FK attendance_corrections (set when it came from an approved exception) |
| created_at       | timestamptz | no   |                                                                         |

### 1.11 `monthly_awards` (New) — stored when a month closes

| Column        | Type        | Null | Notes                                                 |
| ------------- | ----------- | ---- | ----------------------------------------------------- |
| id            | uuid        | no   | PK                                                    |
| user_id       | uuid        | no   | FK users                                              |
| month         | char(7)     | no   | `YYYY-MM`; UNIQUE (user_id, month)                    |
| award         | varchar(20) | no   | CHECK IN ('PERFECT_ATTENDANT','TIME_CHAMPION','NONE') |
| late_count    | smallint    | no   |                                                       |
| late_limit    | smallint    | no   | limit used                                            |
| working_days  | smallint    | no   |                                                       |
| days_attended | smallint    | no   |                                                       |
| closed_at     | timestamptz | no   |                                                       |

### 1.12 `leave_rule_versions` (New)

| Column        | Type        | Null | Notes                                    |
| ------------- | ----------- | ---- | ---------------------------------------- |
| id            | uuid        | no   | PK                                       |
| version       | int         | no   | UNIQUE, 1, 2, 3…                         |
| rules         | jsonb       | no   | `LeaveRules` (§4.6) minus notes          |
| notes         | jsonb       | no   | `string[]`, ≤ 10 items, each ≤ 160 chars |
| created_by_id | uuid        | yes  | null for the seeded version 1            |
| created_at    | timestamptz | no   |                                          |

The **current** rules = highest version. Saving rules always inserts a new version (never updates).

### 1.13 `leave_rule_changes` (New) — the "Changes" log (`rules.js:47`)

| Column                  | Type        | Null | Notes                                                                                          |
| ----------------------- | ----------- | ---- | ---------------------------------------------------------------------------------------------- |
| id                      | uuid        | no   | PK                                                                                             |
| version_id              | uuid        | no   | FK leave_rule_versions                                                                         |
| rule                    | varchar(80) | no   | `ruleName(f)` (`rules.js:16`) or "Good to know"                                                |
| before_text, after_text | text        | no   | note changes: before = removed note or "None", after = added note or "Removed" (`rules.js:68`) |
| employment_type         | varchar(12) | yes  | type affected (RULE_FIELDS column 7: 'FULL_TIME','PROBATION','INTERN' or null for everyone)    |
| is_note                 | boolean     | no   |                                                                                                |
| changed_by_id           | uuid        | yes  |                                                                                                |
| changed_at              | timestamptz | no   |                                                                                                |

### 1.14 `leave_requests` (Altered)

V2 columns (entity maps only these):

| Column                   | Type         | Null | Notes                                                                                                                  |
| ------------------------ | ------------ | ---- | ---------------------------------------------------------------------------------------------------------------------- |
| id                       | uuid         | no   | kept                                                                                                                   |
| user_id                  | uuid         | no   | kept                                                                                                                   |
| leave_type               | varchar(20)  | no   | **new** CHECK IN ('ANNUAL','CASUAL','SICK','MATERNITY','PATERNITY','BEREAVEMENT','WEDDING','UNPAID')                   |
| leave_year               | int          | no   | kept; V2 writes `year(start_date)`                                                                                     |
| start_date, end_date     | date         | no   | kept; CHECK end ≥ start kept                                                                                           |
| half                     | varchar(2)   | yes  | **new** CHECK (half IS NULL OR (half IN ('AM','PM') AND start_date = end_date AND leave_type = 'CASUAL'))              |
| requested_days           | numeric(5,2) | no   | kept; V2 writes `reqDays` (§7.8) at submit                                                                             |
| urgency                  | varchar(10)  | no   | converted from enum; CHECK IN ('REGULAR','EMERGENCY','SICKNESS') default 'REGULAR'                                     |
| reason                   | text         | no   | kept; V2 enforces ≤ 200 chars on new requests                                                                          |
| handover                 | text         | yes  | **new**                                                                                                                |
| attachment_file_id       | uuid         | yes  | **new** FK files                                                                                                       |
| certificate_file_id      | uuid         | yes  | **new** FK files                                                                                                       |
| status                   | varchar(20)  | no   | converted from enum; CHECK IN ('DRAFT','PENDING_MANAGER','PENDING_FINAL','APPROVED','REJECTED','WITHDRAWN')            |
| applied_on               | date         | yes  | **new**; business date of submission; null for drafts                                                                  |
| auto_approved            | boolean      | no   | kept ("No approval needed")                                                                                            |
| manager_id               | uuid         | yes  | **new** FK users: the lead who decided the manager step                                                                |
| manager_decision         | varchar(10)  | yes  | **new** CHECK IN ('APPROVED','REJECTED')                                                                               |
| manager_decided_at       | timestamptz  | yes  | **new**                                                                                                                |
| manager_note             | varchar(500) | yes  | **new** (`r.lead` in the prototype; default "Approved by the line manager.")                                           |
| final_by_id              | uuid         | yes  | **new** FK users                                                                                                       |
| final_at                 | timestamptz  | yes  | **new**                                                                                                                |
| final_note               | varchar(500) | yes  | **new** (`r.decision`: approver note, exception reason or rejection reason)                                            |
| review_state             | varchar(10)  | yes  | **new** CHECK IN ('REQUESTED','KEPT','REOPENED')                                                                       |
| rules_version_id         | uuid         | yes  | **new** FK leave_rule_versions: the rules snapshot; set when the request is decided (approved incl. auto, or rejected) |
| excused_by_id            | uuid         | yes  | **new**                                                                                                                |
| excused_at               | timestamptz  | yes  | **new**                                                                                                                |
| excused_reason           | text         | yes  | **new**                                                                                                                |
| excused_evidence_file_id | uuid         | yes  | **new** FK files                                                                                                       |
| withdrawn_at             | timestamptz  | yes  | **new**                                                                                                                |
| created_at, updated_at   | timestamptz  | no   | kept                                                                                                                   |

Constraints/indexes: `uq_leave_requests_one_draft` UNIQUE (user_id) WHERE status='DRAFT'; index (user_id, start_date); index (status); index (start_date, end_date) WHERE status='APPROVED'.

Relaxed V1 columns: `leave_type_id` and `charged_leave_type_id` → DROP NOT NULL. Drop V1 check `chk_leave_request_half_day` (replaced by the `half` check). Dead: `leave_type_id, charged_leave_type_id, projected_charged_leave_type_id, applied_at, reviewed_by_id, reviewed_at, review_comment, cancelled_at, cancellation_*, policy_verdict, out_of_policy_reason, handover_done, handover_marked_*, proposed_*, proposal_*, policy_exempt, duration_type, half_day_period, team_id, capacity_override_*`.

### 1.15 `leave_year_balances` (New) — opening and carry-forward

| Column            | Type         | Null | Notes                                                                           |
| ----------------- | ------------ | ---- | ------------------------------------------------------------------------------- |
| id                | uuid         | no   | PK                                                                              |
| user_id           | uuid         | no   | FK users                                                                        |
| leave_year        | int          | no   |                                                                                 |
| leave_type        | varchar(20)  | no   | CHECK IN ('ANNUAL','CASUAL','SICK')                                             |
| entitled_days     | numeric(6,2) | yes  | opening entitlement override (2026 V1 figure). Null = use current rules         |
| opening_used_days | numeric(6,2) | no   | default 0; days used before any request in this system (V1 `opening_used_days`) |
| carried_days      | numeric(6,2) | no   | default 0; CHECK 0..60                                                          |
| source            | varchar(12)  | no   | CHECK IN ('V1_OPENING','ROLLOVER')                                              |
| computed_at       | timestamptz  | no   |                                                                                 |

UNIQUE (user_id, leave_year, leave_type). Balance math in §7.9; rollover in §7.10.

### 1.16 `company_events` (Altered)

Kept: `id, title (varchar 200), description (text), start_date, end_date, start_time (time null), end_time (time null), location (varchar 300 null), visibility_scope (enum ALL|DEPARTMENT, default ALL — kept as is, V2 only writes ALL), department_id, created_by_id (not null), cancelled_at, created_at, updated_at`.
New: `event_type varchar(20) not null default 'COMPANY' CHECK IN ('COMPANY','TEAM','WORK_ANNIVERSARY','TRAINING')`.
Dead: `telegram_posted_at`. V2 hides rows with `cancelled_at IS NOT NULL` (cancelling is DB-only).

### 1.17 `holidays` (Kept + index)

Kept columns `id, name, holiday_date, description, is_active, created_by_id, created_at, updated_at` (`holiday_calendar_id` dead). New `uq_holidays_active_date` UNIQUE INDEX ON (holiday_date) WHERE is_active. Managed by script only (§5.6).

### 1.18 `notification_reads` (New)

| Column           | Type         | Null | Notes                                       |
| ---------------- | ------------ | ---- | ------------------------------------------- |
| user_id          | uuid         | no   | FK users; PK part                           |
| notification_key | varchar(200) | no   | PK part; the deterministic item key (§7.14) |
| read_at          | timestamptz  | no   | now()                                       |

PK (user_id, notification_key). Pruned after 90 days (§5.5).

### 1.19 Kept unchanged

`sessions` (auth), `api_keys` (auth by key; no UI), `audit_logs` (+ new index (entity_type, entity_id)), `organization_settings` (V2 reads only `timezone` and `employee_code_prefix`; leave year is fixed Jan–Dec; telegram columns dead), `migrations`, sequence `employee_code_seq`.

### 1.20 Dead tables (archived later, never dropped; V2 has no entity for them)

`announcements, polls, poll_options, poll_votes, onboardings, onboarding_documents, telegram_link_tokens, telegram_team_invites, telegram_digest_deliveries, reminder_deliveries, score_adjustments, quotes, teams, user_permission_overrides, attendance_absences, attendance_sessions, attendance_policies, attendance_policy_versions, attendance_policy_breaks, designations, employee_types, employee_type_leave_types, leave_types, leave_entitlements, leave_balances, leave_balance_transactions, leave_accrual_progress, leave_announcements, leave_request_days, notifications, notification_recipients`.

The contract release (separate, after sign-off; **not part of this implementation**) moves them with `ALTER TABLE … SET SCHEMA archive_v1` after dropping their outbound FKs (DDL saved), strips `organization_settings.telegram_bot_token` into the archive, and leaves V1 enum types in place.

---

## 2. Migration plan

### 2.1 Rules

- Directory: `apps/api/src/database/migrations/` (globbed by `data-source.ts`). Append after `1790700000000-CasualLeaveTwoDayNotice`. Each file uses a **real timestamp** taken with `Date.now()` when the file is written; files must be strictly increasing in the order of §2.2. Class name = `<Name><timestamp>`.
- Migrations are written by hand (no `migration:generate`), use raw SQL via `queryRunner.query`, and are idempotent where cheap (`IF NOT EXISTS`).
- Every migration has a `down()` that reverses its own DDL for **non-prod rehearsal**. Production rollback = restore the pre-migration `pg_dump` (§2.5). `down()` notes where it is lossy.
- Backfills are single `UPDATE … FROM` statements (the dataset is tiny); no batching needed.
- The V2 deploy is a cut-over: after these migrations V1 code no longer runs against the DB. That is acceptable because rollback = dump restore.
- Only WP0 writes the migrations below. Later packages that need a schema change add a **new** migration file (never edit an existing one) and list it in their hand-off.

### 2.2 Ordered migrations

Timestamps shown as `T1 < T2 < …`.

**T1 `V2UsersAndRoles`**

1. `role`: drop default → `ALTER COLUMN role TYPE varchar(20) USING role::text` → default 'EMPLOYEE' → `CHECK (role IN ('EMPLOYEE','HR','ADMIN','OWNER'))` → `CREATE UNIQUE INDEX uq_users_single_owner ON users(role) WHERE role='OWNER'`. Mapping: ADMIN→ADMIN, HR→HR, EMPLOYEE→EMPLOYEE (identity). Owner is set by the cut-over script.
2. `status`: same conversion to varchar(20), CHECK ('ACTIVE','SUSPENDED','PENDING'). Identity mapping.
3. Add `is_system_account boolean not null default false`, `employment_type varchar(12)`, `employment_type_since date`, `trial_ends_on date`, `job_title varchar(150)`, `avatar_file_id uuid` (FK added in T2).
4. Backfill `joined_on` where null := `(created_at AT TIME ZONE '<tz>')::date` (tz read from `organization_settings.timezone`, fallback 'Asia/Dhaka'); then `SET NOT NULL`.
5. Backfill `employment_type` from `employee_types.name` via `employee_type_id`, comparing `lower(regexp_replace(name,'[^a-z]','','gi'))`:
   - `fulltime` → FULL_TIME; `probation` → PROBATION; `intern`/`internship` → INTERN; `contractual`/`contract` → FULL_TIME; `parttime` → FULL_TIME; null (no type) → FULL_TIME; any other type name → the migration raises and stops (ENGINEERING L2), so an unknown V1 type is mapped by a person, not guessed.
     Then `SET NOT NULL`, default 'FULL_TIME', CHECK.
6. `employment_type_since := COALESCE(employment_period_start_date, joined_on)`; `SET NOT NULL`.
7. `trial_ends_on := CASE WHEN employment_type <> 'FULL_TIME' THEN COALESCE(employment_period_end_date, (employment_type_since + interval '3 months' - interval '1 day')::date) END`; add the CHECK.
8. `job_title := designations.name` via `designation_id`.
9. Backfill `employee_code` where null: `prefix || '-' || lpad(nextval('employee_code_seq')::text, 4, '0')` ordered by created_at; then `SET NOT NULL`.
10. `email := lower(email)`; `CREATE UNIQUE INDEX uq_users_email_lower ON users(lower(email))` (fails loudly on duplicates — snapshot shows none).
11. Index `ix_users_active (status, is_system_account)`.
    `down()`: drop new columns/indexes/checks, convert role/status back to the original enums (`USING role::users_role_enum`; fails if OWNER exists — set it back to ADMIN first, noted as lossy).

**T2 `V2Files`** — create `files` (§1.5); add FK `users.avatar_file_id → files(id) ON DELETE SET NULL`.

**T3 `V2DepartmentLeads`** — `departments.lead_user_id` + FK (RESTRICT) + `uq_departments_lead`; create `department_lead_changes`. No backfill (leads are assigned by the cut-over script from the external config).

**T4 `V2EmploymentHistory`** — create `employment_type_changes`. No backfill (V1 kept no history).

**T5 `V2OfficeTime`** — create `office_time_versions`, `office_time_changes`. Backfill one version per row of `attendance_policy_versions` of the policy with `is_default = true`:

- `effective_from := effective_from`; `start_minute := minutes(work_start_time)`; `end_minute := minutes(work_end_time)`;
- `grace_minutes := GREATEST(0, minutes(buffer_until) - minutes(work_start_time))` — **BUFFER → grace**: V1 ON_TIME and BUFFER both count as on time, so the on-time/late boundary (`buffer_until`) is preserved exactly;
- `break_start/end := ` the first `attendance_policy_breaks` row of that version by display_order; fallback 780/855;
- `latest_arrival_minute := GREATEST(570, start + grace)` (V1 had no latest arrival; prototype default 9:30 AM), clamped `< end_minute`;
- `monthly_late_limit := 2`.
  If no default-policy version exists, insert `{effective_from '2000-01-01', 510, 1020, 780, 855, 15, 570, 2}`. If the earliest version's `effective_from` is after the earliest `attendance_records.attendance_date`, set it to `'2000-01-01'` so every recorded day resolves a version. No change-log backfill.

**T6 `V2Attendance`**

1. Add `clock_in_source`, `clock_out_source` to `attendance_records`; backfill both to 'V1' for existing rows where the timestamp is not null.
2. **Multi-session → first-in/last-out**: for every record with sessions: `first_clock_in_at := min(started_at)`; `last_clock_out_at := CASE WHEN bool_or(ended_at IS NULL) THEN NULL ELSE max(ended_at) END`. (A stale open session therefore shows no clock-out; it is not auto-closed.) Sessions stay in `attendance_sessions` (dead, archived later).
3. Create `attendance_corrections`, `attendance_exceptions`.
4. V1 absences: the snapshot has 0 rows in `attendance_absences`; the migration does not convert them. It **throws** if `attendance_absences` has rows (so a human decides), per DECISIONS 10.

**T7 `V2MonthlyAwards`** — create `monthly_awards`. No backfill (months before go-live are not closed; see §7.6 go-live rule).

**T8 `V2LeaveRules`** — create `leave_rule_versions`, `leave_rule_changes`; insert version 1 = the prototype `RULES` (`data.js:5-13`) in V2 shape:

```json
{
  "entitlement": { "ANNUAL": 14, "CASUAL": 10, "SICK": 14 },
  "trial": { "PROBATION": 3, "INTERN": 3 },
  "notice": { "ANNUAL": 21, "CASUAL": 3, "WEDDING": 20 },
  "sickFree": 1,
  "sickCert": 2,
  "maxAnnualAtOnce": 7,
  "maxCasualPerMonth": 2,
  "maxCasualInRow": 3
}
```

notes = `["Check with your team if someone is already on leave on your dates."]`.

**T9 `V2LeaveRequests`**

1. `status` → varchar(20) with mapping: DRAFT→DRAFT, **PENDING→PENDING_FINAL** (V1 had no manager step; pending requests stay at the HR step), APPROVED→APPROVED, REJECTED→REJECTED, **CANCELLED→WITHDRAWN**. Then CHECK.
2. `urgency` → varchar(10), identity mapping, CHECK ('REGULAR','EMERGENCY','SICKNESS').
3. Add all new columns of §1.14.
4. `leave_type := upper(leave_types.code)` joined on **`charged_leave_type_id`** (the type whose balance was charged). Before the update, the migration **throws** if any request references a code outside ('ANNUAL','CASUAL','SICK') (V1 records map to these three only). Verification query V-L2 also reports rows where `leave_type_id <> charged_leave_type_id` (expected 0).
5. `half := CASE half_day_period WHEN 'FIRST_HALF' THEN 'AM' WHEN 'SECOND_HALF' THEN 'PM' END` where `duration_type = 'HALF_DAY'`. The migration throws if a half-day row has a type other than CASUAL (snapshot: none).
6. `applied_on := (COALESCE(applied_at, created_at) AT TIME ZONE tz)::date` for non-drafts.
7. `final_by_id := reviewed_by_id, final_at := reviewed_at, final_note := review_comment` for APPROVED/REJECTED (auto-approved rows keep final_by null).
8. `withdrawn_at := COALESCE(cancelled_at, updated_at)` for WITHDRAWN.
9. `rules_version_id := (version 1 id)` for APPROVED and REJECTED.
10. `policy_exempt = true` → `excused_at := updated_at, excused_reason := 'Exempt from the leave policy in the previous system.'` (excused_by null).
11. If more than one DRAFT per user exists, keep the newest and set the others to WITHDRAWN (`withdrawn_at = now()`); then create `uq_leave_requests_one_draft`.
12. `leave_type_id`, `charged_leave_type_id` DROP NOT NULL; drop `chk_leave_request_half_day`; add the `half` CHECK; `leave_type SET NOT NULL`; indexes.
    Lossy `down()`: PENDING_MANAGER/PENDING_FINAL → PENDING, WITHDRAWN → CANCELLED, SICKNESS → EMERGENCY.

**T10 `V2LeaveBalances`** — create `leave_year_balances`; best-effort backfill of the **2026 opening** from V1 (V1 formula `remaining = allocated + carried + adjustments − (approved + openingUsed)`, `balance-arithmetic.ts`):

```
for each leave_balances row with leave_year = 2026 and leave_types.code in (ANNUAL, CASUAL, SICK):
  entitled_days     = COALESCE(manual_allocated_days, allocated_days) + carried_forward_days
                      + COALESCE(SUM(leave_balance_transactions.amount WHERE transaction_type='ADJUSTMENT'
                                     AND same user/type/year), 0)
  opening_used_days = opening_used_days
  carried_days      = 0, source = 'V1_OPENING'
```

The cut-over script (§2.6) replaces these with the figures V1's own API reported at cut-over (oracle) and fails if they differ by more than 0.01 for anyone.

**T11 `V2CalendarAndNotifications`** — `company_events.event_type` (+ CHECK, default COMPANY); `uq_holidays_active_date`; create `notification_reads`; index `audit_logs (entity_type, entity_id)`.

That is the complete V2 schema change. There is no T12; the contract release comes later.

### 2.3 Status/role/type mapping summary

| V1                                                             | V2                                                                            |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| role ADMIN / HR / EMPLOYEE                                     | same; OWNER set by script for exactly one account                             |
| status ACTIVE / SUSPENDED                                      | same; suspended = former member                                               |
| employee type Full-Time                                        | FULL_TIME                                                                     |
| Probation                                                      | PROBATION                                                                     |
| Intern                                                         | INTERN                                                                        |
| Contractual, Part-Time, none                                   | FULL_TIME                                                                     |
| designation                                                    | `job_title` text                                                              |
| `employee_id` (HR number)                                      | kept unshown; integration only                                                |
| leave status DRAFT / PENDING / APPROVED / REJECTED / CANCELLED | DRAFT / PENDING_FINAL / APPROVED / REJECTED / WITHDRAWN                       |
| leave type codes ANNUAL / CASUAL / SICK (charged type)         | ANNUAL / CASUAL / SICK                                                        |
| half FIRST_HALF / SECOND_HALF                                  | AM / PM                                                                       |
| attendance ON_TIME / BUFFER / LATE                             | not stored; derived from office time of the day (BUFFER window becomes grace) |
| multi-session day                                              | first-in / last-out; open session → no clock-out                              |
| V1 balances 2026                                               | `leave_year_balances` V1_OPENING rows                                         |
| manager_user_id, teams                                         | not migrated; department leads set by the script only                         |
| attendance policy versions                                     | office_time_versions                                                          |

### 2.4 Verification queries (repo: `apps/api/scripts/cutover/verify.sql`, owned by WP8)

Run **before** (on the restored V1 copy, saving results) and **after** migrations; the script diffs them. Each query is labelled; "expect" states the pass condition.

- **V-C1 row counts** of every table in §1 and §1.20 — after = before (no table loses rows).
- **V-U1** `SELECT role, status, count(*) FROM users GROUP BY 1,2` — identical before/after (OWNER appears only after the script).
- **V-U2** `SELECT count(*) FROM users WHERE employee_code IS NULL OR joined_on IS NULL OR employment_type IS NULL OR employment_type_since IS NULL` — expect 0.
- **V-U3** employment-type distribution after vs. the §2.3 map applied to the before-query `SELECT et.name, count(*) FROM users u LEFT JOIN employee_types et ON et.id=u.employee_type_id GROUP BY 1`.
- **V-U4** `max(employee_code)` numeric part and `last_value` of `employee_code_seq` — never decrease.
- **V-A1** attendance: `SELECT date_trunc('month', attendance_date), count(*), count(first_clock_in_at), count(last_clock_out_at) FROM attendance_records GROUP BY 1` — counts identical; clock-out count may drop only by the number of records with an open session (V-A2).
- **V-A2** records whose first_clock_in_at ≠ min(session.started_at) or last_clock_out_at ≠ max(ended_at) (all ended) — expect 0 after.
- **V-A3** classification parity: for every record, V1 `attendance_status` ∈ {ON_TIME, BUFFER} ⇔ V2 arrival minute ≤ start+grace of the office time version of that date — expect 0 mismatches (computed in SQL with `extract(hour/minute from first_clock_in_at AT TIME ZONE tz)`).
- **V-L1** `SELECT status, count(*), sum(requested_days) FROM leave_requests GROUP BY 1` — after equals before under the status map.
- **V-L2** `SELECT count(*) FROM leave_requests WHERE leave_type_id IS DISTINCT FROM charged_leave_type_id` — expect 0 (report otherwise).
- **V-L3** `SELECT leave_type, date_trunc('month', start_date), sum(requested_days) … WHERE status='APPROVED' GROUP BY 1,2` — equals V1 grouped by charged type code.
- **V-L4** md5 of `string_agg(id::text || start_date || end_date || requested_days, ',' ORDER BY id)` over leave_requests — unchanged.
- **V-B1** 2026 remaining per (user, type): V2 `entitled + carried − opening_used − approved days(2026)` vs. the V1 oracle JSON — |diff| ≤ 0.01 for every active FULL_TIME user.
- **V-O1** office_time_versions count = default-policy version count (or 1), and every attendance date resolves a version.
- **V-K1** `SELECT count(*) FROM api_keys WHERE revoked_at IS NULL` — unchanged; then a live call with the key (§2.6 step 10).
- **V-X1** orphans: leave_requests/attendance_records/files with missing users — expect 0.

### 2.5 Deploy preconditions (WP0 changes `deploy/`)

1. `deploy/blinto-hrms-deploy.sh` runs `pg_dump -Fc` of the DB to `/var/backups/blinto-hrms/pre-migrate-<timestamp>.dump` **before** `migrate`, keeps the last 14, and aborts the deploy if the dump fails. A restore test is part of WP8.
2. The prod `migrate` service in `deploy/docker-compose.prod.yml` runs **only** `migration:run`; the `&& node dist/database/seed.js` part is removed.
3. Production rollback = stop API, restore the dump into a fresh `<db>_restore` database, compare `verify.sql` with the "before" output, swap it in by renaming (live → `<db>_failed_<ts>`, restore → `<db>`; nothing dropped), then redeploy the previous image (`rollback`). Never `pg_restore --clean` into the live database. Procedure: `deploy/README.md` "Restoring the pre-migration dump" (ENGINEERING H3).

### 2.6 External cut-over script (outside the repo; WP8 writes it in the operator's workspace, not committed)

Inputs: the DB URL of the target, a JSON config held outside the repo:

```json
{ "ownerEmployeeCode": "BLT-....",
  "systemAccountCodes": ["BLT-...."],
  "suspend": ["BLT-...."],
  "employmentOverrides": [{ "code": "BLT-....", "type": "FULL_TIME" }],
  "departmentMoves": [{ "code": "BLT-....", "department": "<name>" }],
  "leads": [{ "department": "<name>", "leadCode": "BLT-...." | null }],
  "v1BalancesOracle": "./v1-balances-2026.json" }
```

Steps: 0. **On V1, before deploy (maintenance window, outside office hours, ideally a weekend evening so no one is clocked in):** for every user, call V1 `GET /api/v1/leave/balances/:userId` with an admin session and save `{userId, leaveTypeCode, allocated, carriedForward, adjustments, used, openingUsed, remaining}` for 2026 into the oracle JSON. Record `SELECT count(*)` per table. Run V-* "before" queries. Take the `pg_dump`.

1. Deploy V2 (migrations run).
2. In one transaction:
   a. set `role='OWNER'` on the owner account (assert exactly one row updated);
   b. set `is_system_account=true` on the listed accounts;
   c. set `status='SUSPENDED'` on the listed accounts and revoke their sessions (`UPDATE sessions SET revoked_at=now() WHERE user_id IN … AND revoked_at IS NULL`);
   d. apply employment overrides (no history row: this corrects migrated data, it is not a change of employment), keeping `employment_type_since`, clearing `trial_ends_on` for FULL_TIME;
   e. apply department moves;
   f. assign leads; validate the §1.2 invariant for each (FULL_TIME, ACTIVE, member, non-system, leads no other department); insert `department_lead_changes` rows with `changed_by_id = NULL`; `null` lead = no lead (requests go straight to final);
   g. upsert `leave_year_balances` 2026 V1_OPENING rows for **every ACTIVE non-system FULL_TIME user × {ANNUAL, CASUAL, SICK}** from the oracle: `entitled_days = allocated + carriedForward + adjustments`, `opening_used_days = openingUsed`;
   h. write an `audit_logs` row (`action='V2_CUTOVER'`, `entity_type='system'`) with the config hash (not its contents).
3. Run V-* "after" queries and diff; abort and restore the dump on any failed expectation.
4. Call `GET /api/v1/attendance/scores?month=<current>` and `GET /api/v1/leave/scores?month=<current>` with the existing active API key: expect 200 and an array whose items have the legacy shape (§4.10).
5. Smoke: sign in as one account of each role in a browser.

---

## 3. Authorization

### 3.1 Model

- Roles: `EMPLOYEE < HR < ADMIN < OWNER`. Level: EMPLOYEE 0, HR 1, ADMIN 2, OWNER 3 (`screens.js:10-13`, with level taken from **role**, not department).
- **Line manager** = the lead of the person's department (`departments.lead_user_id`). Not a role. Any role can be a lead.
- `employmentType` (FULL_TIME/PROBATION/INTERN) never grants authority.
- API keys are a separate principal type: they reach **only** routes decorated `@ApiKeyScope(scope)` and only if the key holds that scope (§3.4).

### 3.2 Policy functions (`packages/domain/src/policy.ts`, unit-tested, used by API and web)

```ts
export interface Actor {
  id: string;
  role: Role;
  departmentId: string | null;
  leadsDepartmentId: string | null;
}
export interface Subject {
  id: string;
  role: Role;
  departmentId: string | null;
}

export const LEVEL: Record<Role, number> = { EMPLOYEE: 0, HR: 1, ADMIN: 2, OWNER: 3 };
export const levelOf = (s: Pick<Subject, 'role'>) => LEVEL[s.role];
/** prototype above(): someone strictly higher, never yourself */
export const above = (a: Actor, s: Subject) => a.id !== s.id && LEVEL[a.role] > levelOf(s);
/** prototype finalBy(): who makes the final decision for s */
export const finalBy = (s: Pick<Subject, 'role'>): 'HR' | 'Admin' | 'Owner' =>
  (['HR', 'Admin', 'Owner', 'Owner'] as const)[levelOf(s)];
export const canManage = (a: Actor) => a.role !== 'EMPLOYEE'; // prototype canManage/isHR
export const canAssignLeads = (a: Actor) => a.role === 'ADMIN' || a.role === 'OWNER'; // canLead
export const isLead = (a: Actor) => a.leadsDepartmentId !== null;
export const isLeadOf = (a: Actor, s: Subject) =>
  a.leadsDepartmentId !== null && a.id !== s.id && s.departmentId === a.leadsDepartmentId;
export const canApplyLeave = (a: Pick<Actor, 'role'>) => a.role !== 'OWNER'; // canApply
export const hasCorrections = (p: Pick<Subject, 'role'>) => p.role !== 'OWNER'; // hasFix
export const hasAward = hasCorrections; // award.js:19
export const canSeeTeamAttendance = (a: Actor) => canManage(a) || isLead(a);
export const canSeeLeaveQueue = canSeeTeamAttendance;
export const canEditOfficeTime = canManage;
export const canEditLeaveRules = canManage;
export const canViewMembers = canManage; // canSeePeople
export const canAddMember = canManage;
export const canEditMember = (a: Actor, s: Subject) =>
  canManage(a) && (a.id === s.id || above(a, s)); // canEdit
export const employmentLocked = (a: Actor, s: Subject) => a.id === s.id || s.role === 'OWNER'; // typeLocked
export const canViewPersonRecords = (a: Actor, s: Subject) =>
  a.id === s.id || canManage(a) || isLeadOf(a, s); // attendance month, leave history, balances
export const canManageEvents = canManage;
export const canSeeLeaveDetailsOnCalendar = (a: Actor, ownerId: string) =>
  canManage(a) || a.id === ownerId;
export const canSeeExceptionNote = (a: Actor, s: Subject) => canManage(a) && a.id !== s.id; // attExcNote, policyCell
export const firstStatus = (requester: Subject, leadOfRequesterDept: Subject | null) =>
  leadOfRequesterDept &&
  leadOfRequesterDept.id !== requester.id &&
  leadOfRequesterDept.role !== 'OWNER'
    ? 'PENDING_MANAGER'
    : 'PENDING_FINAL'; // data.js:55
export function canDecideLeave(
  a: Actor,
  r: { userId: string; status: LeaveStatus },
  requester: Subject,
): boolean {
  if (r.userId === a.id) return false;
  if (r.status === 'PENDING_FINAL') return above(a, requester);
  if (r.status === 'PENDING_MANAGER') return isLeadOf(a, requester);
  return false;
} // canDecide
export const canWithdrawLeave = (a: Actor, r: { userId: string; status: LeaveStatus }) =>
  r.userId === a.id && (r.status === 'PENDING_MANAGER' || r.status === 'PENDING_FINAL');
export const canAskReview = (
  a: Actor,
  r: { userId: string; status: LeaveStatus; reviewState: ReviewState | null },
) =>
  r.userId === a.id &&
  r.status === 'REJECTED' &&
  (r.reviewState === null || r.reviewState === 'REOPENED'); // again after a reopen (leave.js:76)
export const canOpenLeaveRequest = (a: Actor, requester: Subject) =>
  canManage(a) || (a.leadsDepartmentId !== null && a.leadsDepartmentId === requester.departmentId); // details + team availability (app.js:26-27, home.js:4)
export const canKeepOrReopen = (
  a: Actor,
  r: { status: LeaveStatus; reviewState: ReviewState | null },
  requester: Subject,
) => r.status === 'REJECTED' && r.reviewState === 'REQUESTED' && above(a, requester);
export const canExcuseLeave = (
  a: Actor,
  r: { excusedAt: string | null },
  requester: Subject,
  breakCount: number,
) => canManage(a) && above(a, requester) && r.excusedAt === null && breakCount > 0; // canExcuse
export const canViewLeaveRequest = (a: Actor, r: { userId: string }, requester: Subject) =>
  r.userId === a.id || canManage(a) || isLeadOf(a, requester);
export const canReviewCorrection = (
  a: Actor,
  c: { status: CorrectionStatus },
  requester: Subject,
) => c.status === 'PENDING' && above(a, requester); // canReview
export const canMarkAttendanceException = (
  a: Actor,
  s: Subject,
  excusable: boolean,
  alreadyExcused: boolean,
) => canManage(a) && above(a, s) && !alreadyExcused && excusable; // canAttExcuse
export function canReadFile(
  a: Actor,
  f: { purpose: FilePurpose; subject: Subject; uploadedById: string },
  ctx: { canViewLinkedLeave?: boolean },
): boolean {
  switch (f.purpose) {
    case 'AVATAR':
      return true;
    case 'LEAVE_ATTACHMENT':
      return ctx.canViewLinkedLeave === true;
    case 'MEDICAL_CERTIFICATE':
      return canManage(a) && above(a, f.subject); // "Only authorized HR staff can open it."
    case 'CORRECTION_EVIDENCE':
      return a.id === f.subject.id || (canManage(a) && above(a, f.subject));
    case 'ATTENDANCE_EXCEPTION_EVIDENCE':
    case 'LEAVE_EXCEPTION_EVIDENCE':
      return canSeeExceptionNote(a, f.subject);
  }
}
```

### 3.3 Action × role matrix

Legend: ✓ allowed; ✗ refused (403); "lead" = only for members of the department the actor leads; "above" = only for people strictly below the actor (`above`); "self" = own record only. Applies to ACTIVE actors; suspended accounts cannot authenticate. "Staff" = active, non-system staff.

| Action                                                                   | EMPLOYEE (non-lead)            | EMPLOYEE lead      | HR                          | ADMIN                   | OWNER                              | Policy fn                            |
| ------------------------------------------------------------------------ | ------------------------------ | ------------------ | --------------------------- | ----------------------- | ---------------------------------- | ------------------------------------ |
| Sign in / me / change own password                                       | ✓                              | ✓                  | ✓                           | ✓                       | ✓                                  | —                                    |
| Edit own name, phone, photo                                              | ✓                              | ✓                  | ✓                           | ✓                       | ✓                                  | self                                 |
| Clock in / out                                                           | ✓                              | ✓                  | ✓                           | ✓                       | ✓                                  | self                                 |
| View own attendance month, KPIs, award                                   | ✓ (award)                      | ✓                  | ✓                           | ✓                       | ✓ (no award)                       | `hasAward`                           |
| Request correction / exception                                           | ✓ (2 days)                     | ✓                  | ✓                           | ✓                       | ✗                                  | `hasCorrections`, `canCorrect`       |
| Review correction                                                        | ✗                              | ✗                  | above                       | above                   | above                              | `canReviewCorrection`                |
| Mark attendance exception                                                | ✗                              | ✗                  | above                       | above                   | above                              | `canMarkAttendanceException`         |
| Team attendance page (roster, KPIs, follow-ups, monthly history)         | ✗                              | lead (read-only)   | ✓ all                       | ✓ all                   | ✓ all                              | `canSeeTeamAttendance`               |
| Corrections card on Team attendance                                      | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canManage`                          |
| Office time tab: view/save/remove change                                 | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canEditOfficeTime`                  |
| Workforce Status (whereabouts, no times)                                 | ✓                              | ✓                  | (not shown)                 | (not shown)             | (not shown)                        | dashboard by role                    |
| Workforce clock in today (times)                                         | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canManage`                          |
| Apply / draft / withdraw / ask review (own)                              | ✓                              | ✓                  | ✓                           | ✓                       | ✗                                  | `canApplyLeave`                      |
| My Leave employee picker (view others' leave read-only)                  | ✗                              | lead               | ✓ all                       | ✓ all                   | ✓ all (owner has no My Leave page) | `canViewPersonRecords`               |
| Leave queue page                                                         | ✗                              | "Team leave", lead | "Leave management", all     | same                    | same                               | `canSeeLeaveQueue`                   |
| Manager approve/reject (PENDING_MANAGER)                                 | ✗                              | lead               | lead                        | lead                    | lead                               | `canDecideLeave`                     |
| Final approve/reject (PENDING_FINAL)                                     | ✗                              | ✗                  | above (EMPLOYEE requesters) | above (EMPLOYEE, HR)    | above (EMPLOYEE, HR, ADMIN)        | `canDecideLeave`                     |
| Keep rejected / reopen                                                   | ✗                              | ✗                  | above                       | above                   | above                              | `canKeepOrReopen`                    |
| Mark leave exception (excuse)                                            | ✗                              | ✗                  | above                       | above                   | above                              | `canExcuseLeave`                     |
| View a leave request detail                                              | self                           | self + lead        | ✓                           | ✓                       | ✓                                  | `canViewLeaveRequest`                |
| Open medical certificate                                                 | ✗                              | ✗                  | above                       | above                   | above                              | `canReadFile`                        |
| Leave rules: view                                                        | via policy dialog              | same               | ✓ page                      | ✓                       | ✓                                  | —                                    |
| Leave rules: save                                                        | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canEditLeaveRules`                  |
| Team members list / member detail                                        | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canViewMembers`                     |
| Add team member                                                          | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canAddMember`                       |
| Edit team member                                                         | ✗                              | ✗                  | self + EMPLOYEE             | self + EMPLOYEE + HR    | self + all                         | `canEditMember`                      |
| Change employment type / dates                                           | ✗                              | ✗                  | EMPLOYEE (not self)         | EMPLOYEE, HR (not self) | all but self                       | `canEditMember && !employmentLocked` |
| Change department lead                                                   | ✗                              | ✗                  | ✗                           | ✓                       | ✓                                  | `canAssignLeads`                     |
| Calendar view                                                            | ✓ ("On leave" only for others) | same               | ✓ (types)                   | ✓                       | ✓                                  | `canSeeLeaveDetailsOnCalendar`       |
| Create / edit event, Export PDF                                          | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canManageEvents`                    |
| Notifications, search, profile                                           | ✓                              | ✓                  | ✓                           | ✓                       | ✓                                  | —                                    |
| Role change, add department, holidays, suspend, API keys, password reset | DB/script only                 |                    |                             |                         |                                    | —                                    |
| Integration scores endpoints                                             | ✗                              | ✗                  | ✓                           | ✓                       | ✓                                  | `canManage` or API key scope         |

Notes:

- Nobody decides, corrects or excuses for themselves (every function checks `a.id !== s.id` via `above`/`isLeadOf`).
- A lead's **own** request skips the manager step (`firstStatus`). When a lead is replaced, the new lead's own `PENDING_MANAGER` requests move to `PENDING_FINAL` (`people.js:58`); other `PENDING_MANAGER` requests of the department are now decided by the new lead automatically (derived).
- A request whose requester has no department lead, or whose lead is the Owner, goes straight to `PENDING_FINAL`.

### 3.4 API enforcement

- Global guard chain (`app.module.ts`): `ThrottlerGuard → JwtAuthGuard → PasswordChangeGuard → ApiKeyScopeGuard`. `RolesGuard`, `PermissionsGuard`, `@Roles`, `@Permissions`, `rbac/` are deleted.
- `ApiKeyScopeGuard`: if the principal is an API key, the route must carry `@ApiKeyScope(scope)` and the key must hold that scope, else 403 `API_KEY_OUT_OF_SCOPE` ("This endpoint is not available to API keys."). Human principals pass through.
- Every service method that acts on another person calls the §3.2 function and throws `ForbiddenException({ code: 'FORBIDDEN', message: 'You do not have permission to perform this action.' })`. A record the actor may not view returns **404** (`NOT_FOUND`, "Not found.") rather than 403, so existence is not leaked (matches "Request not found", `leave.js:112`).
- `RequestUser` (common/types/request-user.ts) becomes:
  ```ts
  type RequestUser =
    | {
        kind: 'user';
        id: string;
        role: Role;
        departmentId: string | null;
        leadsDepartmentId: string | null;
        employmentType: EmploymentType;
        isSystemAccount: boolean;
        mustChangePassword: boolean;
        hasPassword: boolean;
        sessionId: string;
      }
    | { kind: 'apiKey'; id: string; apiKeyId: string; scopes: ApiKeyScope[] };
  ```
  `@CurrentUser()` on routes that are not API-key routes returns the `user` variant (a helper `actorOf(req)` asserts it).

---

## 4. API contract and `packages/types` layout

### 4.1 File layout (one file per domain)

`packages/types/src/` after V2 (WP0 deletes `hrms.ts`, `onboarding.ts`, `permissions.ts`, `welcome-template.ts` and rewrites the rest):

| File               | Owner after WP0 | Contents                                                                                                                                                |
| ------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`         | WP0 only        | barrel: `export * from` every file below + the existing health types (`ServiceStatus`, `HealthIndicatorResult`, `ApiHealthResponse`, `ApiRootResponse`) |
| `common.ts`        | WP0 only        | `IsoDate`, `IsoDateTime`, `MonthKey`, `Minutes`, `Role`, `ROLES`, `EmploymentType`, `EMPLOYMENT_TYPES`, `PersonRef`, `ApiErrorResponse`, `OkResponse`   |
| `auth.ts`          | WP0             | login/google/change-password requests, `SessionUser`, `SessionResponse`, `PASSWORD_RULE`                                                                |
| `api-keys.ts`      | WP0             | `API_KEY_PREFIX`, `ApiKeyScope`, `API_KEY_SCOPES`                                                                                                       |
| `files.ts`         | WP0             | `FilePurpose`, `FileRef`, upload constants                                                                                                              |
| `people.ts`        | WP2             | members, departments, leads, profile                                                                                                                    |
| `attendance.ts`    | WP3             | days, today, month, roster, workforce, corrections, exceptions, office time, awards                                                                     |
| `leave.ts`         | WP4             | requests, drafts, preview, balances, decisions, team calendar                                                                                           |
| `leave-rules.ts`   | WP4             | rules, rules view, changes                                                                                                                              |
| `calendar.ts`      | WP5             | events, holidays, calendar month, upcoming                                                                                                              |
| `notifications.ts` | WP5             | notification items, read requests, nav counts                                                                                                           |
| `integration.ts`   | WP3             | legacy `PersonSummary`, `ScoreCriterionLine`, `SCORE_CRITERIA`, `AttendanceScore`, `LeaveScore` (frozen; nobody changes it)                             |

WP0 writes **every** file with the exact definitions below so all packages compile against one contract from day one. Afterwards a package may change only the file(s) it owns, additively (new optional fields or new types). A breaking change needs a coordinated update of all consumers and a note in the hand-off.

### 4.2 `common.ts`

```ts
export type IsoDate = string; // 'YYYY-MM-DD', a business date in the org timezone
export type IsoDateTime = string; // ISO-8601 instant
export type MonthKey = string; // 'YYYY-MM'
export type Minutes = number; // minutes since local midnight in the org timezone (510 = 8:30 AM)

export const ROLES = ['EMPLOYEE', 'HR', 'ADMIN', 'OWNER'] as const;
export type Role = (typeof ROLES)[number];
export const EMPLOYMENT_TYPES = ['FULL_TIME', 'PROBATION', 'INTERN'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

/** Everything a list row, avatar or picker needs about a person. */
export interface PersonRef {
  id: string;
  employeeCode: string; // 'BLT-####' (4+ digits), shown as "Employee ID"
  fullName: string;
  jobTitle: string | null;
  role: Role;
  employmentType: EmploymentType;
  trialEndsOn: IsoDate | null;
  departmentId: string | null;
  departmentName: string | null;
  avatarFileId: string | null; // GET /api/v1/files/:id ; null → initials avatar
  joinedOn: IsoDate;
}
export interface ApiErrorResponse {
  statusCode: number;
  code: string;
  message: string;
  path: string;
  timestamp: string;
  requestId?: string;
  details?: Record<string, string[]>;
}
export interface OkResponse {
  ok: true;
}
```

### 4.3 `auth.ts`, `api-keys.ts`, `files.ts`

```ts
// auth.ts
export interface LoginRequest {
  email: string;
  password: string;
}
export interface GoogleSignInRequest {
  credential: string;
}
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}
export interface SessionUser extends PersonRef {
  email: string;
  phone: string | null;
  employmentTypeSince: IsoDate;
  leadsDepartmentId: string | null;
  leadsDepartmentName: string | null;
  hasPassword: boolean;
  mustChangePassword: boolean;
}
export interface SessionResponse {
  user: SessionUser;
  orgTimezone: string;
  today: IsoDate;
  serverNow: IsoDateTime;
}
export const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*\d).{12,}$/; // D6

// api-keys.ts
export const API_KEY_PREFIX = 'hrms_ak_';
export const API_KEY_SCOPES = [
  'attendance:read:any',
  'attendance:late-report',
  'attendance:board',
  'leave:read:any',
  'user:list',
  'user:read:any',
  'audit:read',
] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number]; // the stored V1 strings; V2 routes use 'attendance:read:any' and 'leave:read:any'

// files.ts
export const FILE_PURPOSES = [
  'AVATAR',
  'LEAVE_ATTACHMENT',
  'MEDICAL_CERTIFICATE',
  'CORRECTION_EVIDENCE',
  'ATTENDANCE_EXCEPTION_EVIDENCE',
  'LEAVE_EXCEPTION_EVIDENCE',
] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const AVATAR_MIN_PX = 400;
export interface FileRef {
  id: string;
  name: string;
  contentType: string;
  sizeBytes: number;
  purpose: FilePurpose;
}
```

### 4.4 `people.ts`

```ts
export interface MemberListItem extends PersonRef {
  lineManager: PersonRef | null; // lead of the department; null when none or when it is the person
  canEdit: boolean; // canEditMember(actor, this)
}
export interface EmploymentChangeInfo {
  fromType: EmploymentType;
  toType: EmploymentType;
  changedByName: string;
  effectiveOn: IsoDate;
}
export interface MemberDetail extends PersonRef {
  email: string;
  phone: string | null;
  employmentTypeSince: IsoDate;
  lineManager: PersonRef | null;
  isLead: boolean; // leads their department → Department field disabled
  lastEmploymentChange: EmploymentChangeInfo | null; // "Last changed by X on D: A to B."
  canEdit: boolean;
  employmentLocked: boolean; // employmentLocked(actor, this)
}
export interface CreateMemberRequest {
  fullName: string;
  email: string;
  phone: string | null;
  jobTitle: string;
  departmentId: string;
  employmentType: EmploymentType;
  joinedOn: IsoDate;
  trialEndsOn: IsoDate | null;
}
export interface UpdateMemberRequest {
  fullName: string;
  email: string;
  phone: string | null;
  jobTitle: string;
  departmentId: string;
  /** Ignored by the server when employment is locked for the actor. */
  employmentType?: EmploymentType;
  joinedOn?: IsoDate;
  trialEndsOn?: IsoDate | null;
}
export interface DepartmentRow {
  id: string;
  name: string;
  lead: PersonRef | null;
  memberCount: number; // active staff of the department excluding the lead (people.js:46)
  leadCandidates: PersonRef[]; // §7.13; [] unless canAssignLeads; [] → "No other full time member"
  pendingManagerCount: number; // PENDING_MANAGER requests from this department (lead dialog info line)
}
export interface AssignLeadRequest {
  userId: string;
}
export interface UpdateProfileRequest {
  fullName: string;
  phone: string | null;
}
```

### 4.5 `attendance.ts`

```ts
export type DayStatus = 'ok' | 'warn' | 'bad' | 'leave' | 'none';
export type DayResult =
  | 'ON_TIME'
  | 'GRACE'
  | 'LATE_ALLOWANCE'
  | 'LATE_REVIEW'
  | 'LATE' // a warn day after the monthly allowance is used up (dayChipFor, attendance.js:21)
  | 'ON_LEAVE'
  | 'HALF_DAY_LEAVE'
  | 'EXCEPTION'
  | 'NOT_CLOCKED_IN'
  | 'NOT_EMPLOYED';
export interface OfficeTime {
  effectiveFrom: IsoDate;
  start: Minutes;
  end: Minutes;
  breakStart: Minutes;
  breakEnd: Minutes;
  graceMinutes: number;
  latestArrival: Minutes;
  monthlyLateLimit: number;
}
export interface DayException {
  note: string;
  evidence: FileRef | null;
} // note = "Allowed by {name} ({file}): {reason}" or "Allowed by HR." (attendance.js:26)
export type CorrectionStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type CorrectionKind = 'TIME' | 'EXCEPTION';
export interface CorrectionSummary {
  id: string;
  kind: CorrectionKind;
  status: CorrectionStatus;
  requestedIn: Minutes | null;
  requestedOut: Minutes | null;
  decisionNote: string | null;
  approvedAsException: boolean;
}
export interface AttendanceDay {
  date: IsoDate;
  clockIn: Minutes | null;
  clockOut: Minutes | null;
  live: boolean; // today, clocked in, not out
  workedMinutes: number | null; // null without clock-in; live days count up to now
  status: DayStatus;
  result: DayResult;
  lateNo: number | null; // "Late #n"
  lateStep: string | null; // step text (§7.5)
  exception: DayException | null;
  correction: CorrectionSummary | null; // the person's correction for that day, if any
  corrected: boolean; // an approved TIME correction exists ("Corrected" chip)
  canRequestCorrection: boolean; // canCorrect, only when the actor is the person
  canMarkException: boolean; // canMarkAttendanceException for the actor
}
export interface TodayStatus {
  day: AttendanceDay;
  officeTime: OfficeTime;
  lateCountThisMonth: number;
  canClockIn: boolean;
  canClockOut: boolean;
  correctionToday: CorrectionSummary | null;
}
export type AwardName = 'PERFECT_ATTENDANT' | 'TIME_CHAMPION' | 'NONE';
export interface AwardState {
  award: AwardName;
  late: number;
  limit: number;
  over: boolean;
  gap: boolean;
  fixable: boolean;
  left: number; // remaining working days this month (award.js:14)
  done: number; // days with a clock-in (award.js:15)
  closed: boolean; // month closed and stored
  lastMonth: AwardName | null; // previous month: stored result, else computed live; null for the owner
  onTimeBy: Minutes;
  latestBy: Minutes;
}
export interface MonthKpis {
  onTimeDays: number;
  daysWithClockIn: number; // "On time this month"
  avgFullDayMinutes: number; // "Average full day"
  lateCount: number;
  limit: number; // "Late allowances"
  correctionsWaiting: number | null; // null for the owner (KPI hidden)
  scored: number;
  scoredOk: number;
  scoredLate: number; // score card / member overview
  leaveDays: number; // member overview "Leave taken"
}
export interface AttendanceMonth {
  person: PersonRef;
  month: MonthKey;
  firstMonth: MonthKey;
  lastMonth: MonthKey; // picker range
  start: IsoDate;
  end: IsoDate;
  days: AttendanceDay[]; // working days start..end, ascending (UI shows them reversed)
  kpis: MonthKpis;
  award: AwardState | null; // null for the owner
}
export interface RosterRow {
  person: PersonRef;
  day: AttendanceDay;
}
export interface RosterResponse {
  date: IsoDate;
  previousWorkingDay: IsoDate | null;
  nextWorkingDay: IsoDate | null; // within MONTH_DAYS (current month up to today)
  isWorkingDay: boolean;
  kpis: { clockedIn: number; total: number; late: number; onLeave: number; notClockedIn: number };
  rows: RosterRow[]; // after filters, name order
  poolSize: number; // "Showing N of M employees"
}
export type Whereabouts = 'ON_LEAVE' | 'NOT_IN_YET' | 'LEFT' | 'IN_OFFICE';
export interface WhereaboutsRow {
  person: PersonRef;
  where: Whereabouts;
}
export interface ClockRow {
  person: PersonRef;
  where: Whereabouts;
  day: AttendanceDay;
}
export interface LateFollowUp {
  person: PersonRef;
  lateCount: number;
  step: string;
  severe: boolean;
}
export interface CorrectionRow {
  id: string;
  person: PersonRef;
  date: IsoDate;
  kind: CorrectionKind;
  recordedIn: Minutes | null;
  recordedOut: Minutes | null;
  requestedIn: Minutes | null;
  requestedOut: Minutes | null;
  evidence: FileRef | null;
  reason: string;
  appliedOn: IsoDate;
  canReview: boolean;
  reviewerLabel: 'HR' | 'Admin' | 'Owner';
  canMarkAsException: boolean; // approve dialog checkbox: TIME kind and the day is excusable
}
export interface CreateCorrectionRequest {
  date: IsoDate;
  kind: CorrectionKind;
  clockIn?: Minutes;
  clockOut?: Minutes | null;
  reason: string;
  evidenceFileId?: string | null;
}
export interface ApproveCorrectionRequest {
  note?: string | null;
  asException?: boolean;
}
export interface RejectCorrectionRequest {
  reason: string;
}
export interface CreateAttendanceExceptionRequest {
  userId: string;
  date: IsoDate;
  reason: string;
  evidenceFileId?: string | null;
}
export interface OfficeTimeChange {
  id: string;
  setting: string;
  before: string;
  after: string;
  startsOn: IsoDate;
  changedByName: string;
}
export interface OfficeTimeView {
  current: OfficeTime;
  upcoming: OfficeTime | null;
  changes: OfficeTimeChange[];
} // changes [] unless canManage
export interface SaveOfficeTimeRequest {
  start: Minutes;
  end: Minutes;
  graceMinutes: number;
  latestArrival: Minutes;
  monthlyLateLimit: number;
  startsOn: IsoDate;
}
```

### 4.6 `leave.ts` and `leave-rules.ts`

```ts
// leave.ts
export const LEAVE_TYPES = [
  'ANNUAL',
  'CASUAL',
  'SICK',
  'MATERNITY',
  'PATERNITY',
  'BEREAVEMENT',
  'WEDDING',
  'UNPAID',
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export type BalanceType = 'ANNUAL' | 'CASUAL' | 'SICK';
export type LeaveStatus =
  'DRAFT' | 'PENDING_MANAGER' | 'PENDING_FINAL' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
export type Urgency = 'REGULAR' | 'EMERGENCY' | 'SICKNESS';
export type Half = 'AM' | 'PM';
export type ReviewState = 'REQUESTED' | 'KEPT' | 'REOPENED';
export type CallKind = 'ok' | 'info' | 'warn' | 'bad';
export interface PolicyCall {
  kind: CallKind;
  text: string;
}
export interface PolicyCell {
  // policyCell (leave.js:64-70)
  state: 'NONE' | 'FOLLOWED' | 'EXCEPTION' | 'BROKE'; // NONE = withdrawn
  breaks: string[];
  exceptionNote: string | null; // "Allowed by {name} ({file}): {reason}" or "Allowed by HR."
  exceptionEvidence: FileRef | null;
  canExcuse: boolean;
}
export interface LeaveRequestItem {
  id: string;
  person: PersonRef;
  type: LeaveType;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
  days: number;
  urgency: Urgency;
  status: LeaveStatus;
  statusText: string; // §7.11
  appliedOn: IsoDate | null;
  reason: string;
  reviewState: ReviewState | null;
  autoApproved: boolean;
  finalNote: string | null;
  managerNote: string | null;
  openChecksCount: number; // pending requests: non-info checks ("N to review"); 0 otherwise
  policy: PolicyCell;
  canDecide: boolean;
  canWithdraw: boolean;
  canAskReview: boolean;
  canKeepOrReopen: boolean;
  rank: number; // queue sort (leave.js:86): 0 decide, 0.5 review for me, 1 pending, 2 other
}
export interface ApprovalStep {
  person: PersonRef | null;
  placeholder: string | null;
  role: 'Line manager' | 'Final decision';
  chip: string;
  chipKind: 'ok' | 'warn' | 'bad' | 'neutral';
}
export interface AvailabilityRow {
  person: PersonRef;
  state: 'ON_LEAVE' | 'PENDING' | 'AVAILABLE';
  detail: string;
}
export interface LeaveRequestDetail extends LeaveRequestItem {
  handover: string | null;
  attachment: FileRef | null;
  certificate: FileRef | null; // only when canReadFile
  notCounted: string; // notCounted(), '' when none
  checks: PolicyCall[]; // checks(); empty → UI shows ok "Notice, balance and team coverage are within policy."
  availability: {
    title: string;
    summary: PolicyCall | null;
    rows: AvailabilityRow[];
    short: boolean;
  }; // teamAvailability(r, short)
  approvals: {
    auto: boolean;
    autoText: string | null;
    manager: ApprovalStep | null;
    final: ApprovalStep;
    managerNoteLine: string | null;
    byManager: boolean;
  };
  decisionInfo: string | null; // leave.js:124 info line when the actor cannot decide
  finalByLabel: 'HR' | 'Admin' | 'Owner';
  isManagerStep: boolean;
  clashNames: string[]; // approved overlaps for the approve dialog
  approveNeedsReason: boolean; // non-info checks exist → "Exception reason" required
  approveReasonHelp: string | null; // "N policy check(s) need(s) a recorded reason."
  balances: BalanceRow[]; // "Leave summary" card
  balanceKind: 'YEARLY' | 'TRIAL';
  personToday: AttendanceDay; // clock chip on the profile card
}
export interface BalanceRow {
  type: BalanceType;
  total: number;
  used: number;
  booked: number;
  pending: number;
  left: number;
  over: number;
}
export interface LeaveScoreValue {
  score: number | null;
  good: number;
  broke: number;
  total: number;
} // null → "No data" / "N/A"
export interface LeaveOverview {
  person: PersonRef;
  year: number;
  kind: 'YEARLY' | 'TRIAL';
  balances: BalanceRow[];
  score: LeaveScoreValue;
  waiting: number;
}
export interface LeaveDraftInput {
  type: LeaveType | null;
  half: Half | null;
  from: IsoDate | null;
  to: IsoDate | null;
  urgency: Urgency;
  reason: string;
  handover: string;
  attachmentFileId: string | null;
  certificateFileId: string | null;
}
export interface LeaveDraft extends LeaveDraftInput {
  id: string;
  attachment: FileRef | null;
  certificate: FileRef | null;
}
export interface LeavePreviewRequest {
  type: LeaveType | null;
  half: Half | null;
  from: IsoDate | null;
  to: IsoDate | null;
  urgency: Urgency;
}
export interface LeavePreview {
  strip: {
    daysSelected: number;
    weekendDays: number;
    publicHolidays: number;
    leaveDays: number;
    daysWithoutPay: number;
    leftAfter: number | null;
    leftAfterLabel: string;
    overBalance: boolean;
  } | null;
  holidaysNote: string; // "Not counted: Victory Day (Dec 16)." or ''
  calls: PolicyCall[]; // leaveCheck() calls in order (leave.js:33-46)
  needsCertificate: boolean; // show the Medical certificate field
  hasDatesWarning: boolean; // form class "datewarn"
  autoApproved: boolean; // noApproval
  sendTo: string; // lead full name or finalBy label
  summary: {
    days: number;
    breakdown: { date: IsoDate; part: 'FULL' | 'AM' | 'PM' }[];
    notCounted: string;
    checks: PolicyCall[];
  } | null; // Leave summary dialog
}
export interface SubmitLeaveRequest extends LeaveDraftInput {
  type: LeaveType;
  from: IsoDate;
  to: IsoDate;
}
export interface SubmitLeaveResponse {
  request: LeaveRequestItem;
  autoApproved: boolean;
  sentTo: string;
}
export interface DecideLeaveRequest {
  note: string | null;
} // approve: note or exception reason
export interface RejectLeaveRequest {
  reason: string;
}
export interface ExcuseLeaveRequest {
  reason: string;
  evidenceFileId?: string | null;
}
export interface TeamCalendarEntry {
  id: string;
  person: PersonRef;
  type: LeaveType;
  status: LeaveStatus;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
}
export interface LeaveQueueResponse {
  items: LeaveRequestItem[];
  pills: { label: string; value: number }[]; // §7.11 "Queue page"
  statusOptions: string[]; // status filter options (leave.js:90)
}

// leave-rules.ts
export interface LeaveRules {
  entitlement: Record<BalanceType, number>;
  trial: Record<'PROBATION' | 'INTERN', number>;
  notice: { ANNUAL: number; CASUAL: number; WEDDING: number };
  sickFree: number;
  sickCert: number;
  maxAnnualAtOnce: number;
  maxCasualPerMonth: number;
  maxCasualInRow: number;
}
export interface LeaveRuleChange {
  id: string;
  rule: string;
  before: string;
  after: string;
  changedByName: string;
  date: IsoDate;
  isNote: boolean;
}
export interface LeaveRulesView {
  version: number;
  rules: LeaveRules;
  notes: string[];
  changes: LeaveRuleChange[];
  peopleCounts: Record<EmploymentType, number>;
  canEdit: boolean;
}
export interface SaveLeaveRulesRequest {
  rules: LeaveRules;
  notes: string[];
}
export const LEAVE_OVERLAP_MESSAGE =
  'One of your team members is already on leave on your selected date. Please coordinate with your team before submitting your request.';
```

### 4.7 `calendar.ts`, `notifications.ts`

```ts
// calendar.ts
export const EVENT_TYPES = ['COMPANY', 'TEAM', 'WORK_ANNIVERSARY', 'TRAINING'] as const; // "Company event","Team event","Work anniversary","Training"
export type EventType = (typeof EVENT_TYPES)[number];
export interface CalendarEvent {
  id: string;
  title: string;
  type: EventType;
  startDate: IsoDate;
  endDate: IsoDate;
  timeText: string;
  placeText: string;
  audienceText: string;
  description: string | null;
  canEdit: boolean;
}
export interface Holiday {
  date: IsoDate;
  name: string;
}
export interface CalendarLeaveEntry {
  id: string;
  person: PersonRef;
  type: LeaveType | null;
  from: IsoDate;
  to: IsoDate;
  half: Half | null;
} // type null → "On leave"
export interface CalendarMonth {
  month: MonthKey;
  holidays: Holiday[];
  events: CalendarEvent[];
  leave: CalendarLeaveEntry[];
}
export interface SaveEventRequest {
  title: string;
  type: EventType;
  startDate: IsoDate;
  endDate: IsoDate;
  description: string | null;
}
export interface UpcomingItem {
  date: IsoDate;
  title: string;
  sub: string;
  eventId: string | null;
}

// notifications.ts
export interface NotificationItem {
  key: string;
  kind: 'action' | 'info';
  icon: string;
  title: string;
  text: string;
  when: string;
  href: string;
  cta: string | null;
  read: boolean;
}
export interface NotificationsResponse {
  items: NotificationItem[];
  unread: number;
  actionCount: number;
}
export interface MarkReadRequest {
  keys: string[];
} // 1..500 keys
export interface NavCounts {
  team: number;
  teamattendance: number;
} // badge counts (app.js:31)
```

### 4.8 `integration.ts` (legacy shapes, copied from V1 `hrms.ts`/`auth.ts`)

```ts
export interface PersonSummary {
  id: string;
  employeeId: string | null;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  avatarUrl: string | null;
}
export const SCORE_CRITERIA = {
  ATTENDANCE: ['EXCESS_LATE', 'UNAUTHORIZED_ABSENCE'],
  LEAVE: ['OUT_OF_POLICY_REQUEST', 'MISSING_HANDOVER', 'UNAPPROVED_LEAVE'],
} as const;
export type AttendanceScoreCriterion = (typeof SCORE_CRITERIA.ATTENDANCE)[number];
export type LeaveScoreCriterion = (typeof SCORE_CRITERIA.LEAVE)[number];
export interface ScoreCriterionLine<C extends string = string> {
  criterion: C;
  calculatedDeduction: number;
  deduction: number;
  calculatedCount: number;
  count: number;
  pointsEach: number;
  adjusted: boolean;
}
export interface AttendanceScore {
  employee: PersonSummary;
  month: string;
  score: number;
  calculatedScore: number;
  adjusted: boolean;
  criteria: ScoreCriterionLine<AttendanceScoreCriterion>[];
  lateCount: number;
  excessLateCount: number;
  unauthorizedAbsenceCount: number;
  freeLateAllowance: number;
  countedFrom: string;
}
export interface LeaveScore {
  employee: PersonSummary;
  month: string;
  score: number;
  calculatedScore: number;
  adjusted: boolean;
  criteria: ScoreCriterionLine<LeaveScoreCriterion>[];
  outOfPolicyRequestCount: number;
  missingHandoverCount: number;
  unapprovedLeaveCount: number;
  approvedDays: number;
}
```

Field names, nesting and JSON types are frozen. Values in §4.10.

### 4.9 Endpoints

All under `/api/v1`. Auth: **P** public; **U** signed-in user (API keys refused); **K:scope** API key with that scope, or a signed-in `canManage` user. "Policy" names the §3.2 function the service applies. Every mutation writes an `audit_logs` row (§5.4).

**Auth** (`modules/auth`, kept; WP0)

| Method | Path                  | Auth                          | Request → Response                    | Notes                                                                                                               |
| ------ | --------------------- | ----------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| POST   | /auth/login           | P                             | LoginRequest → SessionResponse        | throttle 5/min per client IP (trust proxy); lockout checked **before** verifying the password (§5.3)                |
| POST   | /auth/google          | P                             | GoogleSignInRequest → SessionResponse | existing ACTIVE members only (D16)                                                                                  |
| POST   | /auth/refresh         | P (cookie)                    | — → SessionResponse                   | kept                                                                                                                |
| POST   | /auth/logout          | P                             | — → OkResponse                        | kept                                                                                                                |
| GET    | /auth/me              | U (allowed while must-change) | — → SessionResponse                   |                                                                                                                     |
| POST   | /auth/change-password | U (allowed while must-change) | ChangePasswordRequest → OkResponse    | verifies current; D6; no password → 400 `NO_PASSWORD` "You sign in with Google, so there is no password to change." |

`/auth/set-password` and `/auth/logout-all` are deleted.

**Files** (`modules/files`; WP0)

| POST | /files     | U   | multipart `file` + field `purpose` (not AVATAR) → FileRef | §7.16; `subject_user_id` = caller, except `ATTENDANCE_EXCEPTION_EVIDENCE`/`LEAVE_EXCEPTION_EVIDENCE` which take a form field `subjectUserId` and require `canManage`                                                                                                                                                                            |
| ---- | ---------- | --- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET  | /files/:id | U   | → bytes                                                   | `canReadFile`; for LEAVE_ATTACHMENT the service resolves the linked request and applies `canViewLeaveRequest`; headers `Content-Type` (stored), `Content-Disposition: attachment; filename*=` (AVATAR: `inline`), `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=300`. Unattached files are readable only by the uploader. |

**People** (`modules/people`; WP2)

| GET   | /people               | U   | → MemberListItem[]                 | `canViewMembers`; active staff incl. the owner (and not-yet-joined people), excl. system/suspended                      |
| ----- | --------------------- | --- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| GET   | /people/reports       | U   | → PersonRef[]                      | `reportPeople` (`attendance.js:94`): lead → team; canManage → everyone but me; joined ≤ today; name order; otherwise [] |
| GET   | /people/:id           | U   | → MemberDetail                     | `canViewMembers`; 404 for system/suspended                                                                              |
| POST  | /people               | U   | CreateMemberRequest → MemberDetail | `canAddMember`; role EMPLOYEE, ACTIVE, new employee code, no password                                                   |
| PATCH | /people/:id           | U   | UpdateMemberRequest → MemberDetail | `canEditMember`; employment fields only when `!employmentLocked`                                                        |
| GET   | /departments          | U   | → DepartmentRow[]                  | active departments, name order                                                                                          |
| PUT   | /departments/:id/lead | U   | AssignLeadRequest → DepartmentRow  | `canAssignLeads`; §7.13                                                                                                 |
| PATCH | /me                   | U   | UpdateProfileRequest → SessionUser | own                                                                                                                     |
| PUT   | /me/avatar            | U   | multipart `file` → SessionUser     | PNG/JPEG ≥ 400×400                                                                                                      |

**Attendance** (`modules/attendance`; WP3)

| POST   | /attendance/clock-in                           | U                     | → TodayStatus                                    | §7.3                                                                                                                             |
| ------ | ---------------------------------------------- | --------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| POST   | /attendance/clock-out                          | U                     | → TodayStatus                                    | §7.3                                                                                                                             |
| GET    | /attendance/today                              | U                     | → TodayStatus                                    | own                                                                                                                              |
| GET    | /attendance/users/:userId/month?month=         | U                     | → AttendanceMonth                                | `canViewPersonRecords`; `:userId` may be `me`; month clamped to [joining month, current month] (`attendance.js:39-45`)           |
| GET    | /attendance/roster?date=&departmentId=&userId= | U                     | → RosterResponse                                 | `canSeeTeamAttendance`; canManage: all staff on that date, filters apply; lead: team only, filters ignored; date must be ≤ today |
| GET    | /attendance/workforce                          | U                     | → WhereaboutsRow[]                               | everyone; active staff on today except the caller; no times                                                                      |
| GET    | /attendance/workforce/clock                    | U                     | → ClockRow[]                                     | `canManage`; all staff on today incl. caller                                                                                     |
| GET    | /attendance/late-follow-ups                    | U                     | → LateFollowUp[]                                 | `canSeeTeamAttendance`; canManage all staff, lead team                                                                           |
| GET    | /attendance/corrections                        | U                     | → CorrectionRow[]                                | `canManage`; all PENDING corrections of active staff                                                                             |
| POST   | /attendance/corrections                        | U                     | CreateCorrectionRequest → CorrectionSummary      | own; §7.7                                                                                                                        |
| POST   | /attendance/corrections/:id/approve            | U                     | ApproveCorrectionRequest → CorrectionRow         | `canReviewCorrection`                                                                                                            |
| POST   | /attendance/corrections/:id/reject             | U                     | RejectCorrectionRequest → CorrectionRow          | `canReviewCorrection`                                                                                                            |
| POST   | /attendance/exceptions                         | U                     | CreateAttendanceExceptionRequest → AttendanceDay | `canMarkAttendanceException`                                                                                                     |
| GET    | /attendance/office-time                        | U                     | → OfficeTimeView                                 | everyone; `changes` only for canManage                                                                                           |
| PUT    | /attendance/office-time                        | U                     | SaveOfficeTimeRequest → OfficeTimeView           | `canEditOfficeTime`; §7.2                                                                                                        |
| DELETE | /attendance/office-time/upcoming               | U                     | → OfficeTimeView                                 | `canEditOfficeTime`                                                                                                              |
| GET    | /attendance/scores?month=                      | K:attendance:read:any | → AttendanceScore[]                              | **frozen integration**, §4.10                                                                                                    |

**Leave** (`modules/leave`; WP4)

| GET    | /leave/rules                       | U                | → LeaveRulesView                         | everyone (policy dialog); `changes` only for canManage                                                                                                                                                                                                                                                                                                                                 |
| ------ | ---------------------------------- | ---------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PUT    | /leave/rules                       | U                | SaveLeaveRulesRequest → LeaveRulesView   | `canEditLeaveRules`; §7.15                                                                                                                                                                                                                                                                                                                                                             |
| GET    | /leave/overview/:userId            | U                | → LeaveOverview                          | `canViewPersonRecords`; `me` allowed                                                                                                                                                                                                                                                                                                                                                   |
| GET    | /leave/requests?userId=            | U                | → LeaveRequestItem[]                     | one person's non-draft history, `from` desc; `canViewPersonRecords`                                                                                                                                                                                                                                                                                                                    |
| GET    | /leave/queue                       | U                | → LeaveQueueResponse                     | `canSeeLeaveQueue`; lead (non-manage) → team excl. self; canManage → all active staff; excludes WITHDRAWN and DRAFT; sorted `rank`, then `appliedOn` desc                                                                                                                                                                                                                              |
| GET    | /leave/requests/:id                | U                | → LeaveRequestDetail                     | `canOpenLeaveRequest`, else 404                                                                                                                                                                                                                                                                                                                                                        |
| GET    | /leave/draft                       | U                | → LeaveDraft or null                     | own                                                                                                                                                                                                                                                                                                                                                                                    |
| PUT    | /leave/draft                       | U                | LeaveDraftInput → LeaveDraft             | own; `canApplyLeave`                                                                                                                                                                                                                                                                                                                                                                   |
| DELETE | /leave/draft                       | U                | → OkResponse                             | own                                                                                                                                                                                                                                                                                                                                                                                    |
| POST   | /leave/preview                     | U                | LeavePreviewRequest → LeavePreview       | own; no writes                                                                                                                                                                                                                                                                                                                                                                         |
| POST   | /leave/requests                    | U                | SubmitLeaveRequest → SubmitLeaveResponse | own; `canApplyLeave`; deletes the draft; §7.11                                                                                                                                                                                                                                                                                                                                         |
| POST   | /leave/requests/:id/withdraw       | U                | → LeaveRequestItem                       | `canWithdrawLeave`                                                                                                                                                                                                                                                                                                                                                                     |
| POST   | /leave/requests/:id/review         | U                | → LeaveRequestItem                       | `canAskReview`                                                                                                                                                                                                                                                                                                                                                                         |
| POST   | /leave/requests/:id/keep           | U                | → LeaveRequestItem                       | `canKeepOrReopen`                                                                                                                                                                                                                                                                                                                                                                      |
| POST   | /leave/requests/:id/reopen         | U                | → LeaveRequestItem                       | `canKeepOrReopen`                                                                                                                                                                                                                                                                                                                                                                      |
| POST   | /leave/requests/:id/approve        | U                | DecideLeaveRequest → LeaveRequestItem    | `canDecideLeave`; note required when non-info checks exist                                                                                                                                                                                                                                                                                                                             |
| POST   | /leave/requests/:id/reject         | U                | RejectLeaveRequest → LeaveRequestItem    | `canDecideLeave`                                                                                                                                                                                                                                                                                                                                                                       |
| POST   | /leave/requests/:id/excuse         | U                | ExcuseLeaveRequest → LeaveRequestItem    | `canExcuseLeave`                                                                                                                                                                                                                                                                                                                                                                       |
| GET    | /leave/team-calendar?month=&focus= | U                | → TeamCalendarEntry[]                    | without `focus`: lead → team excl. self (`teamTimeline(mine)`), canManage → all; with `focus=<requestId>`: requests of that request's department (`charts.js:72`), requires `canOpenLeaveRequest` (never the requester alone: colleagues' types/statuses). Excludes REJECTED/WITHDRAWN/DRAFT except the focus request. Month window = entries overlapping the 6-week grid of the month |
| GET    | /leave/scores?month=               | K:leave:read:any | → LeaveScore[]                           | **frozen integration**, §4.10                                                                                                                                                                                                                                                                                                                                                          |

**Calendar** (`modules/calendar`; WP5)

| GET   | /calendar/month?month=       | U   | → CalendarMonth                  | approved leave of active staff overlapping the month; privacy per `canSeeLeaveDetailsOnCalendar`; events not cancelled overlapping the month; dept-scoped V1 events only for that dept + canManage |
| ----- | ---------------------------- | --- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET   | /calendar/upcoming           | U   | → UpcomingItem[]                 | next 4 (`attendance.js:30`)                                                                                                                                                                        |
| GET   | /calendar/holidays?from=&to= | U   | → Holiday[]                      | range ≤ 731 days (date pickers, day counting previews)                                                                                                                                             |
| GET   | /calendar/events/:id         | U   | → CalendarEvent                  |                                                                                                                                                                                                    |
| POST  | /calendar/events             | U   | SaveEventRequest → CalendarEvent | `canManageEvents`                                                                                                                                                                                  |
| PATCH | /calendar/events/:id         | U   | SaveEventRequest → CalendarEvent | `canManageEvents`                                                                                                                                                                                  |

**Notifications** (`modules/notifications`; WP5)

| GET  | /notifications      | U   | → NotificationsResponse      | §7.14                       |
| ---- | ------------------- | --- | ---------------------------- | --------------------------- |
| POST | /notifications/read | U   | MarkReadRequest → OkResponse | upsert; ignore unknown keys |
| GET  | /nav-counts         | U   | → NavCounts                  | §7.14                       |

**Health** (kept; WP0 adds a DB ping via `@nestjs/terminus` TypeOrmHealthIndicator): GET `/health` P.

Deleted: every other V1 route (announcements, api-keys CRUD, audit read, configuration, dashboard/quotes, notifications SSE/V1 feed, onboarding, polls, score-adjustments, settings, teams, telegram, users, and V1 leave/attendance routes not listed).

### 4.10 Integration endpoints (frozen shape, V2 values)

Both carry `@ApiKeyScope(...)`; humans need `canManage`. Query `month` optional, validated `^\d{4}-(0[1-9]|1[0-2])$` (message "month must look like 2026-09."), default the current month in the org timezone. Population: ACTIVE, non-system users with `joined_on <=` last day of the month (the owner included). Sort: `score` ascending, then `employee.fullName` (`localeCompare`). `employee` = `{ id, employeeId: users.employee_id, employeeCode, firstName: first_name, lastName: last_name, fullName, designation: job_title, department: department name, avatarUrl: null }`.

**AttendanceScore** for month M and person p. Counted days = working days from `countedFrom = max(first day of M, joined_on)` to `min(last day of M, today)`, each through `dayRecord` (§7.4):

- `lateCount` = days with status warn or bad; `freeLateAllowance` = `monthly_late_limit` of the office time on the last counted day; `excessLateCount = max(0, lateCount − freeLateAllowance)`;
- `unauthorizedAbsenceCount` = days with result `NOT_CLOCKED_IN` and date < today;
- `score = calculatedScore` = V2 attendance score `round(100 × ok / scored)` (§7.6.1); 100 when scored = 0;
- `adjusted = false`; `criteria = [ {criterion:'EXCESS_LATE', calculatedCount: excessLateCount, count: excessLateCount, pointsEach: 0, calculatedDeduction: 0, deduction: 0, adjusted: false}, {criterion:'UNAUTHORIZED_ABSENCE', …same with unauthorizedAbsenceCount…} ]`; `month` = M; `countedFrom` as above (if p joined after M's last day they are not listed).

**LeaveScore** for month M: requests = p's non-draft, non-withdrawn requests with `applied_on` in [Jan 1 of M's year, last day of M]; broken = those with unexcused `policyBreaks` (§7.12):

- `score = calculatedScore = round(100 × (total − broken) / total)`, 100 when total = 0; `adjusted = false`;
- `outOfPolicyRequestCount = broken`; `missingHandoverCount = 0`; `unapprovedLeaveCount = 0`;
- `approvedDays` = working days (half day = 0.5) of APPROVED requests that fall inside M;
- `criteria = [OUT_OF_POLICY_REQUEST (count = broken), MISSING_HANDOVER (0), UNAPPROVED_LEAVE (0)]`, each `pointsEach 0, calculatedDeduction 0, deduction 0, adjusted false`.

---

## 5. Backend module layout

### 5.1 `apps/api/src` after V2

```
main.ts, bootstrap.ts (+trust proxy), app.controller.ts           kept (WP0)
app.module.ts                                                     WP0 only
config/environment.ts                                             WP0 (§5.7)
common/
  decorators/  public, current-user, allow-password-change        kept
               api-key-scope.decorator.ts                         new (WP0)
               roles.decorator.ts, permissions.decorator.ts       deleted
  guards/      jwt-auth.guard.ts (+spec)                          rewritten (WP0)
               password-change.guard.ts                           kept
               api-key-scope.guard.ts (+spec)                     new (WP0)
               roles.guard.ts, permissions.guard.ts, authorization.guards.spec.ts  deleted
  filters/all-exceptions.filter.ts                                kept
  time/business-date.ts (+spec)                                   kept (shared by all)
  time/lifecycle.ts, validation/lifecycle-filter.ts               deleted (V1-only)
  validation/validation-exception.factory.ts                      kept
  types/request-user.ts                                           rewritten (§3.4)
  actor.ts                                                        new: actorOf(req) → domain Actor; assertUser(req)
  jobs.ts                                                         new: JOB_LOCK keys + runExclusive(dataSource, key, fn) using pg_try_advisory_xact_lock
  csv.ts, domain-events.ts                                        deleted
database/
  data-source.ts, database.module.ts, naming.strategy.ts, database-error.ts, employee-code.ts   kept
  entities/*.ts + index.ts                                        WP0: V2 entities only (§1); V1-only entities deleted
  migrations/                                                     WP0 adds T1..T11
  seed.ts                                                         rewritten (§5.3)
  seed-demo.ts                                                    new (WP0): fictional demo org for dev/E2E (§9.1)
  enums.ts, quotes.ts                                             deleted (use @repo/types consts)
modules/
  auth/        kept + fixes (WP0)
  api-keys/    api-key.service.ts, api-key-format.ts (+specs), api-keys.module.ts   kept (WP0); controller + dto deleted; create/revoke/list methods deleted
  audit/       audit.service.ts, audit.module.ts                 kept (WP0); controller deleted; AuditAction rewritten (§5.4)
  health/      kept + DB ping (WP0)
  settings/    organization-settings.service.ts                  kept (WP0): timezone(), today(), nowMinutes(), employeeCodePrefix(); telegram methods deleted
  core/        core.module.ts (@Global)                          new (WP0)
               directory.service.ts   shared people reads: activeStaff(onDate), findActive(id), personRef(user), subjectOf(user), leadOfDepartment(deptId), leadOfUser(user), departmentsById
               holidays.service.ts    isOff(date), holidaysBetween(from,to), workingDays(from,to)
               approved-leave.reader.ts  approvedLeaveBetween(from,to) (§5.2)
  files/       (WP0) files.module.ts, files.controller.ts, files.service.ts, sniff.ts (+spec),
               storage/object-storage.ts (interface + DI token), storage/r2.storage.ts, storage/local-disk.storage.ts, storage/memory.storage.ts, files.sweeper.ts
  people/      (WP2) people.module.ts, people.controller.ts, departments.controller.ts, me.controller.ts,
               people.service.ts, departments.service.ts, profile.service.ts, dto/*.ts, *.spec.ts
  attendance/  (WP3) attendance.module.ts, clock.controller.ts, attendance.controller.ts, corrections.controller.ts,
               office-time.controller.ts, integration.controller.ts (GET attendance/scores),
               clock.service.ts, day-records.service.ts (loads data, calls @repo/domain), corrections.service.ts,
               exceptions.service.ts, office-time.service.ts, awards.service.ts, award-close.job.ts,
               attendance-query.service.ts (exported, §5.2), dto/*.ts, *.spec.ts
  leave/       (WP4) leave.module.ts, leave-requests.controller.ts, leave-rules.controller.ts, integration.controller.ts (GET leave/scores),
               requests.service.ts, decisions.service.ts, drafts.service.ts, preview.service.ts, balances.service.ts,
               rules.service.ts, rollover.service.ts, rollover.job.ts, team-calendar.service.ts,
               leave-query.service.ts (exported, §5.2), dto/*.ts, *.spec.ts
  calendar/    (WP5) calendar.module.ts, calendar.controller.ts, events.service.ts, calendar.service.ts, dto
  notifications/ (WP5) notifications.module.ts, notifications.controller.ts (incl. /nav-counts), notifications.service.ts, reads.service.ts, reads-prune.job.ts
```

Deleted entirely by WP0: `modules/announcements, configuration, dashboard, mail, onboarding, polls, rbac, reminders, score-adjustments, teams, telegram, users`, the V1 contents of `modules/attendance`, `modules/leave`, `modules/notifications`, `modules/calendar` (WP0 leaves an empty `@Module({})` shell file per V2 module so `app.module.ts` is final), and `apps/api/test/*.e2e-spec.ts` (V1). `@nestjs/event-emitter` and `EventEmitterModule` are removed (notifications are derived; no bus).

Rule: no V2 service exceeds ~400 lines; split by use case as listed. Controllers contain no logic beyond DTO mapping and calling one service method. Pure rules live in `@repo/domain`; services load rows, map them to domain inputs, call the domain function, persist, audit.

### 5.2 Cross-module read services (fixed signatures so WP5 can build against stubs)

`AttendanceQueryService` (exported by AttendanceModule, WP3):

```ts
todayFor(userId: string): Promise<AttendanceDay>;
clockEventsToday(): Promise<{ person: PersonRef; inAt: Minutes | null; outAt: Minutes | null }[]>;   // active staff
correctionsReviewableBy(actor: Actor): Promise<CorrectionRow[]>;
myDecidedCorrections(userId: string, sinceDays: number): Promise<{ id: string; date: IsoDate; status: 'APPROVED' | 'REJECTED'; appliedOn: IsoDate }[]>;
latestOfficeTimeChange(sinceDays: number): Promise<{ changeId: string; version: OfficeTime; startsOn: IsoDate; on: IsoDate } | null>;
officeTimeOn(date: IsoDate): Promise<OfficeTime>;
```

`LeaveQueryService` (exported by LeaveModule, WP4):

```ts
decidableBy(actor: Actor): Promise<LeaveRequestItem[]>;                 // canDecideLeave true
reviewRequestsFor(actor: Actor): Promise<LeaveRequestItem[]>;           // REJECTED + REQUESTED + above
autoSickVisibleTo(actor: Actor, today: IsoDate): Promise<LeaveRequestItem[]>;  // auto-approved, to >= today, requester below actor or in actor's team, not actor
myRecentRequests(userId: string, sinceDays: number): Promise<LeaveRequestItem[]>;
recentRuleChanges(sinceDays: number): Promise<{ version: number; on: IsoDate; lines: LeaveRuleChange[]; employmentTypes: (EmploymentType | null)[] }[]>;
approvedLeaveBetween(from: IsoDate, to: IsoDate): Promise<{ userId: string; from: IsoDate; to: IsoDate; half: Half | null; type: LeaveType }[]>;
```

AttendanceModule needs approved leave for day records: it imports `LeaveQueryService.approvedLeaveBetween` — to avoid a module cycle, `approvedLeaveBetween` is implemented in **`CoreModule`** as `ApprovedLeaveReader` (WP0 writes it; a single SQL over `leave_requests`), and both Leave and Attendance use it. AttendanceModule must not import LeaveModule; LeaveModule may import AttendanceModule only for `todayFor` (request detail profile chip). Notifications imports both.

### 5.3 Auth fixes (WP0)

1. **Lockout before verify:** `login` loads the user by `lower(email)`; if `locked_until > now` → the same 401 `INVALID_CREDENTIALS` as an unknown email (dummy-hash verify for timing), **without** verifying the password and without counting the attempt, so a lock never reveals that the account exists (ENGINEERING L3). Unknown email and wrong password → identical 401 `INVALID_CREDENTIALS` "Email or password is incorrect." (verify against a dummy hash for unknown emails to equalize timing). Only ACTIVE users may sign in; others get the same `INVALID_CREDENTIALS`.
2. **Trust proxy:** `bootstrap.ts` sets `app.getHttpAdapter().getInstance().set('trust proxy', TRUST_PROXY_HOPS)` (env, default `1` in production, `0` otherwise). Throttler keys by `req.ip`; the login throttle key is `ip + lower(email)`.
3. **Seed hardening:** `seed.ts` creates the first ADMIN **only** when `users` has zero rows, and only when both `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` are set (password must satisfy `PASSWORD_RULE`); otherwise it exits 0 printing "Seed skipped." It never updates, re-promotes or resets an existing row, has no hard-coded email/password/name, and never prints the password. It is removed from the prod `migrate` command (§2.5). `SEED_ADMIN_RESET_PASSWORD` is deleted.
4. **Google:** only an existing ACTIVE user whose `lower(email)` matches the verified Google email (or `google_sub`) may sign in; `google_sub` is stored on first use. Otherwise 403 `NOT_A_MEMBER` (D16 copy). Signup/pending code deleted.
5. **Session payload:** `SessionResponse` (§4.3) from `/auth/login`, `/auth/google`, `/auth/refresh`, `/auth/me`. `leadsDepartmentId` from `departments.lead_user_id`.
6. JwtAuthGuard: loads the user (+ the department they lead) per request as today; refuses `status <> 'ACTIVE'` with 403 `ACCOUNT_SUSPENDED`. API-key path unchanged except the principal is `{kind:'apiKey', …}`.
7. Audit `LOGIN_SUCCEEDED`, `LOGIN_FAILED` (user id when known), `PASSWORD_CHANGED`.
8. Cookies, refresh rotation, reuse detection, PasswordChangeGuard: unchanged.

### 5.4 Audit actions (V2 `AuditAction`)

`LOGIN_SUCCEEDED, LOGIN_FAILED, PASSWORD_CHANGED, PASSWORD_RESET_BY_SCRIPT, MEMBER_CREATED, MEMBER_UPDATED, EMPLOYMENT_CHANGED, PROFILE_UPDATED, AVATAR_CHANGED, DEPARTMENT_LEAD_CHANGED, ROLE_CHANGED_BY_SCRIPT, MEMBER_SUSPENDED_BY_SCRIPT, MEMBER_RESTORED_BY_SCRIPT, CLOCKED_IN, CLOCKED_OUT, CORRECTION_REQUESTED, CORRECTION_APPROVED, CORRECTION_REJECTED, ATTENDANCE_EXCEPTION_MARKED, OFFICE_TIME_SAVED, OFFICE_TIME_CHANGE_REMOVED, AWARDS_CLOSED, LEAVE_DRAFT_SAVED, LEAVE_DRAFT_DISCARDED, LEAVE_SUBMITTED, LEAVE_AUTO_APPROVED, LEAVE_MANAGER_APPROVED, LEAVE_MANAGER_REJECTED, LEAVE_APPROVED, LEAVE_REJECTED, LEAVE_WITHDRAWN, LEAVE_REVIEW_REQUESTED, LEAVE_REVIEW_KEPT, LEAVE_REOPENED, LEAVE_EXCUSED, LEAVE_RULES_SAVED, LEAVE_ROLLOVER, EVENT_CREATED, EVENT_UPDATED, HOLIDAYS_LOADED_BY_SCRIPT, FILE_UPLOADED, V2_CUTOVER`. `audit_logs.action` is varchar(60); no migration needed. `old_values/new_values` hold the changed fields (never file bytes or passwords).

### 5.5 Scheduled jobs

All with `@nestjs/schedule` `@Cron(expr, { timeZone: 'Asia/Dhaka' })` (`award-close` and `leave-rollover` run hourly without a timeZone, because their bodies use the org timezone's date; ENGINEERING L9), each body wrapped in `runExclusive(dataSource, JOB_LOCK.<NAME>, fn)` (transaction-scoped `pg_try_advisory_xact_lock`; if not acquired, skip). Each job also runs once on application bootstrap (`OnApplicationBootstrap`, after a 30 s delay) to catch up after downtime. All are idempotent.

| Job                        | Owner | Schedule    | Work                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | ----- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `award-close`              | WP3   | hourly :15  | Close the **previous** month M when (a) today ≥ the 3rd working day of the current month and (b) there is no PENDING correction dated in M, or today ≥ the 10th of the current month. For every user who was active staff at any day of M and is not OWNER (ACTIVE, or SUSPENDED by a `MEMBER_SUSPENDED_BY_SCRIPT` audit row since M began): compute the award over **all** working days of M (§7.6) and `INSERT … ON CONFLICT (user_id, month) DO NOTHING`. Older unclosed months are never closed (they stay computed live). |
| `leave-rollover`           | WP4   | hourly :20  | For the current year Y: for every active non-system FULL_TIME user without an ANNUAL `leave_year_balances` row for Y, insert `carried_days = carryOf(user, Y−1)` (§7.10), `source='ROLLOVER'`.                                                                                                                                                                                                                                                                                                                                 |
| `files-sweep`              | WP0   | daily 03:00 | Delete storage objects and mark `deleted_at` for files with `attached_at IS NULL AND created_at < now() − 24h`.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `notification-reads-prune` | WP5   | daily 03:30 | `DELETE FROM notification_reads WHERE read_at < now() − interval '90 days'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Plus a synchronous hook (WP4): when a request with `leave_year < current year` is decided after the rollover row for `leave_year + 1` exists, recompute that row's `carried_days` (`UPDATE … SET carried_days = carryOf(...)`).

`JOB_LOCK` keys (int8 constants in `common/jobs.ts`): `AWARD_CLOSE = 7001, LEAVE_ROLLOVER = 7002, FILES_SWEEP = 7003, READS_PRUNE = 7004, OFFICE_TIME = 7101, LEAVE_DECISION = 7102` (the last two are `pg_advisory_xact_lock` in request handlers: office-time save; leave submit/decide per user = `hashtext(user_id)`).

### 5.6 Scripts (in repo, generic; run with `pnpm --filter @repo/api exec tsx scripts/<name>.ts …`)

| Script                                                                       | Owner | Behaviour                                                                                                                                                               |
| ---------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/set-password.ts <email>`                                            | WP2   | generates a random 16-char password satisfying `PASSWORD_RULE`, prints it once, sets `must_change_password = true`, revokes sessions, audits `PASSWORD_RESET_BY_SCRIPT` |
| `scripts/set-role.ts <employee_code> <ROLE>`                                 | WP2   | refuses a second OWNER and refuses to demote the only OWNER; audits                                                                                                     |
| `scripts/suspend-member.ts <employee_code> [--undo]`                         | WP2   | refuses if the person leads a department ("Department leads must be replaced before they can be offboarded."); sets SUSPENDED/ACTIVE; revokes sessions; audits          |
| `scripts/add-department.ts "<name>"`                                         | WP2   | inserts an active department                                                                                                                                            |
| `scripts/load-holidays.ts <file.csv> [--replace-year YYYY]`                  | WP5   | CSV `date,name`; upserts active holidays; `--replace-year` deactivates that year's holidays not in the file; audits `HOLIDAYS_LOADED_BY_SCRIPT`                         |
| `scripts/create-api-key.ts "<name>" <scope…>` / `revoke-api-key.ts <prefix>` | WP0   | prints the secret once                                                                                                                                                  |
| `scripts/cutover/verify.sql`                                                 | WP8   | §2.4                                                                                                                                                                    |

### 5.7 Environment changes (WP0)

Add: `FILES_DRIVER` (`r2` \| `local` \| `memory`; default `local` in development, `memory` in test; **`production` requires `r2`**), `FILES_LOCAL_DIR` (default `.data/files`), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (required when driver is r2), `TRUST_PROXY_HOPS`. Remove: `RESEND_API_KEY`, `MAIL_FROM`, telegram variables, `SEED_ADMIN_RESET_PASSWORD`, `SEED_ADMIN_FIRST_NAME/LAST_NAME`. R2 client: `new S3Client({ region: 'auto', endpoint: 'https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com', credentials })`; the bucket is private; no presigned URLs are handed to browsers (downloads are streamed through `/files/:id` after authorization).

---

## 6. Frontend

### 6.1 Route map (prototype hash → real path)

The role prefix of the prototype hash disappears (the role comes from the session). Routes are lazy (`React.lazy`) per page. Unknown paths and pages the user may not open redirect to `/dashboard` (`app.js:27`).

| Prototype route                     | V2 path                                     | Page file (owner)                                    | Access (§3.2)                                                                         | Prototype source                                             |
| ----------------------------------- | ------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `#/login`                           | `/login`                                    | `features/auth/login-page.tsx` (WP1)                 | public                                                                                | `screens.js:107-109`                                         |
| `{r}/dashboard`                     | `/dashboard` (also `/`)                     | `features/dashboard/dashboard-page.tsx` (WP5)        | all                                                                                   | `screens.js:31-35`, `home.js:49-73`, `attendance.js:120-126` |
| `{r}/attendance`                    | `/attendance`                               | `features/attendance/my-attendance-page.tsx` (WP3)   | all                                                                                   | `attendance.js:128-130`                                      |
| `{r}/teamattendance`                | `/team-attendance`                          | `features/attendance/team-attendance-page.tsx` (WP3) | `canSeeTeamAttendance`                                                                | `attendance.js:97-118`                                       |
| `{r}/teamattendance` + tab time     | `/team-attendance/office-time`              | `features/attendance/office-time-page.tsx` (WP3)     | `canEditOfficeTime`                                                                   | `time.js:21-68`                                              |
| `{r}/leaves`                        | `/leaves`                                   | `features/leave/my-leave-page.tsx` (WP4)             | `canApplyLeave`                                                                       | `leave.js:71-83`                                             |
| `{r}/leaves/apply`                  | `/leaves/apply`                             | same component, `applying` mode                      | `canApplyLeave`                                                                       | `leave.js:79-81`, tasky.css `.applying`                      |
| `{r}/team`                          | `/team`                                     | `features/leave/leave-queue-page.tsx` (WP4)          | `canSeeLeaveQueue`                                                                    | `leave.js:84-92`                                             |
| `{r}/team/rules`                    | `/team/rules` (`?at=limits\|notes` scrolls) | `features/leave/leave-rules-page.tsx` (WP4)          | `canManage`                                                                           | `rules.js:38-73`                                             |
| `{r}/team/{id}`                     | `/team/:requestId`                          | `features/leave/leave-request-page.tsx` (WP4)        | `canSeeLeaveQueue` route guard; API `canOpenLeaveRequest` (404 → "Request not found") | `leave.js:110-126`                                           |
| `{r}/workforce`                     | `/workforce`                                | `features/people/team-members-page.tsx` (WP2)        | `canViewMembers`                                                                      | `people.js:22-31`, `45-48`                                   |
| `{r}/workforce/new`                 | `/workforce/new`                            | `features/people/member-form-page.tsx` (WP2)         | `canAddMember`                                                                        | `people.js:61-115`                                           |
| `{r}/workforce/new?id=`             | `/workforce/:id/edit`                       | same component                                       | `canEditMember` (else "You can't edit {name}")                                        | `people.js:61-115`                                           |
| `{r}/workforce/{id}`                | `/workforce/:id`                            | `features/people/member-detail-page.tsx` (WP2)       | `canViewMembers`                                                                      | `people.js:33-44`                                            |
| `{r}/calendar`                      | `/calendar`                                 | `features/calendar/calendar-page.tsx` (WP5)          | all                                                                                   | `screens.js:57-85`, `mobile.js:18-35`                        |
| `{r}/profile`                       | `/profile`                                  | `features/profile/profile-page.tsx` (WP2)            | all                                                                                   | `screens.js:95-102`                                          |
| `#/screens`, payroll, announcements | —                                           | not built                                            |                                                                                       |                                                              |

**Dialogs** stay URL-driven with the prototype's `?d=` parameter so deep links work (`app.js:42-43`). `app/dialog-host.tsx` (WP1) reads `d` and lazy-loads the component from a fixed path; each dialog re-checks its own access and renders nothing if not allowed.

| `?d=`                | Params                                             | Component file (owner)                                      | Opened from              | Source                  |
| -------------------- | -------------------------------------------------- | ----------------------------------------------------------- | ------------------------ | ----------------------- |
| `find`               | —                                                  | `features/search/search-dialog.tsx` (WP5)                   | topbar                   | `topbar.js:35-37`       |
| `notes`              | —                                                  | `features/notifications/notifications-dialog.tsx` (WP5)     | topbar                   | `topbar.js:26-29`       |
| `details`            | `id` (event)                                       | `features/calendar/event-details-dialog.tsx` (WP5)          | calendar, notifications  | `screens.js:129-132`    |
| `kind`               | `id` = annual\|casual\|sick\|leave\|event\|holiday | `features/calendar/kind-dialog.tsx` (WP5)                   | calendar legend          | `screens.js:124-128`    |
| `event`              | `id?`                                              | `features/calendar/event-dialog.tsx` (WP5)                  | calendar                 | `screens.js:133-136`    |
| `correct`            | `id` = date                                        | `features/attendance/correction-dialog.tsx` (WP3)           | dashboard, My Attendance | `attendance.js:134-139` |
| `fixyes` / `fixno`   | `id` = correction                                  | `features/attendance/review-correction-dialog.tsx` (WP3)    | Team attendance          | `attendance.js:148-152` |
| `attexc`             | `id` = `userId\|date`                              | `features/attendance/attendance-exception-dialog.tsx` (WP3) | histories                | `attendance.js:142-146` |
| `summary`            | —                                                  | `features/leave/leave-summary-dialog.tsx` (WP4)             | leave form submit        | `leave.js:146-153`      |
| `policy`             | —                                                  | `features/leave/leave-policy-dialog.tsx` (WP4)              | leave form               | `leave.js:137-145`      |
| `approve` / `reject` | (request from path)                                | `features/leave/decide-leave-dialog.tsx` (WP4)              | `/team/:id`              | `screens.js:144-152`    |
| `excuse`             | `id` = request                                     | `features/leave/excuse-dialog.tsx` (WP4)                    | My Leave, queue          | `leave.js:132-135`      |
| `lead`               | `id` = departmentId                                | `features/people/lead-dialog.tsx` (WP2)                     | Team members             | `people.js:49-53`       |

Confirmations (`ask()`, `screens.js:153-156`) are not URL-driven: `useConfirm()` from the design system returns a promise.

### 6.2 Shell (WP1) — `app.js:2-50`, `mobile.js:37-44`

- Sidebar (`app.js:32-35`): logo; nav per §3 (`navFor`, `app.js:9`):
  - base: Dashboard, My Attendance, My Leave (if `canApplyLeave`), Calendar;
  - lead without `canManage`: Dashboard, My Attendance, **Team attendance**, **Team leave**, My Leave, Calendar;
  - `canManage`: Dashboard, My Attendance, Team attendance, **Leave management**, My Leave (not owner), Calendar, **Team members**.
  - Icons per `app.js:3-4`. Count badges from `GET /nav-counts`: `team` and `teamattendance`.
  - Account button: avatar, name, role label (`Employee`, `Human Resources`, `Admin`, `Owner`; a lead whose role is EMPLOYEE shows `Line manager`; PROBATION/INTERN employees show `Probation employee` / `Intern`, matching `data.js:37-45`). Menu: "Profile settings", "Log out" (the "Switch view (prototype)" block is not built).
- Topbar (`app.js:36-37`): menu button (≤1023px), logo + mark, today's date (`fmt(today,{weekday:'short',month:'short',day:'numeric',year:'numeric'})`), Search (`?d=find`), bell with red dot when `unread > 0` (`?d=notes`), Settings → `/profile` (hidden on phones). No announcements horn.
- Phone tab bar (`mobile.js:38-41`): OWNER [Dashboard, Attendance, Requests(`/team`), Calendar, Team(`/workforce`)]; other `canManage` [Dashboard, Attendance, Apply(`/leaves/apply`), Requests, My Leave]; lead [Dashboard, Attendance, Apply, Team leave, My Leave]; others [Dashboard, Attendance, Apply, My Leave, Calendar].
- `ownact` shell class (`mobile.js:44`) on `/leaves/apply`, `/workforce/new`, `/workforce/:id/edit`, and `/team/:id` when the actor can decide it.
- Document title: `${page title} | Blinto HRMS`; login: `Log in | Blinto HRMS`.
- Escape closes dialog/menus; focus trap in dialogs; `inert` on the shell while a dialog is open; body scroll locked (`app.js:48`, `106-115`).

### 6.3 Design system (WP1) — `apps/web/src/design/`

**CSS:** copy the four prototype files **verbatim** to `apps/web/src/styles/styles.css`, `charts.css`, `leave.css`, `tasky.css`; import them in that order from `main.tsx`. Load Inter 400/500/600/700 in `index.html` exactly like the prototype. Delete V1 `src/styles.css`, `@tailwindcss/vite` and `tailwindcss` from `apps/web`. Do not restyle; if a React structure needs a wrapper, it must not change computed styles. Tokens are the `:root` variables in `styles.css:2-11`.

**Components** (one file each, props mirror the prototype helper they replace):

| File                                                                                                                     | Mirrors                                                                       | Notes                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `icons.tsx`                                                                                                              | `icons.js`, `ic()`                                                            | path map copied verbatim; plus award trophy/medal (`award.js:3-6`)                                                                                                                                        |
| `button.tsx`                                                                                                             | `btn()` `ui.js:110`                                                           | `cls` variants: `pri`, `danger`, `sm`, `lg`; renders `<Link>` when `href`                                                                                                                                 |
| `chip.tsx`                                                                                                               | `chip()`, `CHIP` `ui.js:107-108`                                              | kinds ok/warn/bad/info/neutral                                                                                                                                                                            |
| `call.tsx`                                                                                                               | `call()` `ui.js:109`                                                          |                                                                                                                                                                                                           |
| `card.tsx`                                                                                                               | `card()` `ui.js:111`                                                          | header title + right slot + className                                                                                                                                                                     |
| `kpi.tsx`, `meter.tsx`, `pill.tsx`, `keys.tsx`                                                                           | `charts.js:41-45`, `leave.js:12`                                              | meter parts carry tooltip attributes                                                                                                                                                                      |
| `tooltip.tsx`                                                                                                            | `charts.js:90-103`                                                            | one global tooltip mounted in the shell                                                                                                                                                                   |
| `table.tsx`                                                                                                              | `table()` `ui.js:112` + `labelTables()` `mobile.js:3-16`                      | adds `data-label`, ARIA roles, `none` class on empty cells; `cardsOnPhone={false}` for `.workf`/`.astable`                                                                                                |
| `field.tsx`                                                                                                              | `field()` `ui.js:118-126`                                                     | label, "(optional)", help, `role=alert` error, unit box (`ui.js:115-116`)                                                                                                                                 |
| `select.tsx`                                                                                                             | `select.js`                                                                   | wraps a native select; listbox popup, keyboard, type-ahead, flip/shrink logic; `filter` variant (`fsel`, `selsm`)                                                                                         |
| `date-picker.tsx`                                                                                                        | `datepicker.js`                                                               | Monday-first grid, `min`, range highlight between sibling `from`/`to`, holiday names in aria-label (holidays via `lib/holidays.ts` `useHolidays()` → `GET /calendar/holidays`), "Select date" placeholder |
| `time-picker.tsx`                                                                                                        | `timepicker.js`                                                               | typed input + hour/minute/AM-PM columns, Now, Done; `parseTime` from `@repo/domain`; "Enter a time like 8:40 AM."                                                                                         |
| `radio.tsx`, `checkbox.tsx`, `segmented.tsx`, `utabs.tsx`, `breadcrumb.tsx`, `page-head.tsx`, `empty.tsx`, `datebox.tsx` | `.radio`, `.check`, `.seg`, `.utabs`, `.crumb`, `.head`, `.empty`, `.datebox` |                                                                                                                                                                                                           |
| `dialog.tsx`                                                                                                             | `dialog()` `ui.js:127`                                                        | `role=dialog`, close button, footer slot, `wide`, sub-title; bottom sheet on phones via CSS                                                                                                               |
| `confirm.tsx`                                                                                                            | `confirm` dialog `screens.js:153-156`                                         | `useConfirm({title,text,yes,cls})`                                                                                                                                                                        |
| `toast.tsx`                                                                                                              | `toast()` `ui.js:129`                                                         | single toast, 4 s, `role=status aria-live=polite`                                                                                                                                                         |
| `avatar.tsx`, `who.tsx`                                                                                                  | `av()`, `who()` `ui.js:105-106`                                               | photo from `/api/v1/files/:avatarFileId`, else initials (drop a leading "Md "; first letter of first and last word) with tint `p{hash(id) % 6}`; sizes xs/default/lg                                      |
| `month-grid.tsx`                                                                                                         | calendar grids `screens.js:66-85`, `charts.js:62-70`                          | Sunday-first, `off`/`out`/`today`/`hol`/`req` classes, cell render prop                                                                                                                                   |
| `phone-calendar.tsx`                                                                                                     | `phoneCal()` `mobile.js:18-25`                                                | dot grid + selected-day list                                                                                                                                                                              |
| `file-input.tsx`                                                                                                         | file fields in `leave.js:59-60`                                               | uploads immediately via `uploadFile()`; shows "Attached: {name}. Choose a file to replace it."; validates type/size client-side with the same messages as the server                                      |

Form fields integrate with react-hook-form through `Controller`; validation messages are the prototype strings (`ui.js:136-138`: "This field is required.", "Enter a valid email address.", "Enter a time like 8:40 AM.").

### 6.4 Responsive behaviour

Breakpoints are the prototype's: ≤ 1023 px sidebar becomes a drawer (`.navopen`, scrim); ≤ 767 px phone layout (tab bar, card tables, phone calendar, bottom-sheet dialogs, sticky action bars, `ponly`/`donly`, toast at the top); refinements at 1439/1279/560/480/400/374/360/340 px live in the copied CSS. Components render both desktop and phone variants where the prototype does (e.g. `phoneCal` + `.cal`) and let CSS choose; JS media queries are not used.

### 6.5 Data layer (WP1 provides, feature WPs use)

- `lib/api-client.ts` kept (`apiRequest`, `ApiError`, session-expired handler, `credentials: 'include'`); CSV download code removed; add `uploadFile(purpose, file, extra?)` (multipart) and `fileUrl(id)`.
- `lib/query-keys.ts`: roots `session`, `people`, `departments`, `attendance`, `leave`, `calendar`, `notifications`, `navCounts`. **Every mutation invalidates `notifications` and `navCounts` plus:** attendance mutations → `attendance`; leave mutations → `leave` and `calendar`; people/profile mutations → `people`, `departments`, `session`; calendar mutations → `calendar`.
- Each feature has `features/<x>/api.ts` exporting its `useQuery`/`useMutation` hooks; nothing else calls `apiRequest` directly.
- `features/auth/session-provider.tsx` (kept, adapted): exposes `useSession(): { user, today, orgTimezone }` and `useActor(): Actor`. `lib/clock.ts`: `useNowMinutes()` ticking every second in the org timezone (used by the clock card and greeting; `clock.js:2-22`); `useToday()`. The dashboard refetches today's data when the minute changes and no control is focused (`clock.js:17-18`).
- Client-side previews allowed with `@repo/domain`: office-time preview line, time arithmetic in the clock card, unit words. The leave form preview **calls `POST /leave/preview`** (debounced 250 ms) instead of recomputing locally, because it needs other people's data.

### 6.6 Delete from `apps/web` (WP0 deletes, WP1 rebuilds)

`src/features/*` except `features/auth/{session-provider.tsx, session-context.ts, google-sign-in-button.tsx, google-button-width.ts(+test), change-password-gate.tsx}`; `src/components/**`; `src/data/**`; `src/pages/**`; `src/assets/**`; `src/lib/{format,labels,lifecycle,use-export}.ts` (+tests); `src/app/{navigation.ts,require-role.tsx,app.test.tsx}`; `src/styles.css`. WP0 leaves `app.tsx` rendering a placeholder so `pnpm typecheck` stays green until WP1 lands.

---

## 7. Business rules

Every function below lives in `@repo/domain` (file named in brackets) unless marked _server_. "Port" means: copy the prototype logic and string templates literally, then apply the listed changes. Names: `Name(type)` = `Annual | Casual | Sick | Maternity | Paternity | Bereavement | Wedding | Leave without pay`; `typeLabel(type)` = `Leave without pay` for UNPAID, else `${Name(type)} leave` (D14). `period(type)` = `probation` | `internship`; `Period(type)` = `Probation` | `Internship`.

### 7.1 Time and days [`time.ts`, `format.ts`]

- `today` = `businessDate(tz)`; `nowMinutes` = minutes of `businessTime(tz)` (seconds dropped). An instant becomes `Minutes` by taking its wall-clock hour×60+minute in the org timezone (floor; seconds dropped).
- `isOff(d, holidays)` = Saturday/Sunday or an active holiday on `d` (`ui.js:10`). `workingDays(a, b)` = dates in [a, b] that are not off. `MONTH_DAYS(today)` = working days from the 1st of today's month to today (`charts.js:4`).
- Port verbatim: `addDays`, `daysBetween`, `eachDay` (cap 400), `fmt` (en-US, `timeZone:'UTC'` on `YYYY-MM-DDT00:00:00Z`), `md`, `wd`, `clock(m)`, `hm(m)`, `pad2`, `dayLabel`, `paidDays`, `range(r)` (`ui.js:4-23`, `charts.js:5-7`), `parseTime` (`timepicker.js:4-11`), `threeMonths` (`people.js:8`, keep JS `Date.UTC` overflow semantics), `MONTHS` names.
- `span(in, out, t)` = `out − in − max(0, min(out, t.breakEnd) − max(in, t.breakStart))`, floored at 0 (`charts.js:8`), using the office time of **that day**.

### 7.2 Office time [`attendance/office-time.ts`; server: `office-time.service.ts`]

- `officeTimeOn(d)` = version with the greatest `effectiveFrom ≤ d` (`time.js:5`). `current` = `officeTimeOn(today)`; `upcoming` = the version with `effectiveFrom > today`, if any.
- `shiftText(t)` = `Shift ${clock(start)} to ${clock(end)}. Late after ${clock(start + grace)}.` (`time.js:10`). Page headers of My Attendance and Team attendance show `shiftText(current)`.
- `fullDay(t)` = `end − start − max(0, min(end, breakEnd) − max(start, breakStart))` using `t`'s own break.
- Form (`time.js:21-31`): cards "Office time" (Office starts, Office ends), "Grace period" (Grace period in minutes, Latest allowed arrival, Allowed late arrivals each month, live preview call), "Start date" (New times start on; min today; default `upcoming.effectiveFrom` or today). Fields prefill from `upcoming ?? current`. Button "Save office time". Banner when `upcoming` exists: `New times start on ${fmt(up.from)}. Until then: ${shiftText(current)}` + "Remove change".
- Preview line (`time.js:38-43`), port verbatim: "Fill in every field to see the result." / the latest-arrival warning / `On time until … A full day is ${hm(max(0, fullDay(t)))} of work.`
- Validation in this order, first failure wins, messages verbatim (`time.js:47-52`): end ≤ start → "Office must end after it starts." (field end); grace not whole 0–120 → "Enter a whole number from 0 to 120."; latest < start+grace → `Use ${clock(start+grace)} or later.`; latest ≥ end → "Use a time before office ends."; limit not whole 0–31 → "Enter a whole number from 0 to 31."; startsOn < today → "Choose today or a later date.". Server repeats the same checks (400 with `details`).
- Diff base (`time.js:53`): `base = (startsOn > today && !upcoming) ? current : (upcoming ?? current)`. If no field differs and `startsOn` equals `upcoming?.effectiveFrom ?? today` → toast "Nothing has changed"; if no field differs and no upcoming → "Nothing has changed".
- Confirm (`time.js:57-60`): title "Save office time?", yes "Save", text `${diff lines "Label: before to after" joined ". "}${diff ? '. ' : ''}${startsOn === today ? 'Starts today, also for people who have already clocked in today.' : `Starts on ${fmt(startsOn)}.`} Past days do not change.`
- Apply (server, one transaction, `JOB_LOCK.OFFICE_TIME`): delete versions with `effective_from > today` or `= startsOn` (log lines cascade); insert the new version with break copied from `current`; insert one `office_time_changes` row per changed field (before from `base`, after new, via `timeShow`, `time.js:18`). Toast `Office time saved` (starts today) or `Office time starts on ${fmt(startsOn)}`.
- Remove change: confirm "Remove the new office time?" / `Office time stays as it is now. ${shiftText(current)}` / yes "Remove change"; delete versions with `effective_from > today`; toast "New office time removed" (`app.js:92`).

### 7.3 Clock in / out [server: `clock.service.ts`; web clock card `clock.js:24-35`]

- Clock in allowed when: the user is active, has no record with a clock-in today, and is not on approved **full-day** leave today. Any hour, any day; server time. Otherwise 409 `ALREADY_CLOCKED_IN` "You have already clocked in today." / `ON_LEAVE_TODAY` "You are on leave today.".
- Clock out allowed when today's record has a clock-in and no clock-out; `UPDATE … WHERE last_clock_out_at IS NULL` (409 `ALREADY_CLOCKED_OUT` otherwise). No clocking in again after clocking out.
- Clock card (port `clock.js:24-35`): heading "Today's status"; chip `On leave` / `Not clocked in` / `Clocked out at ${out}` / `Clocked in` (ok); live clock `h:mm` + `:ss` + AM/PM; sub line `Working hours ${hm(worked)}` (+ " Correct time" link when a correction is allowed and the day is not late) or `Shift ${clock(start)} to ${clock(end)}`; button "Clock in"/"Clock out" hidden when on leave or clocked out; late banner/correction status per `clock.js:27-30` with D12 (`Arrival after ${clock(latest)}. ${finalBy(me)} reviews it.`).
- Toasts: in → `Clocked in late at ${clock(in)}${canCorrect(today) ? '. You can request a correction.' : ''}` when status is warn/bad, else `Clocked in at ${clock(in)}`; out → confirm title "Clock out?", text `Your day ends at ${clock(now)}.${canCorrect(today) ? ' To change it, request a correction.' : ''}`, yes "Clock out", toast `Clocked out at ${clock(out)}`.

### 7.4 Day record [`attendance/day-record.ts`] — port of `charts.js:14-36` without demo seeding

Input per person p and working day d: `joinedOn`, `officeTime = officeTimeOn(d)`, approved leave covering d (full-day or `half`), the record (`in`, `out` as Minutes; approved TIME corrections have already been written into the record), the exception for (p, d), `today`, `nowMinutes`.

1. `d < joinedOn` → `{status:'none', result:'NOT_EMPLOYED'}`.
2. Approved full-day leave (any type) covering d → `{status:'leave', result:'ON_LEAVE'}`.
3. No clock-in → `{status:'none', result:'NOT_CLOCKED_IN'}` (today and past alike).
4. `live = d === today && out === null`; `worked = live ? span(in, nowMinutes) : out === null ? null : span(in, out)`.
5. Approved half-day leave (AM or PM) on d → `{status:'ok', result:'HALF_DAY_LEAVE'}` (actual times are shown).
6. Else `arrival(in, t)` (`ui.js:28-34`): `in ≤ start` → ok/ON_TIME; `in ≤ start+grace` → ok/GRACE; `in ≤ latest` → warn/LATE_ALLOWANCE; else bad/LATE_REVIEW. **Arriving after the grace time counts as late.**
7. Exception overlay (`charts.js:14-18`): if an exception exists and the base record is excusable — `status ∈ {warn,bad}` or (`status === 'none'`, result ≠ NOT_EMPLOYED, `d < today`) — then `{status:'ok', result:'EXCEPTION'}` with the exception note.
8. Late numbering (§7.5) runs on the overlaid records; then if `lateNo > limit` and `status === 'warn'`, `result = 'LATE'` (plain "Late", `attendance.js:21`).

Labels and chip kinds (`dayChip`, `attendance.js:22`): ON_TIME "On time"(ok), GRACE "Grace time"(info), LATE_ALLOWANCE "Late, allowance used"(warn), LATE_REVIEW "Late, HR review"(bad), LATE "Late"(warn), ON_LEAVE "On leave"(neutral), HALF_DAY_LEAVE "Half day leave"(ok), EXCEPTION "Exception"(info), NOT_CLOCKED_IN "Not clocked in"(neutral), NOT_EMPLOYED "Not employed yet"(neutral). `isLate(s)` = warn or bad. Hero tile chip (`home.js:62`): late → "Late", else the label; GRACE → info.

Table cells (`attendance.js:83`, `117`): Clock in `clock(in)` or "None"; Clock out "Working" when live, `clock(out)` or "None"; Worked `hm(worked)` + " so far" when live, empty when null.

### 7.5 Late steps and follow-ups [`attendance/late.ts`]

- For a late day d of p: `n` = number of working days from the 1st of d's month to d with `isLate`. `L` = `officeTimeOn(d).monthlyLateLimit`. Step: if `n ≤ L`: warn → "Allowance used", bad → `After ${clock(officeTimeOn(d).latestArrival)}, HR review` (D12); else `LATE_STEPS[min(n − L − 1, 3)]` = "Reminder sent" / "Coaching notice to employee, lead and HR" / "Formal warning, waiting for HR review" / "HR and manager review" (`attendance.js:64-70`). Shown as `Late #${n}: ${step}` under the result chip. Labels only; nothing is sent.
- Follow-ups card (`attendance.js:72-75`): people in scope with this-month late count > L (L of today); columns Employee, Late this month, Current step (step of their last late day); chip bad when `count − L ≥ 3`, else warn; sorted by count desc; empty "Nobody is past the late allowance this month"; footer `From the ${ordinal(L + 1)} late arrival in a month: reminder, coaching notice, formal warning, then HR and manager review.` (ordinal: 1st/2nd/3rd/Nth; equals the prototype text when L = 2).

### 7.6 Scores and awards

**7.6.1 Attendance score** (dashboard card, `home.js:42-46`): over `MONTH_DAYS`, drop days with status `leave`, result NOT_EMPLOYED, or (d = today and no clock-in); `ok`, `late` (warn+bad), `none` = rest; score = `round(ok/scored × 100)`, **100 when scored = 0**. Parts On time (c-blue) / Late (c-warn) / No record (c-bad, only when > 0). Link "View attendance".

**7.6.2 My Attendance KPIs** (`attendance.js:33-36`): "On time this month" = `round(ok/daysWithIn × 100)%` over MONTH_DAYS days that have a clock-in ("No data" when none) with meter; "Average full day" = mean worked of days with clock-in, not live, not HALF_DAY_LEAVE (`hm`, 0h 0m when none); "Late allowances" = `lt > L ? `${lt} late days` : `${lt} of ${L} used``; "Corrections waiting" (own PENDING corrections; hidden for the owner).

**7.6.3 Member overview** (`attendance.js:48-56`) for a chosen month: Attendance score (as 7.6.1 over the month's days, "No data" when none), Late days, Leave taken (`dayLabel`, approved leave working days inside the month; half = 0.5), Award: owner → "None"; current month → live award, note "On track, month not over" when not None, label "Award this month"; past month → stored `monthly_awards` if present, else computed live; label "Award". Display names "Perfect Attendant" / "Time Champion" / "None".

**7.6.4 Award (D3)** [`attendance/award.ts`], port of `award.js:9-17` with renamed outcomes:

- Inputs: the month's working days up to today (`MONTH_DAYS`) for the live view, or all working days of the month for closing; `L` = limit of `officeTimeOn(today)` (closing: of the month's last day).
- `late` = count isLate; `over` = any bad; `gap` = any day `< today` with status none and result ≠ NOT_EMPLOYED (closing: any such day in the month).
- `award = (over || gap || late > L) ? 'NONE' : late === 0 ? 'PERFECT_ATTENDANT' : 'TIME_CHAMPION'`.
- `fixable` = any bad day that `canCorrect`; `left` = working days from today to month end, excluding today if clocked in and days on approved full-day leave; `done` = days with a clock-in.
- Card (`award.js:18-33`), title `${Month} attendance award`; header chip `Last month: ${name ?? 'No award'}` (previous month: stored, else computed live). No preview cycling. Text by outcome — the prototype's Time Champion text now belongs to **Perfect Attendant** and its Perfect Attendant text to **Time Champion**:
  - PERFECT_ATTENDANT: `left ? `No late arrivals this month. Arrive by ${clock(onTimeBy)} for the next ${n} to win.` : 'No late arrivals this month. Well done.'`
  - TIME_CHAMPION: `award.js:23` verbatim.
  - NONE: `award.js:24-25` verbatim (with `latestBy` = `clock(latestArrival)`).
  - Heading `${left ? 'You are on track for' : 'You won'} ${Name}` or "No award this month"; meter `${done} of ${done + left} working days completed`.
  - Tiles: `tile('Perfect Attendant', 'No late arrivals')` with the **trophy** icon, `tile('Time Champion', L ? `Up to ${L} allowed late ${L === 1 ? 'arrival' : 'arrivals'}` : 'No late arrivals are allowed now')` with the **medal** icon. Tile chip: own award → "On track" (left > 0) / "Won"; the Time Champion tile shows no chip when the award is Perfect Attendant; otherwise "Missed". NONE shows only the miss tile (`award.js:31`).
- Owner: no card, no stored award.

### 7.7 Corrections and exceptions [`attendance/corrections.ts`; server `corrections.service.ts`, `exceptions.service.ts`]

- `FIX_DAYS(today)` = the latest **2** working days counting back from today (today included when it is a working day) (D2).
- `canCorrect(p, d)` (`attendance.js:18`): `hasCorrections(p)`; day record not `leave`, not NOT_EMPLOYED, not HALF_DAY_LEAVE; **no correction exists for (p, d) in any status**; `d ∈ FIX_DAYS`.
- Request dialog (`attendance.js:134-139`): info `Recorded for ${wd(d)}: ${in ? `${clock(in)} to ${live ? 'now' : clock(out)}` : 'no clock in'}.`; checkbox "Request an exception instead of a time change"; time mode: "Correct clock in" (required), "Correct clock out" (required unless the day is live or is today); exception mode: help text verbatim + Evidence (optional file); Reason (required, placeholder `What happened, and how ${finalBy(me)} can confirm it`); button `Send to ${finalBy(me)}`; sub `You can send one request. ${finalBy(me)} makes the final decision.`
- Validation (`attendance.js:155-163`): not eligible → toast "You have already requested a correction for this day" (exists) or "Corrections can only be requested for the latest 2 working days"; out ≤ in → "Clock out must be after clock in." (field out); d = today and in or out > now → "Use a time that has already passed.". Reason ≤ 500 chars.
- Create: snapshot `recorded_in_at/out_at`; toasts `Correction sent to ${finalBy}` / `Exception request sent to ${finalBy}`.
- Review (`canReviewCorrection`): table row `attendance.js:110` (Recorded `in to out|none`; Requested `Exception` + evidence name, or `in to out|now`; action Reject/Approve or chip `Waiting for ${finalBy(requester)}`). Approve dialog: title `Approve correction?`/`Approve exception?`; checkbox "Mark as exception instead. Keep the recorded time and count the day as on time." only when kind TIME and the day is excusable; Note optional. Reject: Reason required ("Explain why. The employee will see this.").
- Approve TIME: upsert the record — `first_clock_in_at = instantAt(d, requestedIn)`, `last_clock_out_at = requestedOut ? instantAt(d, requestedOut) : (keep existing out)`; sources = `CORRECTION`. Approve EXCEPTION, or TIME with "as exception": insert `attendance_exceptions` (`reason = request reason + (note ? ' ' + note : '')`, evidence = request evidence, `created_by` = reviewer, `correction_id`); record unchanged; `approved_as_exception = true` for the TIME case. Toasts: "Attendance corrected" / "Exception approved" / "Correction rejected" / "Exception rejected".
- History "Correction" column (`attendance.js:82`): chips "Correction pending"(warn) / "Corrected"(info) / "Correction rejected"(bad, with the reason below) or the Exception variants; "Request correction" link when `canCorrect`. Footer: `${n} working days. ${onTime} on time, ${late} late, ${leave} on leave.` + (own, current month) ` You can request a correction for the latest 2 working days.`
- Direct exception (`attendance.js:142-146`, `canMarkAttendanceException`, no date window): dialog verbatim; on success toast "Marked as exception". Note visibility per `canSeeExceptionNote`: `Allowed by ${name}${evidence ? ` (${fileName})` : ''}: ${reason}` else "Allowed by HR.".

### 7.8 Leave day counting [`leave/days.ts`]

- `reqDays(r)` = `half ? (isOff(from) ? 0 : 0.5) : workingDays(from, to).length` (`ui.js:12-13`). Applies to every type (Maternity included).
- `notCounted(r)` port `ui.js:15-20`. Only CASUAL can be a half day (`leave.js:2-3`); trial staff may pick Full day / First half / Second half.
- A request belongs to the leave year of its `from` date (`leave_year`).

### 7.9 Balances [`leave/balance.ts`; server `balances.service.ts`] — port of `ui.js:35-47` with D4/D5

- **Trial staff** (PROBATION/INTERN): one row CASUAL; `total = rules.trial[type]`; requests counted = own CASUAL requests with `from ≥ employment_type_since` (`ui.js:38`). No `leave_year_balances` involvement.
- **Full time**, year Y (= today's year on screens; = the request's year in checks): rows ANNUAL, CASUAL, SICK.
  - `opening` = `leave_year_balances(user, Y, type)` if present.
  - `total = (opening?.entitled_days ?? rules.entitlement[type]) + (opening?.carried_days ?? 0)` — for ANNUAL in Y ≥ 2027 the ROLLOVER row supplies `carried_days` with `entitled_days = null`.
  - requests counted = own requests of that type with `from` in Y.
- `used = (opening?.opening_used_days ?? 0) + Σ reqDays(APPROVED with from ≤ today)`; `booked = Σ reqDays(APPROVED with from > today)`; `pending = Σ reqDays(PENDING_MANAGER | PENDING_FINAL)`; `left = total − used − booked`; `over = max(0, −left)`; `left = max(0, left)`.
- Display (`leave.js:16-19`): `${typeLabel}` row, "N days left" or "N days over", bar, `${used + booked} of ${total} taken`, "N days pending". KPIs (`leave.js:21-26`): Leave score, Days left `${Σleft} of ${Σtotal}`, Days taken `Σ(used+booked)`, Requests waiting (own pending count). Hero tile `left/total` sums (`home.js:61`).
- Other types (Maternity, Paternity, Bereavement, Wedding, Leave without pay) have no balance and no limit (DECISIONS Round 2: "decided later").

### 7.10 Carry-forward rollover [`leave/balance.ts` `carryOf`; server `rollover.service.ts`]

`carryOf(user, Y)` = `min(60, max(0, rawLeft(ANNUAL, Y)))` where `rawLeft = total − used − booked` computed for year Y with **all** APPROVED requests of Y counted (no `today` split). Only for users who are FULL_TIME at rollover time; others get no row (0). The first rollover (2026 → 2027) uses the 2026 V1_OPENING rows, so 2027 carries each person's remaining 2026 Annual leave, capped at 60. CASUAL and SICK never carry. The job (§5.5) inserts missing rows; the decision hook recomputes a row when a previous-year request is decided later.

### 7.11 Leave requests: submission and state machine [`leave/status.ts`, `leave/auto-approval.ts`; server `requests.service.ts`, `decisions.service.ts`]

**Form** (`leave.js:50-62`). Full time: Leave type select (`TYPES` + "Half day (casual)" after Casual, placeholder "Select leave type"), Urgency radios Regular/Emergency; trial: Leave type read-only "Casual", "Why you need leave" Emergency/Sickness, "Day length" Full day/First half/Second half. "Which half" segmented (First half/Second half) for "Half day (casual)". Start/End date (End disabled and equal to Start for a half day; End min = Start; changing Start past End moves End). Live preview block. Reason / description (required, ≤ 200, placeholder verbatim), Handover (optional), Attachment (optional file), Medical certificate (shown when `needsCertificate`; help "Only authorized HR staff can open it."). Buttons "Save as draft", "Submit request". Header right: "Draft saved" chip + "Discard" when a draft exists, and "Leave policy" link (`?d=policy`).

**Draft**: one per user, saved as typed with no validation (app.js:75; blank type/dates are stored as placeholders listed in `final_note`, unused while DRAFT). "Save as draft" → `PUT /leave/draft`, toast "Draft saved"; "Discard" → `DELETE`, toast "Draft discarded". The form loads the draft on open.

**Submit**: client validation (`app.js:152-158`): end ≥ start ("End date must be on or after the start date." on `to`); `reqDays > 0` unless MATERNITY ("These dates are all weekends or public holidays." on `from`); attachment image/PDF ≤ 5 MB ("Attach an image or a PDF." / "The file is larger than 5 MB."). Then open `?d=summary` (Leave summary dialog, `leave.js:146-153`: type, range + urgency, total, Days breakdown (first 12 + `${k} more working days`), not-counted line or "All selected days are working days.", Reason/Handover/Medical certificate/Attachment sections with "Edit", checks; buttons Cancel / Back and edit / **Apply**). Apply → `POST /leave/requests`; the server re-validates everything and:

- `days = reqDays`, `leave_year = year(from)`, `applied_on = today`;
- if `noApproval` (below) → `APPROVED`, `auto_approved = true`, `final_at = now`, `rules_version_id = current`; toast "Sick leave recorded. No approval needed.";
- else `status = firstStatus(requester, leadOfDept)` (§3.2); toast `Request sent to ${sentTo}` (lead's full name for PENDING_MANAGER, else `finalBy(requester)`);
- deletes the draft; navigates to `/leaves`.
  Submission takes `pg_advisory_xact_lock(hashtext(user_id))` so balance/overlap checks are consistent.

**noApproval** (port `ui.js:67-76`): eligible type (`trial ? CASUAL+SICKNESS : SICK`); `0 < n ≤ sickFree`; `balance[type].left − pending ≥ n`; no day of the request already covered by another of the user's sick requests (`isSick = SICK or CASUAL+SICKNESS`, status not REJECTED/WITHDRAWN/DRAFT); `n + run(back) + run(forward) ≤ sickFree`, where runs step over off days through adjacent sick days (cap 60). Since migration `SickLeaveNeedsApproval` the live rules have `sickFree = 0`, so all sick leave needs approval unless HR raises it.

**Statuses and transitions:**

| From                  | Action                            | Who (§3.2) | To / effects                                                                                          | Toast                                         |
| --------------------- | --------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| —                     | submit (auto)                     | system     | APPROVED, auto                                                                                        | "Sick leave recorded. No approval needed."    |
| —                     | submit                            | requester  | PENDING_MANAGER or PENDING_FINAL                                                                      | `Request sent to ${sentTo}`                   |
| PENDING_MANAGER       | approve                           | lead       | PENDING_FINAL; `manager_*` = APPROVED, note or "Approved by the line manager."                        | `Approved and sent to ${finalBy(requester)}`  |
| PENDING_MANAGER       | reject (reason)                   | lead       | REJECTED; `manager_decision = REJECTED`, `manager_note = reason`; `rules_version_id = current`        | "Leave rejected"                              |
| PENDING_FINAL         | approve (note / exception reason) | above      | APPROVED; `final_*`; `rules_version_id = current`                                                     | "Leave approved"                              |
| PENDING_FINAL         | reject (reason)                   | above      | REJECTED; `final_*`; `rules_version_id = current`                                                     | "Leave rejected"                              |
| PENDING_*             | withdraw (confirm)                | requester  | WITHDRAWN, `withdrawn_at`                                                                             | "Request withdrawn"                           |
| REJECTED, review null | ask for review                    | requester  | `review_state = REQUESTED`                                                                            | `Review requested from ${finalBy(requester)}` |
| REJECTED + REQUESTED  | keep rejected                     | above      | `review_state = KEPT`                                                                                 | "Decision kept, review closed"                |
| REJECTED + REQUESTED  | reopen                            | above      | PENDING_FINAL, `review_state = REOPENED`, `final_*` cleared (previous decision kept in the audit log) | "Request reopened for a decision"             |
| lead replaced         | —                                 | system     | the new lead's own PENDING_MANAGER → PENDING_FINAL                                                    | —                                             |

APPROVED, WITHDRAWN and auto-approved requests never change again (no cancellation). Every transition is a conditional `UPDATE … WHERE status = <from>`; 0 rows → 409 `LEAVE_STATE_CHANGED` "This request has changed. Refresh and try again.".

`statusText` (`screens.js:14`): DRAFT "Draft", PENDING_MANAGER "Pending manager", PENDING_FINAL `Pending ${finalBy(requester)} approval`, APPROVED "Approved", REJECTED "Rejected", WITHDRAWN "Withdrawn"; chip warn for pending, ok approved, bad rejected, neutral otherwise.

Approve dialog (`screens.js:148-152`): `${name}, ${typeLabel}, ${range}, ${dayLabel(days)}.`; call bad `Team calendar checked now: ${names} already approved on these dates.` or ok "Team calendar checked now: no approved overlap."; for the manager step info `After you approve, ${finalBy} makes the final decision.`; field "Exception reason" (required, help `${c} policy ${c === 1 ? 'check needs' : 'checks need'} a recorded reason.`) when non-info checks exist, else "Note" (optional). The detail page note ("Add a note (optional)", placeholder "Add context for the employee") pre-fills the dialog field (client state). Reject dialog (`screens.js:144-147`) verbatim. Withdraw confirm: "Withdraw leave request?" / "It leaves the approval queue and no balance is deducted." / "Withdraw request".

**Queue page** (`leave.js:84-92`): lead without `canManage` → title "Team leave requests", subtitle "Approve or reject requests from your team. HR makes the final decision.", pills Team members / On leave today (team) / Waiting for you / Waiting for HR (team PENDING_FINAL); `canManage` → title "Leave management" + tabs Requests | Leave rules, pills Total employees (staff today) / On leave today / Waiting for line manager (all PENDING_MANAGER) / Waiting for you (PENDING_FINAL I can decide). Table columns, chips, "Review"(pri)/"View" buttons, filters (status options: Pending manager, Pending HR approval, [canManage: Pending Admin approval, Pending Owner approval], Approved, Rejected; Employee) and footer `Showing ${n} of ${m} requests` verbatim; Team leave calendar below (`charts.js:62-71`, `GET /leave/team-calendar`) with month navigation, chips per person (approved/pending/this request), holidays and weekends shaded, "+N more" (`N more`) after 3.

**My Leave page** (`leave.js:71-83`): KPIs, Leave balances card, Request new leave form, history card "My leave history" (or `${name}, leave history` with the person's balance rows when another person is picked); filters Employee picker (only when `GET /people/reports` is non-empty; "My leave" + people), status (`Pending manager`, `Pending ${finalBy(p)} approval`, Approved, Rejected, Withdrawn), leave type (when the person has more than one type available), year (when more than one), search (type + reason + range); footer `Showing ${n} of ${m} requests`; empty "No matching requests" / "No leave requests yet". Phone: `/leaves` hides the form; `/leaves/apply` shows only the form with breadcrumb "My Leave > Apply", title "Apply for leave" and sticky Save draft / Submit bar.

Leave history Note column (`leave.js:76`): own → REJECTED: decision text (manager note if rejected by the manager, else final note) + review chip ("Review requested" info / "Review closed, still rejected") or "Ask for review" link; pending → "Withdraw request" link; auto → "No approval needed"; else final note. Others' → decided: "No approval needed" or decision text.

Request detail approvals (`leave.js:113-122`), with one change: the "Line manager" step is shown only when `manager_decision` is set or the status is PENDING_MANAGER (migrated V1 requests never had a manager step and must not claim one). Chips: manager — Rejected(bad) / Waiting for approval(warn) / Approved(ok); final — Not needed (rejected by manager) / After line manager / Waiting for approval(warn) / statusText. Final step without a decider shows the placeholder avatar (`HR`, `A`, `O`) and `${finalBy} approver`. Notes: `${manager name}: ${manager_note}` line after a manager approval; "Line manager note" + quote when the manager rejected; "Approver note" + quote for `final_note`. Info line when the actor cannot decide (`leave.js:124`) verbatim.

### 7.12 Checks, policy breaks and leave score [`leave/checks.ts`, `leave/breaks.ts`, `leave/score.ts`]

Requests considered "existing" exclude DRAFT everywhere. `trial(p, date)` = the employment period containing `date` (§1.4). Year totals for full-time use §7.9 `total`/`used` of that year.

**`checks(r)`** — warnings shown to applicant and approvers, never blocking — port `ui.js:82-101` exactly, with: `RULES` → the current rules; `r.type` text → `Name(type)`; balance year = `year(from)`; overlap uses same-department **active** colleagues; the approved-overlap text uses the "already has approved leave… Approval needs a recorded exception." wording when the request exists (has an id) and `LEAVE_OVERLAP_MESSAGE` for previews. Order of output is the prototype's.

**`leaveCheck(d)`** (form preview) — port `leave.js:32-47` exactly into `LeavePreview` (`strip`, `holidaysNote`, `calls`).

**`policyBreaks(r)`** — scored breaks, judged with `ru = rules snapshot` (`rules_version_id`) or current rules for undecided requests, and only against "before" requests (same person and type, not REJECTED/WITHDRAWN/DRAFT, `applied_on` earlier, ties by `created_at`) — port `home.js:22-36` exactly, with: trial period lookup over the person's periods (§1.4); certificate check = `certificate_file_id IS NULL`; the yearly-balance line uses `total` of §7.9 for `year(from)` and `used = opening_used_days + Σ days of before-requests in that year`. Team overlap is not a break.

**Leave score** (`home.js:38-41`): requests of the person with status ∉ {WITHDRAWN, DRAFT} and `applied_on` in the year; `broke` = those with breaks and `excused_at IS NULL`; `score = total ? round(good/total × 100) : null`. Shown as `${score}%`/"No data" (My Leave KPI) and `score`/"N/A" (dashboard card, note "No leave requests this year.").

**Policy cell** (`leave.js:64-70`): withdrawn → empty; no breaks → "Followed policy"(info); excused → "Exception"(info) + breaks + note (§7.7 visibility rule); else "Did not follow"(warn) + breaks + "Mark as exception" link (`?d=excuse&id=`) when `canExcuseLeave`. Excuse dialog verbatim (`leave.js:132-135`); toast "Marked as exception".

### 7.13 People: members, employment, leads [server `people.service.ts`, `departments.service.ts`]

- Team members page (`people.js:22-31`): pills Total (all listed) / Full time / Probation / Intern (types excluding the owner); table Employee (who), Department, Line manager (lead name or "None"), Employment (chip "Owner" for the owner, else type chip ok/warn/info + `Ends|Ended ${fmt(trialEndsOn)}`), Joined (`Starts ` prefix if in the future), Edit (`canEdit`); whole row links to `/workforce/:id`; filters: search (name + job title), Department, Employment type; footer `Showing ${n} of ${total} team members`. Labels: "Full time", "Probation", "Intern".
- Department leads card (`people.js:45-48`): rows for every active department: Department, Lead (who, or "None"), Team members (count), action "Change lead" when `canAssignLeads` and candidates exist, else "No other full time member"; right header "Assigned by Admin or the Owner" for non-assigners.
- Lead candidates: active, non-system staff of that department, FULL_TIME, not the current lead, `joined_on ≤ today`, not leading another department.
- Change lead dialog (`people.js:49-53`) verbatim; on save: set `lead_user_id`, insert `department_lead_changes`, move the new lead's own PENDING_MANAGER requests to PENDING_FINAL, audit; toast `${name} now leads ${department}`.
- Add/edit form (`people.js:61-115`) verbatim, with: Employee ID is not a field (auto-generated); email uniqueness is case-insensitive across all users ("Another team member uses this email."); department options = active departments; the Department field is disabled for a lead with help `Leads ${dept}. ${canAssignLeads ? 'Assign' : 'Admin or the Owner must assign'} a new lead before changing the department.`; "Line manager: X" live text; Employment card hidden for the owner; locked (`employmentLocked`) shows `You can't change your own employment. ${finalBy(me)} can change it.`; help `typeHelp` (`people.js:13`) uses current rules (2027+ values — the text describes the rule, not the 2026 opening); "Last changed by X on D: A to B."; new-member defaults Probation, joined today, ends `threeMonths(today)`; end date required unless Full time and must be after joining ("End date must be after the joining date."); toasts "Changes saved" / `${name} added to the team`.
- Employment change (type differs, not locked): insert `employment_type_changes` (`previous_since = old since`, `previous_ends_on = old type ≠ FULL_TIME ? today − 1 : null`), set `employment_type_since = today`, `trial_ends_on` from the form (null for FULL_TIME). Changing only dates updates them without history. Joining date edits are allowed only when not locked.
- Member detail (`people.js:33-44`): breadcrumb, avatar, name, job title, month/year picks; facts Department, Line manager, Employment ("Owner" for the owner), Joined; overview (§7.6.3); "Leave in {Month}" table (non-withdrawn, non-draft requests overlapping the month; columns Leave type, Date, Duration, Status); attendance history (bare, with Mark-as-exception links).
- Profile (`screens.js:95-102`) with D6/D8: photo + "Change photo" (PNG/JPEG ≥ 400×400, help "Min 400 x 400 px, PNG or JPEG."), Full name (required), Email (read-only), Phone (optional, placeholder `+880 1XXX XXXXXX`), Role field = job title ("Managed by HR."), Department ("Managed by HR."), Employment type (hidden for the owner; help trial note + "Managed by HR and Admin."); "Save changes" → toast "Profile saved"; Change password card (Current, New with D6 help, Confirm; "Passwords do not match."; wrong current → "Current password is incorrect." on `cur`); toast "Password updated".

### 7.14 Notifications [server `notifications.service.ts`] — port `topbar.js:4-24` + D11

Computed on every `GET /notifications` for the caller (active staff only; former members and system accounts never appear as subjects). Keys are deterministic; `read` = key present in `notification_reads`. "Recent" = last 30 days. Order = the order below.

| Key                                            | Kind   | When shown                                                                                        | Title / text / when / href / CTA                                                                                                                                                                                   |
| ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `clock:{today}`                                | action | today is a working day, I have no clock-in and am not on full-day leave                           | "You have not clocked in" / `Clock in by ${clock(start)} to be on time.` / "Today" / `/dashboard` / "Go to dashboard"                                                                                              |
| `q:{requestId}`                                | action | PENDING_MANAGER requests I can decide                                                             | "Team leave needs your approval" / `${firstName}, ${Name} leave, ${range}` / `fmt(applied)` / `/team/:id` / "Review"                                                                                               |
| `p:{requestId}`                                | action | PENDING_FINAL requests I can decide                                                               | "Leave approval needed" / same / same / same / "Review"                                                                                                                                                            |
| `v:{requestId}`                                | action | review requested and `above`                                                                      | "Review requested" / `${firstName} asked for a review of a rejected request.` / "Today" / `/team/:id` / "Review"                                                                                                   |
| `c:{correctionId}`                             | action | corrections I can review                                                                          | "Attendance correction" / `${firstName}, ${wd(date)}, ${clock(in)} to ${out ? clock(out) : 'now'}` (exception: `${firstName}, ${wd(date)}, Exception`) / `fmt(applied)` / `/team-attendance` / "Open"              |
| `e:{userId}:{trialEndsOn}`                     | action | `canManage`, trial ends within 14 days or ended (`people.js:10`), `above`                         | `${Period} decision needed` / `${name}, ${ended\|ends} ${fmt(ends)}` / "Today" / `/workforce/:id/edit` / "Decide"                                                                                                  |
| `s:{requestId}`                                | info   | auto-approved, `to ≥ today`, not mine, requester below me or in my team                           | `${firstName} is on sick leave` / `${range}. No approval needed.` / `fmt(applied)` / `/team/:id`                                                                                                                   |
| `m:{requestId}:{status}`                       | info   | my non-draft, non-withdrawn requests updated recently                                             | PENDING_MANAGER "Leave request sent to your line manager"; PENDING_FINAL `Leave request waiting for ${finalBy(me)}`; else `Leave request ${status lower}` / `${Name} leave, ${range}` / `fmt(applied)` / `/leaves` |
| `cr:{correctionId}`                            | info   | my corrections decided recently                                                                   | `Attendance correction ${approved\|rejected}` / `wd(date)` / `fmt(applied)` / `/attendance`                                                                                                                        |
| `rules:{version}`                              | info   | `canApplyLeave`, a rule version created recently with a change for my employment type or everyone | "Leave rules updated" / first two lines (`Good to know notes changed` or `${rule}, ${before} to ${after}`) joined ". " / `fmt(on)` / `/leaves`                                                                     |
| `time:{changeId}`                              | info   | an office-time version created recently                                                           | "Office time updated" / `${shiftText(version)} ${starts > today ? 'Starts' : 'Started'} ${fmt(starts)}.` / `fmt(on)` / `/attendance`                                                                               |
| `lead:{changeId}`                              | info   | I became a lead recently                                                                          | `You now lead ${dept}` / `Assigned by ${by ?? 'System'}. Team leave requests come to you first.` / `fmt(on)` / `/dashboard`                                                                                        |
| `emp:{changeId}`                               | info   | my employment type changed recently                                                               | `You are now ${a full time employee\|an intern\|on probation}` / `Changed by ${by}. Your leave balance is updated.` / `fmt(on)` / `/leaves`                                                                        |
| `ev:{eventId}`                                 | info   | events starting today .. today+4 visible to me                                                    | `${title}` / `${wd(start)}, ${timeText}` / "Upcoming" / `/calendar?d=details&id=`                                                                                                                                  |
| `in:{userId}:{today}` / `out:{userId}:{today}` | info   | every other active staff member who clocked in / out today (D11, no time)                         | `${fullName} clocked in` / `${fullName} clocked out`; text = department name; "Today"; `/dashboard`                                                                                                                |

`firstName` = first word of the full name after dropping a leading "Md " (`topbar.js:5`, `ui.js:105`). Panel (`topbar.js:26-29`): title "Notifications", "Mark all as read" (sends all current keys), tabs All / Action (count badge) / Information, empty "No notifications". Clicking an item marks it read.

Nav counts (`app.js:31`): `team` = lead (non-manage): PENDING_MANAGER I can decide; `canManage`: PENDING_FINAL I can decide + review requests for me + PENDING_MANAGER I can decide (when also a lead). `teamattendance` = `canManage`: corrections I can review; else 0.

### 7.15 Leave rules editing [`leave/rules.ts`; server `rules.service.ts`] — port `rules.js`

- `RULE_FIELDS` port with keys: `ftANNUAL, ftCASUAL, ftSICK` (group "Full time", labels "Annual leave"/"Casual leave"/"Sick leave", step 0.5, type FULL_TIME), `trPROBATION, trINTERN` (groups "Probation"/"Intern", label "Paid leave days", step 0.5), `sickFree` ("Days in a row without approval"), `sickCert` ("Medical certificate needed from") (group "Sick leave", step 1, everyone), `nAnnual`, `nCasual` (FULL_TIME), `nWedding` (everyone), `mAnnual` (FULL_TIME), `mMonth` (step 0.5, FULL_TIME), `mRow` (everyone) in group "Limits" with the prototype labels. `ruleName` (`rules.js:16`).
- Page (`rules.js:38-48`) verbatim: header "Leave management" + tabs Requests | Leave rules; group cards with people counts (`1 person` / `N people`, owner excluded); "Request limits" card (`#rule-limits`); "Sick leave" + "Good to know" (`#rule-notes`; "Written from the rules" auto lines = `ruleLines(rules, '', 'HR')`, "Your notes" up to 10, `maxlength 160`, placeholder "Write a short note", "Add note", remove button); "Save rules"; "Changes" table (Rule, Before, After, Changed by, Date). Inputs disabled when `!canEdit`.
- Validation (`rules.js:51-54`): every field `0 ≤ n ≤ 365` and a multiple of its step; messages "Enter a whole number from 0 to 365." / "Enter 0 to 365, in half day steps.". Notes trimmed, empties dropped, ≤ 10, each ≤ 160.
- No change → toast "Nothing has changed". Confirm "Save leave rules?" / "Save rules" with text per `rules.js:62` verbatim. Save → new `leave_rule_versions` row + one change row per changed field (`employment_type` from the field) + note rows (`rules.js:68`); toast "Leave rules saved". Decided requests keep their `rules_version_id`; balances use the new values immediately (for years without an opening override).
- Policy dialog (`leave.js:137-145`) verbatim using current rules; trial "Your leave" section; "Edit" links to `/team/rules?at=limits|notes` for `canEditLeaveRules`. `ruleLines`/`goodToKnow` (`rules.js:19-20`) with `fin = finalBy(me)`.

### 7.16 Files [server `files.service.ts`, `sniff.ts`]

- Upload: multer memory storage, limit `MAX_FILE_BYTES` (+1 to detect overflow) → 413/400 "The file is larger than 5 MB.". Type from magic bytes only: PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`, WEBP `RIFF....WEBP`, PDF `%PDF-`. Anything else (incl. SVG/HTML) → 400 "Attach an image or a PDF.". AVATAR: PNG/JPEG only ("Use a PNG or JPEG image."), dimensions read from the PNG IHDR / JPEG SOFn header ("The photo must be at least 400 x 400 px."). Name: basename, control characters stripped, ≤ 255 chars.
- Store at `storage_key`, compute sha256, insert `files` row (`attached_at = null`, except avatars which attach immediately). Linking a file to a record (leave submit/draft, correction, exception, excuse) requires: `uploaded_by_id = caller`, matching purpose, `deleted_at IS NULL`, not attached to another record; then `attached_at = now()`. Replacing an avatar soft-deletes the old file.
- Storage interface: `put(key, body: Buffer, contentType)`, `get(key): Readable`, `delete(key)`. Implementations: R2 (S3 SDK), local disk (dev), memory (tests). Selected by `FILES_DRIVER`.

### 7.17 Calendar [server `calendar.service.ts`, `events.service.ts`] — `screens.js:57-85`, `mobile.js:18-35`

- Title "Blinto calendar", subtitle `${canManage ? 'Manage' : 'See'} schedules, holidays and company events.`; `canManageEvents`: "Export PDF" (`window.print()`), "Create event".
- Month grid Sunday-first; cell items: holiday (`ev holiday`), events whose `[start, end]` covers the day (D9; button opens details), approved leave on **working** days: `${firstName}: ${canSee ? Name(type) : 'On leave'}` with class = type lowercase for ANNUAL/CASUAL/SICK when visible, else `leave`. Legend buttons open `?d=kind`: canManage → Annual/Casual/Sick/Company event/Public holiday; others → On leave/Company event/Public holiday (`screens.js:58-65`; leave of other types appears in the grid with the `leave` class and only under "On leave" for non-managers).
- Event dialog (`screens.js:133-136`): Event title (required, placeholder "e.g. Q4 planning session"), Event type (Company event / Team event / Work anniversary / Training), Start date, End date (≥ start: "End date must be on or after the start date."), Description (optional). Saves title, type, start, end, description; new events get `start_time/end_time = null`, `location = null`, scope ALL. Toast "Event saved".
- Details (`screens.js:129-132`): Date = `fmt(start)` or `${fmt(start)} to ${fmt(end)}`; Time = `timeText` ("All day" when no times, else `${clock(start)} to ${clock(end)}`); Location = `location ?? 'To be confirmed'`; Visible to = "All departments" or the department name; description; "Edit event" for `canManageEvents`.
- Upcoming (`attendance.js:29-32`): next 4 items from events with `end ≥ today` (date shown = max(start, today)) and holidays `≥ today`, sorted by date; sub = event time text or "Public holiday"; empty "Nothing scheduled"; link "Open calendar".
- Department-scoped (V1) events are visible to that department and to `canManage` only.

### 7.18 Dashboard and workforce [`home.js`, `screens.js:31-35`, `attendance.js:120-126`]

- `canManage` actors: hero (avatar, `fmt(today,{weekday:'long',month:'long',day:'numeric'})`, `Good ${nowMinutes < 720 ? 'morning' : 'afternoon'}, ${firstName}`, clock card, tiles Today's attendance / Present today `${clockedIn}/${staff}` / Waiting for you (Leave = nav count `team`, Corrections = `teamattendance`) / HR role only "Your leave balance"); grid: Workforce clock in today (`attendance.js:120-126`: sorted by clock-in minute, not-in = 2000, leave = 3000, then name; tabs All/In office/On leave/Not in office with counts; link "Open team attendance"), and "Coming up" (not for ADMIN).
- Everyone else: hero (tiles Today's attendance, Leave balance, Monthly late allowance with chip `${L − lt} left` / "None left" / "Over, HR review"), "Team leave waiting for you" for leads (`home.js:69-73`), score cards (§7.6.1, §7.12), Workforce Status (`home.js:12-17`: staff except me, my department first, then in office, then name; tabs; no times).
- Whereabouts (`home.js:5-11`, D7): leave → "On leave" (c-leave); no clock-in → "Not in yet" (c-none); clocked out → "Left for the day" (c-none); else "In office" (c-ok). Tab buckets: in = IN_OFFICE; leave = ON_LEAVE; out = the rest.
- Search (`topbar.js:35-37`): client-side list of nav items + "Apply for leave" (`/leaves/apply`, if `canApplyLeave`) + "Correct my time today" (if `canCorrect(today)`, from `TodayStatus.day.canRequestCorrection`) + "Create event" (canManage) + "Notifications" + "Profile settings"; substring match; Enter opens the first; empty "No matches".

### 7.19 Who computes what

| Value                                                  | Computed by                  | Web may preview                                                   |
| ------------------------------------------------------ | ---------------------------- | ----------------------------------------------------------------- |
| Day records, late steps, KPIs, scores, awards          | server (domain fns)          | live clock seconds, worked minutes ticking on a live day          |
| Office-time preview line                               | web (domain fn)              | — (server validates on save)                                      |
| Leave preview strip, calls, auto-approval, summary     | server `POST /leave/preview` | no                                                                |
| Balances, policy cells, checks, statuses, availability | server                       | no                                                                |
| Permission flags (`canDecide`, `canEdit`, …)           | server, returned on DTOs     | nav/menu visibility from domain policy fns with the session actor |
| Notifications, nav counts                              | server                       | no                                                                |
| Formatting (dates, clock, labels)                      | web (domain `format.ts`)     | —                                                                 |

---

## 8. Work packages

### 8.1 Order and parallelism

```
WP0 Foundation ──► WP1 Web shell & design system ──┐
      │                                            ├──► WP6 Removal & cleanup ──► WP7 Tests/E2E hardening ──► release
      └──► WP2 People ─┐                           │
      └──► WP3 Attendance ─┼── (web parts need WP1) ┘
      └──► WP4 Leave ──┤
      └──► WP5 Calendar + Notifications + Search + Dashboard
WP8 Data-migration rehearsal: starts after WP0 (migrations), finishes after WP2–WP5 (verifies V2 values)
```

- WP0 merges first; it leaves the whole repo compiling, linting and testing green.
- WP1 starts after WP0. WP2–WP5 **backend** parts start right after WP0, in parallel; their **web** parts start after WP1 merges (or against WP1's branch once its design components and placeholders exist).
- WP7 writes the E2E harness early (after WP1) and adds journeys as domains land.
- Each WP works on its own branch and opens a PR into the `v2` integration branch. Rebase on `v2` before merging. A WP is merged only when CI is green.

### 8.2 Ownership rules (read before touching any file)

1. You may create/modify/delete **only** files under the paths your WP owns (tables below). Everything else is read-only for you.
2. Shared files have exactly one owner:

| Shared file                                                                                                                                                                          | Owner                                                                                                           | Rule for others                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `apps/api/src/app.module.ts`                                                                                                                                                         | WP0                                                                                                             | final after WP0 (already imports every V2 module); never edit                                          |
| `apps/api/src/database/entities/index.ts`, all entity files                                                                                                                          | WP0                                                                                                             | an extra column = a new migration + entity change requested in the hand-off; WP0's reviewer applies it |
| `apps/api/src/database/migrations/*` existing files                                                                                                                                  | WP0                                                                                                             | never edit; add a new file with a real timestamp if unavoidable, named `<ts>-<WP><Change>.ts`          |
| `apps/api/src/{common,config}/**`, `apps/api/src/modules/{core,auth,files,api-keys,audit,health,settings}/**`, `apps/api/test/support/**`, `apps/api/vitest*.config.mts`             | WP0                                                                                                             | read-only                                                                                              |
| `apps/api/test/<domain>/**` (integration tests)                                                                                                                                      | the domain WP (`people`, `attendance`, `leave`, `calendar`, `notifications`); WP7 owns `apps/api/test/authz/**` |                                                                                                        |
| `packages/types/src/index.ts`, `common.ts`, `auth.ts`, `api-keys.ts`, `files.ts`, `integration.ts`                                                                                   | WP0                                                                                                             | read-only                                                                                              |
| `packages/types/src/<domain>.ts`                                                                                                                                                     | the domain WP (§4.1)                                                                                            | additive changes only                                                                                  |
| `packages/domain/src/index.ts` (barrel lists every domain file from day one), `time.ts`, `format.ts`, `policy.ts`                                                                    | WP0                                                                                                             | read-only; a missing helper is added inside your own domain folder                                     |
| `packages/domain/src/attendance/**`                                                                                                                                                  | WP3                                                                                                             |                                                                                                        |
| `packages/domain/src/leave/**`                                                                                                                                                       | WP4                                                                                                             |                                                                                                        |
| `pnpm-workspace.yaml` catalog, every `package.json`                                                                                                                                  | WP0 (adds all V2 deps up front); WP6 removes dead deps                                                          | others request in hand-off                                                                             |
| `apps/web/src/app/**` (router, routes, dialog host, shell, nav, tab bar), `apps/web/src/design/**`, `apps/web/src/styles/**`, `apps/web/src/lib/**`, `apps/web/src/features/auth/**` | WP1                                                                                                             | read-only                                                                                              |
| page/dialog placeholder files listed in §6.1                                                                                                                                         | created empty by WP1 (default export rendering `null`), then owned by the domain WP named there                 | the domain WP replaces the placeholder content; never rename the file                                  |
| `.github/workflows/ci.yml`                                                                                                                                                           | WP0 (integration DB service); WP7 adds the `e2e` job                                                            |                                                                                                        |
| `.github/workflows/cd.yml`, `deploy/**`, `compose.yaml`                                                                                                                              | WP0                                                                                                             |                                                                                                        |
| `docs/v2/**`                                                                                                                                                                         | the coordinator                                                                                                 | WPs write hand-off notes to `docs/v2/handoff/<WP>.md` (own file only)                                  |

3. Cross-domain UI reuse goes through each feature's `index.ts` (its public surface). Import other features only via `features/<x>/index.ts`; never deep-import. Surfaces that must exist (stubbed by WP1, implemented by the owner):
   - `features/attendance/index.ts` (WP3): `ClockCard`, `DayResultChip`, `AttendanceHistoryCard`, `useTodayStatus`, `useAttendanceMonth`, `useWorkforce`, `useWorkforceClock`.
   - `features/leave/index.ts` (WP4): `BalanceRows`, `useLeaveOverview`, `useLeaveQueue`, `TeamLeaveTable` (the "Team leave waiting for you" card body).
   - `features/people/index.ts` (WP2): `useDepartments`, `useReports`.
   - `features/calendar/index.ts` (WP5): `UpcomingCard`.
   - Holidays for the date picker come from WP1's `lib/holidays.ts` (`useHolidays(from, to)` → `GET /calendar/holidays`, endpoint implemented by WP5).
4. If you need a change in a file you do not own, write it in your hand-off note with the exact diff; do not make it.
5. No WP adds a dependency on its own; WP0 adds them all: api `@aws-sdk/client-s3`, `@repo/domain`; web `react-hook-form`, `@hookform/resolvers`, `@repo/domain`; root dev `@playwright/test`; new package `packages/domain` (dev: vitest, tsup, typescript, eslint config). Removed by WP6: `@nestjs/event-emitter`, `resend` and any telegram/mail packages, `tailwindcss`, `@tailwindcss/vite`.

### 8.3 Packages

**WP0 — Foundation** (backend + contracts + infra). Owns: `packages/domain/**` (creates the package; writes `index.ts`, `time.ts`, `format.ts`, `policy.ts` + specs, empty `attendance/`, `leave/` folders with an `index.ts` each re-exported by the barrel), `packages/types/**` (all files, §4), `apps/api/src/{common,config,database}/**`, `apps/api/src/modules/{core,auth,files,api-keys,audit,health,settings}/**`, the empty module shells `modules/{people,attendance,leave,calendar,notifications}/<name>.module.ts`, `apps/api/src/app.module.ts`, `apps/api/scripts/{create-api-key,revoke-api-key}.ts`, `apps/api/test/support/**` (integration harness §9.1), `deploy/**`, `compose.yaml`, `.github/workflows/**` (CI DB service), root/package manifests. Deletes: §5.1 deleted list (API), §6.6 (web; leaves a compiling placeholder `app.tsx`).
Delivers: migrations T1–T11 + entities; `CoreModule` (DirectoryService, HolidaysService, ApprovedLeaveReader); FilesModule complete (R2/local/memory, sniffing, sweeper); auth fixes §5.3; seed hardening + `seed-demo.ts`; `ApiKeyScopeGuard` + `@ApiKeyScope`; `RequestUser`/`actorOf`; jobs helper; env changes; deploy pg_dump + migrate-only; health DB ping.
Done when: `pnpm check` green; `migration:run` on an empty DB and on a restored V1 dump both succeed; `migration:revert` back to 1790700000000 succeeds on a scratch DB; integration harness runs a sample test in CI.

**WP1 — Web shell, design system, login.** Owns: `apps/web/src/{app,design,styles,lib}/**`, `apps/web/src/features/auth/**`, `apps/web/index.html`, `apps/web/vite.config.ts`, the placeholder files of §6.1 (creates them; ownership transfers to the domain WP on creation), `features/*/index.ts` stubs (ownership transfers likewise). Delivers §6.2–6.5: router with lazy routes and access redirects, dialog host, sidebar/topbar/tab bar with counts (`GET /nav-counts`), account menu, every design component in §6.3 with unit tests, login page (`screens.js:107-109`; Google button, email/password, "Forgot password?" toast D15, errors from the API message), change-password gate, session provider, `useNowMinutes`, toast and confirm providers, holidays provider hook (calls `/calendar/holidays`; WP5 implements the endpoint).

**WP2 — People.** Owns: `apps/api/src/modules/people/**`, `apps/api/scripts/{set-password,set-role,suspend-member,add-department}.ts`, `packages/types/src/people.ts`, `apps/web/src/features/{people,profile}/**`. Delivers: §4.9 People endpoints, §7.13 (members, employment history, leads + side effects, profile, avatar, change password UI), screens Team members (+ Department leads card + lead dialog), member detail (uses `features/attendance` `AttendanceHistoryCard`/`useAttendanceMonth` and WP4's leave list via its index), add/edit form, profile.

**WP3 — Attendance.** Owns: `apps/api/src/modules/attendance/**`, `packages/domain/src/attendance/**`, `packages/types/src/attendance.ts`, `packages/types/src/integration.ts` (read-only content; WP3 implements both integration controllers' attendance half only), `apps/web/src/features/attendance/**`. Delivers: §7.2–7.7 + award close job; endpoints; screens My Attendance (`attendance.js:128-130`: header, KPIs, award card, history card with month/year picks), Team attendance (`attendance.js:97-118`: header + Team | Office time segmented for `canManage`; KPIs "Clocked in" `X of N`, "Late", "On leave", "Not clocked in"; Correction requests card for `canManage` ("No corrections waiting"); Late arrival follow-ups; daily roster with previous/next working day, "Today" button, Department/Employee filters for `canManage`, "Corrected" chip, footer `Showing N of M employees`; Monthly attendance history with employee picker; empty "No team members yet"), Office time tab, correction / review / exception dialogs, `ClockCard`; `GET /attendance/scores`.

**WP4 — Leave.** Owns: `apps/api/src/modules/leave/**`, `packages/domain/src/leave/**`, `packages/types/src/{leave,leave-rules}.ts`, `apps/web/src/features/leave/**`. Delivers: §7.8–7.12, §7.15, rollover job + decision hook; endpoints incl. `GET /leave/scores`; screens My Leave (+ `/leaves/apply`), queue (Team leave / Leave management), request detail, leave rules; dialogs summary, policy, approve/reject, excuse; team leave calendar.

**WP5 — Calendar, notifications, search, dashboard.** Owns: `apps/api/src/modules/{calendar,notifications}/**`, `apps/api/scripts/load-holidays.ts`, `packages/types/src/{calendar,notifications}.ts`, `apps/web/src/features/{calendar,notifications,search,dashboard}/**`. Delivers: §7.14, §7.17, §7.18; endpoints; calendar page + phone calendar, kind/details/event dialogs, print styles check; notifications panel + bell state + mark read; search dialog; both dashboards composing WP3/WP4 surfaces; `/nav-counts`. Builds against WP3/WP4 query services (§5.2) — stub them locally until they land.

**WP6 — Removal and cleanup** (after WP1–WP5 merge). Owns: deletion of leftovers anywhere (dead deps, unused V1 files, `docs/` V1 references, `.env.example` keys), `apps/api/src/database/migrations-contract/` (writes — but does **not** register — the future contract migration that moves §1.20 tables to `archive_v1`, drops dead columns' FKs and strips the telegram token; to be run in a later release after sign-off). Verifies no import of deleted modules remains and bundle has no Tailwind.

**WP7 — Tests / E2E.** Owns: `e2e/**` (Playwright project at repo root: `playwright.config.ts`, fixtures, journeys), the `e2e` job in `ci.yml`, `apps/api/test/authz/**` (authorization-matrix integration suite). Delivers §9.3–9.4.

**WP8 — Data-migration rehearsal.** Owns: `apps/api/scripts/cutover/**` (generic `verify.sql`, a README with the run order). Keeps the data-specific cut-over script and its config **outside** the repo (§2.6). Delivers: a rehearsal on a restored copy of the production dump (performed by the operator), the before/after diff report, restore-test of the pre-migrate dump, and the go/no-go checklist.

---

## 9. Test plan and definition of done

### 9.1 Harness (WP0)

- **Unit** (vitest): `packages/domain` (pure rules — the bulk of the logic), API services with repositories mocked only where trivial, web components with Testing Library.
- **API integration** (vitest + supertest against real Postgres 18): `apps/api/test/support/` provides `createTestApp()` (boots `AppModule` with `FILES_DRIVER=memory`), a global setup that creates a template database `hrms_it_template`, runs all migrations once, and each test file clones it (`CREATE DATABASE hrms_it_<random> TEMPLATE hrms_it_template`, dropped after), `factories.ts` (users of each role/type, departments with leads, office time, leave requests, records), `login(app, user)` returning a cookie agent, `freezeToday(date, minutes)` (overrides `OrganizationSettingsService.today/nowMinutes` for tests). DB URL from `IT_DATABASE_URL` (CI: a `postgres:18` service container; locally `compose.yaml`'s postgres). Files: `test/**/*.it-spec.ts`, run by a separate `vitest.it.config.mts` (`pnpm --filter @repo/api test:it`; the default `vitest.config.mts` keeps unit specs only and drops the V1 `e2e-spec` include).
- **E2E** (WP7, Playwright): runs the built API + web against a fresh DB seeded by `seed-demo.ts`; projects **desktop Chromium 1280×800** and **phone Chromium 390×844**; Firefox/WebKit desktop run nightly, not on PRs. A test-only endpoint is not added; time control uses `seed-demo` dates relative to the real today.
- `seed-demo.ts`: fictional org — departments "Design", "Engineering", "People", "Leadership"; people "Owner Person" (OWNER), "Admin Person" (ADMIN), "HR Person" (HR), "Lead Person" (EMPLOYEE, leads Design), "Employee Person", "Probation Person", "Intern Person", plus 3 more employees; emails `*@example.test`; password for all from env `DEMO_PASSWORD` (refuses to run when `NODE_ENV=production`); some attendance history, holidays, leave requests in every status.
- CI (`ci.yml`): `quality` job unchanged + `pnpm test:it` with the Postgres service; `e2e` job only on `pull_request`, needs `quality`, uses the pnpm store cache and caches Playwright browsers keyed by the lockfile. CD (`cd.yml`) runs `quality` only (no E2E) so the deploy path stays fast.

### 9.2 What each package must test

- **WP0**: every `policy.ts` function × roles (table-driven, covers every row of §3.3 incl. self/lead/above edges); `time.ts`/`format.ts` (incl. `threeMonths` month-end overflow, `parseTime` inputs from `timepicker.js:3`); guards (API key refused on unannotated route; allowed with scope; refused without scope); auth: lockout returns the unknown-email INVALID_CREDENTIALS without calling verify, unknown email vs wrong password identical, Google unknown email refused, suspended refused; seed (skips when users exist, refuses missing env, never prints password); files: sniffing (PNG/JPEG/WEBP/PDF accepted; SVG, HTML, renamed EXE rejected), size limit, avatar dimensions, `canReadFile` per purpose (integration), sweeper; migrations: integration test runs T1–T11 on a fixture V1 database (built from V1 migrations + a small synthetic dataset) and asserts every §2.3 mapping and §2.4 query expectation.
- **WP2**: create/update member (email uniqueness case-insensitive; Employee ID generated; employment change writes history with `previous_ends_on`; locked employment ignored for self/owner); edit permissions per §3.3; lead assignment invariants + side effect on the new lead's pending requests; profile update/avatar; scripts (set-role refuses a second owner; suspend refuses a lead). Web: form validation messages, lead dialog, member list filters.
- **WP3**: `dayRecord` table tests for every precedence branch and arrival boundary (start, start+grace, latest; minute granularity), half-day AM/PM, exception overlay, live day; `lateStep` incl. D12 text and plain "Late" after the allowance; awards D3 (perfect, champion at 1..L, none for over/gap/limit; L = 0); `FIX_DAYS` with weekends and holidays (D2); correction validation; office-time validation + apply/remove semantics (pending change replaced, today replaces today); integration: clock in/out conflicts, one correction per day, approve TIME writes record + "Corrected", approve-as-exception, review rights (HR cannot review HR; Admin can), award-close job idempotency + advisory lock + closing rule, `GET /attendance/scores` shape snapshot (JSON schema of §4.8) with API key and with human `canManage`, 403 for EMPLOYEE.
- **WP4**: `reqDays`/`notCounted`; balances (trial window from `since`, full-time year, 2026 opening override, carried days, over/left flooring); `checks` and `leaveCheck` string-exact against prototype outputs for a fixture set (port the prototype data in `data.js` into a fictional fixture and assert identical strings); `policyBreaks` with snapshot rules and previous trial periods; `noApproval` adjacency across weekends; `firstStatus` (no lead, lead self, lead owner); state machine conditional updates (409 on stale state); rollover (`carryOf` cap 60, never negative, only ANNUAL, recompute hook, job idempotency); rules save diff/log/notes; integration: full approval chain EMPLOYEE→lead→HR, HR→Admin, ADMIN→Owner, owner cannot apply, lead's own request skips manager, review/keep/reopen, excuse rights, certificate download restricted, `GET /leave/scores` shape snapshot.
- **WP5**: calendar privacy (non-manager sees "On leave"/type null), multi-day events every day, department-scoped events; event validation; notifications: each key appears exactly in its condition, read state persists and "mark all" covers current keys, suspended/system users never appear, clock in/out items for everyone without times; nav counts per role; search items per role (web unit test).
- **WP1**: select/datepicker/timepicker keyboard behaviour (open, arrows, type-ahead, Escape keeps the dialog open), dialog focus trap and Escape, table phone labels, toast timing, route access redirects per role, tab bar per role.

### 9.3 E2E journeys (WP7; desktop + phone unless noted)

1. Login with email/password; forced password change gate; wrong password message; logout.
2. Employee: clock in → dashboard chip/tile → clock out (confirm) → My Attendance row.
3. Employee: request correction for today; HR approves; the row shows "Corrected"; a third-day-back request is not offered (D2).
4. Employee (with lead): apply Annual with a policy warning → summary → Apply → "Request sent to {lead}"; lead approves → "Approved and sent to HR"; HR approves with an exception reason; employee sees Approved and the policy cell.
5. Probation employee: Casual sickness 1 day → auto-approved toast; the notification "X is on sick leave" for HR.
6. Rejected → Ask for review → HR Reopen → approve.
7. Draft save, reload, discard; phone `/leaves/apply` sticky bar.
8. HR: Office time change starting tomorrow → banner → Remove change.
9. HR: Leave rules edit → confirm → Changes log; employee sees "Leave rules updated".
10. Admin: change department lead; new lead gets "You now lead …" and sees Team leave.
11. HR: add team member (Probation default end date), edit to Full time → "Last changed by…".
12. Calendar: HR creates a two-day event → both days show it; employee sees "On leave" for others; Export PDF button calls print (stubbed).
13. Notifications: mark all as read persists across reload and a second browser context.
14. Authorization smoke: an EMPLOYEE opening `/workforce`, `/team/rules`, `/team-attendance` is redirected to `/dashboard`; owner has no My Leave/Apply.
15. Phone layout: tab bar per role, table cards, bottom-sheet dialog, drawer below 1024 px (desktop project at 900 px width).

### 9.4 Authorization matrix suite (WP7)

`apps/api/test/authz/matrix.it-spec.ts`: for every endpoint in §4.9 and every actor in {EMPLOYEE, EMPLOYEE lead (own team / other team), HR, ADMIN, OWNER, suspended user, API key with each scope, no auth}, assert the expected status (200/201, 403, 404, 401) against fixtures; the expected table is data in the test, derived from §3.3. Includes the self-decision cases (HR deciding own request → 403; lead deciding own request → 403).

### 9.5 Definition of done (every WP)

- All owned files implemented to this spec; no TODOs, no dead code, no V1 references.
- `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build` green; `pnpm --filter @repo/api test:it` green; WP7's E2E green on the PR.
- Every endpoint the WP owns has: DTO validation, policy check, audit row (mutations), integration test for allowed + one forbidden case.
- Every screen the WP owns matches the prototype at 1280 px and 390 px (side-by-side screenshot check against `blinto-hrms-main` served locally with `node serve.js`), with prototype copy and the D-overrides only.
- Accessibility: keyboard-only completion of the WP's main flow; dialogs trap focus; form errors announced (`role=alert`); no axe "serious" violations on the WP's pages (Playwright axe check in WP7).
- Hand-off note `docs/v2/handoff/<WP>.md`: what was built, deviations (should be none), requests for files owned by others.

Release DoD (coordinator): all WPs merged; WP8 rehearsal report shows every §2.4 expectation passing on a restored production copy; integration endpoints verified with the real API key against the rehearsal DB; pre-migrate dump restore tested; owner sign-off.

---

## 10. Open risks and items not decided

1. **Integration consumer fields.** The external client is assumed to read the frozen shape only. V2 changes the _meaning_ of `score` (attendance: on-time percentage instead of 100 − penalties; leave: % of requests that followed policy, year-to-date) and sets all deductions/`pointsEach` to 0. If the consumer computes from `criteria`, its numbers change. `employee.employeeId` keeps returning the archived HR number so the consumer can still key on it. Confirm with the consumer before cut-over.
2. **2026 opening balances (resolved).** V1 `calculateEntitlement` (`leave-entitlement.service.ts`) already grants the whole-year entitlement (eligibility start → 31 Dec), so freezing V1 figures at cut-over loses no accrual. No top-up needed.
3. **Award names are swapped relative to the prototype (D3).** The decision text says "Time Champion = up to 2 allowed late arrivals"; this spec reads it as 1..L late (0 late = Perfect Attendant) and keeps the prototype's other disqualifiers (any arrival after the latest time, any missed working day). Confirm.
4. **Event delete.** DECISIONS 17 says HR can delete events after confirming, but the prototype has no delete control and Round 2's rule says not to build it. This spec does not build it (DB-only via `cancelled_at`). Confirm.
5. **Event-type leave limits** (Maternity 120 calendar days, Paternity 7, Bereavement 3, Wedding 3) are "decided later": V2 applies no balance or limit to them (only Wedding notice 20 days). Maternity still counts working days for its duration.
6. **Password reset** is script-only until a mail channel exists; Google-only staff are unaffected.
7. **Medical certificate visibility.** "Only authorized HR staff can open it" is read as `canManage && above(owner)` — the employee who uploaded it cannot re-open it. Confirm.
8. **Line-manager step for migrated requests.** Requests pending at cut-over are all PENDING_FINAL (no manager step), by decision.
9. **Half-day leave with no clock-in** counts as "Not clocked in" (a missed day for the award). The prototype never shows this case.
10. **Same person as manager and final decider.** A lead who is also HR/Admin may approve the manager step and then the final step of the same request (the prototype allows it). Not prevented.
11. **Full-year entitlement for mid-year joiners** (no proration, prototype rule) means someone becoming FULL_TIME in December gets the full year and can carry it into the next year (capped at 60).
12. **Department-scoped V1 events** exist as a data shape only (0 rows in production); V2 cannot create them.
13. **Single instance.** Jobs use advisory locks so a second API replica is safe, but in-memory throttling is per instance.
14. **R2 credentials and bucket** must be provisioned before deploy; production refuses to boot with `FILES_DRIVER` other than `r2`. Backups/retention for medical documents in R2 are not defined.
15. **Production drift**: the snapshot shows all 38 migrations applied; a structural diff against a fresh `migration:run` is still pending (WP8 does it on the rehearsal copy before cut-over).
16. **Cut-over timing**: run outside office hours so nobody is mid-day; a day with an open V1 session at cut-over shows no clock-out and needs a correction within 2 working days.
