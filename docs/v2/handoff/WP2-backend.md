# WP2 — People (backend half): hand-off

Branch `feat/v2-rewrite` (uncommitted). Scope: SPEC §4.9 People, §7.13 (server side), §5.6 WP2 scripts. `apps/web` untouched.

## Delivered

Files (all inside WP2 ownership):

- `apps/api/src/modules/people/`: `people.module.ts`, `people.controller.ts`, `departments.controller.ts`, `me.controller.ts`, `people.service.ts`, `departments.service.ts`, `profile.service.ts`, `dto/people.dto.ts`, `people.rules.ts` (pure rules) + `people.rules.spec.ts`, `people-admin.ts` (script operations), `people-script.ts` (shared script runner).
- `apps/api/scripts/{set-password,set-role,suspend-member,add-department}.ts` (thin wrappers around `people-admin.ts`).
- `apps/api/test/people/people.it-spec.ts`.
- `packages/types/src/people.ts`: unchanged. The WP0 contract was enough.

### Endpoints (`/api/v1`, signed-in users only; API keys get 403 from `CurrentUser`)

| Method | Path                    | Returns            | Rules                                                                                                                                                                                                                                                                                                                                                                                      |
| ------ | ----------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/people`               | `MemberListItem[]` | `canViewMembers`, else 403. ACTIVE and non-system members, including the owner and people who have not joined yet, sorted by name. `lineManager` = the lead of an active department, null when there is none or the person is the lead. `canEdit` = `canEditMember`.                                                                                                                       |
| GET    | `/people/reports`       | `PersonRef[]`      | Active staff joined on or before today: everyone except me for `canManage` users, my department for a lead, `[]` for anyone else.                                                                                                                                                                                                                                                          |
| GET    | `/people/:id`           | `MemberDetail`     | `canViewMembers`, else 403. 404 for unknown, system or suspended people. `isLead` = leads an active department. `lastEmploymentChange.changedByName` is "System" when there is no actor.                                                                                                                                                                                                   |
| POST   | `/people`               | `MemberDetail`     | `canAddMember`. Role EMPLOYEE, ACTIVE, `nextEmployeeCode()` (BLT-####), `password_hash` null, `employment_type_since = joinedOn`. Audit `MEMBER_CREATED`.                                                                                                                                                                                                                                  |
| PATCH  | `/people/:id`           | `MemberDetail`     | 404 for unknown, system or suspended people; `canEditMember`, else 403. Employment fields are ignored when `employmentLocked` (self or owner). A type change writes `employment_type_changes` and sets `since = today`. Audit `MEMBER_UPDATED` (changed fields) and `EMPLOYMENT_CHANGED`.                                                                                                  |
| GET    | `/departments`          | `DepartmentRow[]`  | Active departments, sorted by name. `leadCandidates` is filled only for `canAssignLeads`. `memberCount` = active staff joined on or before today, minus the lead. `pendingManagerCount` counts PENDING_MANAGER requests of active, non-system requesters.                                                                                                                                  |
| PUT    | `/departments/:id/lead` | `DepartmentRow`    | `canAssignLeads`, else 403. 404 for an inactive or unknown department. The user must be a §7.13 candidate, else 400 `INVALID_LEAD`. In one transaction it sets `lead_user_id`, inserts `department_lead_changes`, moves **the new lead's own** PENDING_MANAGER requests to PENDING_FINAL (`people.js:58`) and audits `DEPARTMENT_LEAD_CHANGED`; the audit row includes `movedToFinal` ids. |
| PATCH  | `/me`                   | `SessionUser`      | Full name and phone only. Sending any other field (such as `email`) gets 400 from `forbidNonWhitelisted`. Audits `PROFILE_UPDATED` only when something changed.                                                                                                                                                                                                                            |
| PUT    | `/me/avatar`            | `SessionUser`      | Multipart `file` through `SingleFileInterceptor` and `FilesService.upload(AVATAR)` (PNG/JPEG, at least 400×400, 5 MB). Sets `avatar_file_id`, then removes the previous file. Audit `AVATAR_CHANGED` (plus WP0's `FILE_UPLOADED`).                                                                                                                                                         |

**Change password** is WP0's `POST /auth/change-password`, which already applies the D6 rule, verifies the current password and returns 400 `INVALID_CURRENT_PASSWORD` with `details.currentPassword`. WP2 adds no endpoint for it.

**Directory reads for other WPs**: `DirectoryService` (WP0 core) plus `GET /people/reports` and `GET /departments`.

### Rules (§7.13)

- **Name**: split at the first space: the first word becomes `first_name` and the rest `last_name`. Runs of whitespace collapse.
- **Email**: lower-cased and unique across **all** users regardless of case, including suspended and system accounts. A duplicate gets 409 `EMAIL_TAKEN` with `details.email = ["Another team member uses this email."]`. A race on the unique index returns the same 409; only the two email constraints map to it.
- **End date**: required unless the type is Full time, and it must be after the joining date. Otherwise 400 with `details.trialEndsOn = ["End date must be after the joining date."]`.
- **Employment change**: follows `previous_since = old since`. `previous_ends_on` = today − 1 when the old type was a trial, null when it was Full time. A dates-only edit writes no history. If the type has never changed (`since == joinedOn`), `since` follows a joining-date edit, matching `p.since || p.joined`.
- **Lead's department**: changing it returns 400 `DEPARTMENT_LEAD` with the §7.13 help text in `details.departmentId`. The text adapts to the actor: "Assign" versus "Admin or the Owner must assign".
- **Lead candidates**: active, non-system, a member of the department, FULL_TIME, not the current lead, joined on or before today, and not leading **any** department. Inactive departments count too, because `uq_departments_lead` covers all of them.
- **Validation copy**: "This field is required." for blank or missing fields (values are trimmed first) and "Enter a valid email address." for a bad email. Dates must be strict `YYYY-MM-DD`.
- **Excluded people**: suspended and `is_system_account` users are left out of every list, detail and candidate list. Their rows are never changed.

### Scripts (`pnpm --filter @repo/api exec tsx scripts/<name>.ts …`)

Each script runs in one transaction and audits with `actor_user_id = null`. A refusal prints a single line and exits with code 1.

- `set-password.ts <email>`: looks up the email in any case. Sets a random 16-character password from an unambiguous alphabet that satisfies `PASSWORD_RULE` and prints it once. Sets `must_change_password`, clears the lockout, revokes every session and audits `PASSWORD_RESET_BY_SCRIPT`.
- `set-role.ts <code> <ROLE>`: refuses a second OWNER, refuses to demote the OWNER (there is exactly one) and refuses suspended or system accounts. Audits `ROLE_CHANGED_BY_SCRIPT`.
- `suspend-member.ts <code> [--undo]`: refuses a department lead ("Department leads must be replaced before they can be offboarded.") and refuses the Owner. Sets SUSPENDED or ACTIVE, revokes sessions and audits `MEMBER_SUSPENDED_BY_SCRIPT` or `MEMBER_RESTORED_BY_SCRIPT`.
- `add-department.ts "<name>"`: inserts an active department with no lead and refuses a duplicate name in any case. Audits `DEPARTMENT_ADDED_BY_SCRIPT` (see the requested change below).

## Evidence

| Check                                                                                                  | Result                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vitest run src/modules/people` (unit)                                                                 | 20/20                                                                                                                                                               |
| `vitest run` (whole API unit suite)                                                                    | 16 files, 134/134                                                                                                                                                   |
| `test:it` `test/people` + `test/foundation` (Docker `postgres:18-alpine` on port 55433, since removed) | 4 files, 52/52; people = 24 tests                                                                                                                                   |
| `tsc --noEmit` (`apps/api`), `eslint` and `prettier --check` on WP2 files                              | clean                                                                                                                                                               |
| Scripts run by hand on a migrated scratch DB                                                           | add-department (plus the duplicate refusal), the set-role demote refusal, set-password, suspend refusals for the owner and an unknown code: all behave as specified |

