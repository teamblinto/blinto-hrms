# WP1 — Web shell, design system, login: hand-off

Branch `feat/v2-rewrite` (uncommitted). Scope: SPEC §6.2–6.5, §8.3 "WP1".

## Delivered

- **Styles**: the four prototype CSS files copied verbatim to `apps/web/src/styles/` and imported from `main.tsx` in order `styles, charts, leave, tasky`, then `app.css` (the only new rules: the Google button overlay, 4 lines). Inter 400–700 loaded in `index.html` exactly like the prototype; viewport gets `viewport-fit=cover` (safe-area insets used by the tab bar). Tailwind is no longer used anywhere in `apps/web` (`@tailwindcss/vite` removed from `vite.config.ts`; the deps stay for WP6).
- **Router** (`app/routes.tsx`): every §6.1 route, pages `React.lazy`; `Allow` redirects to `/dashboard` with the §3.2 policy from `@repo/domain`; signed out → `/login` (remembers `from`); `mustChangePassword` → `ChangePasswordGate`; unknown paths → `/dashboard`.
- **Shell** (`app/shell.tsx`, `app/nav.ts`): sidebar (`navFor`), counts from `GET /nav-counts` (404/errors → zeros), account button with role label and menu ("Profile settings", "Log out"), top bar (menu, logo + mark, org-timezone date, Search `?d=find`, bell with red dot from `GET /notifications` `unread`, Settings), phone tab bar per role, `ownact`, drawer + scrim, Escape closes menu/drawer, drawer and menu close on navigation, scroll to top, document title, global chart tooltip.
- **Dialog host** (`app/dialog-host.tsx`): `?d=` → lazy component per §6.1 table.
- **Design system** (`src/design/`, one file per component, below).
- **Auth**: login page (prototype markup and copy; D15 toast; D16/API messages), change-password gate (prototype "Change password" form, D6), session provider (cookie + refresh client unchanged), `useSession`/`useActor`/`useAuth`.
- **Data layer** (`src/lib/`): `api-client.ts` (CSV `downloadFile` removed; `uploadFile`, `fileUrl`, FormData bodies), `query-keys.ts` (roots + `invalidateAfter` + `useDomainMutation`), `holidays.ts` (`useHolidays`), `clock.ts` (`useNowSeconds`, `useNowMinutes`, `useToday`).
- **Placeholders**: every §6.1 page and dialog file (default export rendering `null`) and the `features/{attendance,leave,people,calendar}/index.ts` stubs. Ownership now passes to the WP named in §6.1.
- **Tests**: 71 web tests (15 files): select/datepicker/timepicker keyboard incl. "Escape keeps the dialog open", dialog focus trap/Escape/backdrop/inert, confirm, toast timing, table phone labels, charts, small components, calendars, nav/tab bar/role label per role, route redirects per role, shell, login, gate, clock, invalidation rule.

## Checks

`pnpm --filter @repo/web lint | typecheck | test | build` all green. `prettier --check apps/web` flags only the four verbatim prototype CSS files (see requests). Login page checked in Chrome at 1280 px against the prototype.

## Deviations (with reasons)

1. **Google button**: the prototype's `.btn.lg.gbtn` "Continue with Google" is rendered, with Google's GSI button laid over it at 1 % opacity (GSI can only sign in from its own button). Keyboard focus lands in Google's iframe; the visible button shows the focus ring via `:focus-within`. Without `VITE_GOOGLE_CLIENT_ID` both the button and the "or log in with email" divider are hidden (existing behaviour).
2. **Login errors**: the prototype has no error area. Email/password API errors show under Password (`role=alert`); Google sign-in errors (e.g. `NOT_A_MEMBER`) show as a toast. The "Prototype: …" help line is not built.
3. **Change-password gate**: no prototype screen; it is the profile "Change password" form (D6 help/error, "Passwords do not match.", "Update password", toast "Password updated") inside the login frame, h1 "Change password". It has no "Log out".
4. **Avatars**: no Tasky portraits. V2 people have uploaded photos (`avatarFileId`) or initials (§6.3); the sample portraits belonged to the prototype's fictional team.
5. **Closing a dialog** removes only `d` and `id` from the query (the prototype dropped the whole query); other params such as filters survive. Close pushes a history entry, like the prototype.
6. `useSession()` returns `{ user, today, orgTimezone, serverNow }` and throws when signed out (only used inside the shell); sign-in state/actions moved to `useAuth()`. `useToday()` lives in `lib/clock` and ticks at midnight in the org timezone (corrected for server clock skew).
7. `features/auth/google-button-width.ts(+test)`, `env.ts`, `api-client.test.ts` show as modified in git from WP0's uncommitted work, not from WP1.
8. `lib/api.ts` (V1 health fetch, unused) deleted.