The integration tests cover:

- list contents and exclusions, line manager and `canEdit`
- 403 for an employee or a lead
- reports per role
- detail 404s and locks
- create: code, no password, default trial end, audit
- email duplicates in any case, including former members, and validation copy
- the probation → full time history row with `previous_ends_on`
- employment fields ignored for self and owner
- 403 on editing someone at or above you
- lead department and full-time guards
- departments: candidates only for Admin; HR 403; Admin assigns, the new lead's own request moves to PENDING_FINAL while a teammate's stays, plus the change row and audit
- non-candidate 400
- profile save, `email` refused
- avatar too small, then replaced (old file soft-deleted, new one readable)
- every script, including a suspended member's login returning 401 and hiding from the list

## Deviations (with reasons)

1. **`/people/reports` order**: `canManage` is checked before "lead". The prototype checks the manager persona first, but in V2 an HR, Admin or Owner can also lead a department, and §3.3 gives them the picker for everyone.
2. **Trial end default on the server**: `trialEndsOn` null or absent for a trial becomes `threeMonths(joinedOn)` on create and `threeMonths(today)` on a type change (`people.js:84`). On a same-type edit the current date is kept. The web form still pre-fills the field, so this only matters for clients that send null.
3. **A department lead must stay full time**: changing a lead's type to Probation or Intern returns 400 `DEPARTMENT_LEAD` with "Leads {dept}. A department lead must be full time." on `employmentType`. This enforces the §1.2 invariant; the prototype has no copy for it.
4. **New copy for cases the prototype UI cannot reach**: an invalid lead gets "Choose a full time member of this department." (`INVALID_LEAD`, the dialog offers candidates only). An unknown or inactive department gets "This field is required." on `departmentId`.
5. **403 instead of 404 for non-managers**: `GET /people` and `GET /people/:id` return 403 to people without `canViewMembers`, because it is a page-level permission. Per-record 404 still applies to system and suspended people.
6. **The script runner lives at `src/modules/people/people-script.ts`**: `scripts/` beyond the four named files is not WP2-owned.
7. **`set-password` hashes with argon2id library defaults**, not the `ARGON2_*` env settings, because `PasswordService` needs Nest DI. `needsRehash` upgrades the hash on the next login.
8. **Extra safety refusals in scripts**: `suspend-member` refuses the Owner, and `set-role` refuses suspended or system accounts.