## Public API for domain WPs

Import design parts from their files (`@/design/<file>`); there is no barrel.

**Layout & text**

- `PageHead({ title, sub?, right?, rightClassName? })` → `.head` (h1 alone when no `sub`).
- `Breadcrumb({ items: {label,to}[], current, className? })` (`className="ponly"` for the apply crumb).
- `Card({ title, right?, className?, children })`, `Empty({ children })`, `Datebox({ date })`.
- `Button({ cls?, icon?, href?, ...button|link props, children })` — `cls` = `pri|danger|sm|lg`; `href` → router `Link`; default `type="button"`.
- `Chip({ kind?: 'ok'|'warn'|'bad'|'info'|'neutral', children })` (no kind → prototype `CHIP` map).
- `Call({ kind: 'ok'|'warn'|'bad'|'info', children, className? })`.
- `Icon({ name: IconName, size?=18 })`, `AwardIcon({ name: 'Time Champion'|'Perfect Attendant' })`, `Logo`, `Mark({ className? })`, `GoogleMark` (`icons.tsx`, `logo.tsx`).
- `Avatar({ person: {id, fullName, avatarFileId}, size?: 'xs'|'lg' })`, `Who({ person, sub })` (`PersonRef`/`SessionUser` fit `person`).
- `Segmented({ label, options: {value,label}[], value, onChange, className? })`, `UTabs({ options, value, onChange })`.
- `Radio({ ...inputProps, children })`, `Checkbox({ ...inputProps, className?, children })` — spread `register()`.

**Forms** (react-hook-form + zod; messages in `design/messages.ts`: `MESSAGES.required|email|time`, `isTime(text)`, `normalizeTime(text)`)

- `Field({ label, error?, help?, optional?, full?, unit?, className?, children })` gives the control its id, `aria-describedby` (the `role=alert` error line) and `aria-invalid`.
- Controls inside a Field: `Input`, `Textarea`, `UnitInput` (days box; `register()` spread works), `Select`, `DatePicker`, `TimePicker` — the last three via `Controller`.
- `Select({ options: (string|{value,label})[], value, onChange, placeholder?, label?, filter?, name?, disabled?, required?, onBlur?, className? })` — `filter` = `selsm` and the empty option is selectable; outside a Field pass `label`.
- `DatePicker({ value: IsoDate|'' , onChange, min?, rangeFrom?, rangeTo?, name?, disabled?, required?, onBlur? })` — holidays from `useHolidays`.
- `TimePicker({ value: text, onChange, def?='8:30 AM', name?, disabled?, required?, onBlur? })` — value is the typed text; validate with `isTime`, convert with `parseTime`/`toMinutes` from `@repo/domain`.
- `FileField({ label, purpose, value: FileRef|null, onChange, help?, optional?, full?, accept?, subjectUserId?, error? })` — checks type/size with the server's messages, uploads immediately, shows "Attached: {name}. Choose a file to replace it.".

**Overlays**

- URL dialogs: default-export a component taking `DialogRouteProps` (`@/app/dialog-url`: `{ d, params, onClose }`) and render `Dialog({ title, sub?, wide?, onClose, onSubmit?, footer?, children })` (the body is a `noValidate` form; `onSubmit` gets the event with default prevented). Return `null` when the user may not see it. Special panels (notifications `.back.clear .dlg.npop`, search `aria-label`) use `DialogFrame({ onClose, className, backClassName?, role?, labelledBy?, label?, describedBy?, children })`.
- Links to dialogs: `useDialog().href('correct', { id })` → `<current path>?d=correct&id=…`; `useDialog().close()`.
- `useConfirm()` (`design/confirm-context`) → `confirm({ title, text, yes, cls? }) : Promise<boolean>` (`cls` default `danger`).
- `useToast()` (`design/toast-context`) → `toast(message)`.
- `useOwnActions(on)` (`@/app/shell-context`): the leave request page calls it with "can decide" to hide the tab bar.