## Requested changes in files I do not own

1. **WP0, `apps/api/src/modules/audit/audit.service.ts`**: add the add-department action. `people-admin.ts` already writes it through a local union type, which can be dropped once this is applied.
   ```diff
      'API_KEY_CREATED_BY_SCRIPT',
      'API_KEY_REVOKED_BY_SCRIPT',
   +  // Not in SPEC §5.4; scripts/add-department.ts (WP2).
   +  'DEPARTMENT_ADDED_BY_SCRIPT',
    ] as const;
   ```
   After that, in `people-admin.ts`, replace `ScriptAuditAction` with `AuditAction`.
2. **WP4 (leave), coordination only, no diff**: `PUT /departments/:id/lead` takes `pg_advisory_xact_lock(7102, hashtext(<new lead user id>))`, the two-argument form with `JOB_LOCK.LEAVE_DECISION`, before moving the lead's requests. Leave submission should take **the same two-argument lock** for the requester, so a request whose `firstStatus` was computed against the old lead cannot commit after the move. The status move itself is a direct `UPDATE leave_requests` in my transaction; WP4 needs no hook. Other PENDING_MANAGER requests of the department are not touched (derived per §3.3).

## For the web half (WP2 web)

- **Session refresh**: `PATCH /me` and `PUT /me/avatar` return the fresh `SessionUser`. Replace the session cache's `user` with it rather than refetching `/auth/me`.
- **Pills, filters and footer are computed on the client** from `GET /people`, which takes no query params and returns everything listed:
  - Total = list length.
  - Full time, Probation and Intern counts exclude `role === 'OWNER'`.
  - Search matches `fullName + jobTitle`, ignoring case. The Department and Employment type filters exclude the owner when a type is chosen (`people.js:23-24`).
- **Employment chip**: "Owner" when `role === 'OWNER'`. Otherwise `trialEndsOn` drives `Ends|Ended`.
- **Joined column**: prefix "Starts " when `joinedOn > today`.
- **Form errors** come back as `details[field]`, with field names matching the request (`fullName`, `email`, `jobTitle`, `departmentId`, `employmentType`, `trialEndsOn`, `joinedOn`). Codes: 409 `EMAIL_TAKEN`, 400 `VALIDATION_FAILED` and `DEPARTMENT_LEAD`.
- **Employment fields on edit**: send `employmentType`, `joinedOn` and `trialEndsOn` (null for Full time). The server ignores them when `employmentLocked`.
- **Department field for leads**: use `MemberDetail.isLead` and the person's `departmentName` for the disabled help.
- **Lead dialog**:
  - Options: `DepartmentRow.leadCandidates`.
  - Info line: `pendingManagerCount`.
  - Current lead: `DepartmentRow.lead`.
  - Toast: `${name} now leads ${department}` from the returned row.
  - If `leadCandidates` is empty for an assigner, show "No other full time member".
- **Change password card**: on 400 `INVALID_CURRENT_PASSWORD`, show the prototype copy "Current password is incorrect." under `cur`. The API message reads "The current password is incorrect."
- **Avatar errors**: 400 `INVALID_FILE` "Use a PNG or JPEG image.", 400 `IMAGE_TOO_SMALL` "The photo must be at least 400 x 400 px." and 413 `FILE_TOO_LARGE` "The file is larger than 5 MB." (these messages come from WP0 FilesService).
- **Member detail**: leave and attendance tables come from WP3/WP4 endpoints; WP2 provides only the header facts.

## Known gaps

- `apps/web` is not done (it is the second half of WP2).
- WP0's `PasswordService.generateTemporaryPassword` is unused by WP2 because the spec requires 16 characters. It is WP0-owned; WP6 can prune it.