**Data & charts**

- `Table({ columns: {label, className?, hidden?}[], rows: {key, cells, href?, className?}[], empty?, cardsOnPhone?=true, className? })`; a cell is a node or `{ content, className? }` (defaults to the column class). Rows with `href` open on click anywhere except their own controls.
- `Kpi({ label, value, note?, children? })`, `Pill({ label, value, of? })`, `Keys({ items: [cls,text][] })`, `Meter({ parts: [cls,value,name,shown?][], total, label })`, `ColumnChart({ items: {l,name?,tip,top?,parts}[], max, ticks, fmt?, refLine?, h?, every? })`, `HBars({ rows: [label,value,shown][] })`, `AsTable({ columns, rows: string[][] })` ("View as table"), `tip(value,label)` attributes for the global tooltip.
- `MonthGrid({ month, today, weekdays?: 'long'|'short', dayClass?, renderDay? })` (`out`/`today` automatic; add `off`/`hol`/`req` via `dayClass`), `PhoneCalendar({ month, today, selected, onSelect, items, holidays })`, `monthWeeks(month)` (`design/calendar-days`).

**Session, clock, queries**

- `useSession()`, `useActor()`, `useAuth()` from `@/features/auth`.
- `useNowSeconds()`, `useNowMinutes()`, `useToday()` from `@/lib/clock`; `useHolidays(from, to)` → `Map<date,name>` from `@/lib/holidays`.
- Keys: build under `queryKeys.<root>` (`@/lib/query-keys`). Mutations: `useDomainMutation(domain, fn, options?)` applies the §6.5 invalidation (`attendance` | `leave` | `people` | `calendar`, plus notifications and navCounts).
- Files: `uploadFile(purpose, file, extra?)`, `fileUrl(id)`; `apiRequest` accepts a `FormData` body (WP2 `PUT /me/avatar`).
- Tests: `renderWithApp(ui, { user?, path?, auth? })`, `makeUser(over)`, `stubApi(routes)` (unknown paths 404), `LocationProbe` in `@/lib/test-utils`.

## Placeholders and stubs

Page files take no props except `MyLeavePage({ applying?: boolean })` (`/leaves/apply` passes `applying`). `MemberFormPage` serves `/workforce/new` and `/workforce/:id/edit` (read `useParams().id`). `ReviewCorrectionDialog` serves `fixyes`/`fixno` and `DecideLeaveDialog` serves `approve`/`reject` (read `d`). Index stubs: components return `null`; hooks are typed `useQuery`s with `skipToken` (never fetch) under keys `[...queryKeys.attendance,'today']`, `'month',userId,month`, `'workforce'`, `'workforce','clock'`; `[...queryKeys.leave,'overview',userId]`, `'queue'`; `queryKeys.departments`; `[...queryKeys.people,'reports']`. Replace them; keep the names. Component props are yours to define.

**WP5**: the bell reads `GET /notifications` under `NOTIFICATIONS_KEY` (`@/app/shell-data`, = `['notifications','list']`) and uses `unread`; the notifications panel should use the same key and fetch so marking read updates the dot. `GET /nav-counts` is read under `queryKeys.navCounts`.

## Requests for files WP1 does not own

- `.prettierignore` (root): add `apps/web/src/styles/*.css` except `app.css` — i.e. the lines `apps/web/src/styles/styles.css`, `apps/web/src/styles/charts.css`, `apps/web/src/styles/leave.css`, `apps/web/src/styles/tasky.css` — so the verbatim prototype CSS is not reformatted (otherwise `pnpm format:check` fails on them).
- WP6: remove `tailwindcss` and `@tailwindcss/vite` from `apps/web/package.json` (no longer imported).

## Open issues

- The shell was not checked visually against a running API (no backend for `/auth/me` here); only the login page was compared in a browser. Side-by-side shell screenshots at 1280/390 px are left for WP7/E2E.
- The Google overlay has not been tried with a real client ID in a browser; clicks in the few pixels above/below Google's 40 px button do not reach it.
- `useHolidays` fetches per visible month while a date picker is open (cached 1 h); fine for < 50 people.
