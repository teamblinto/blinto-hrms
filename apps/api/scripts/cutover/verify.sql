-- HRMS V2 cut-over verification (SPEC §2.4). Generic: no names, emails or employee codes.
--
-- Read-only. Runs unchanged on the V1 schema ("before") and on the V2 schema ("after");
-- the phase is detected from the columns present. Every result is ordered and contains no
-- clock-dependent values, so `diff before.txt after.txt` shows only real changes.
--
--   psql -X -v ON_ERROR_STOP=1 -P pager=off -d <db> -f verify.sql > verify-<phase>.txt
--
-- Labels follow SPEC §2.4 (V-C1 …). "expect" states the pass condition.

\set QUIET on
\pset footer off
\pset null '<null>'
BEGIN READ ONLY;

SELECT EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'users'
                  AND column_name = 'employment_type') AS is_v2 \gset
SELECT COALESCE((SELECT timezone FROM organization_settings LIMIT 1), 'Asia/Dhaka') AS tz \gset

-- The few expressions that differ between the schemas. Everything else is one query.
\if :is_v2
  \set lr_type 'r.leave_type'
\else
  \set lr_type '(SELECT upper(t.code) FROM leave_types t WHERE t.id = r.charged_leave_type_id)'
\endif
-- V1 → V2 leave status map (SPEC §2.3). Identity on V2 values, so both phases print V2 names.
\set lr_status '(CASE r.status::text WHEN $$PENDING$$ THEN $$PENDING_FINAL$$ WHEN $$CANCELLED$$ THEN $$WITHDRAWN$$ ELSE r.status::text END)'

\echo '== META'
SELECT CASE WHEN :'is_v2' = 't' THEN 'V2' ELSE 'V1' END AS schema_phase, :'tz' AS timezone;
SELECT count(*) AS migrations, (SELECT name FROM migrations ORDER BY timestamp DESC LIMIT 1) AS last_migration FROM migrations;

\echo '== V-C1 exact row counts (expect: after >= before for every V1 table; dead tables equal)'
SELECT c.relname AS table_name,
       (xpath('/row/n/text()',
              query_to_xml(format('SELECT count(*) AS n FROM public.%I', c.relname), false, true, '')))[1]::text::bigint AS row_count
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
 ORDER BY 1;

\echo '== V-H1 whole-row checksum per table (expect: equal for every table V2 does not alter)'
-- Altered tables (users, departments, attendance_records, leave_requests, company_events,
-- migrations) change here by design; V-H2 checks their kept columns instead.
SELECT c.relname AS table_name,
       (xpath('/row/h/text()',
              query_to_xml(format('SELECT md5(COALESCE(string_agg(t::text, E''\n'' ORDER BY t::text), '''')) AS h FROM public.%I t',
                                  c.relname), false, true, '')))[1]::text AS row_md5
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
 ORDER BY 1;

\echo '== V-H2 checksums of kept columns of altered tables (expect: equal before/after migration)'
SELECT 'users (id, code, email, names, dept, hr number, created)' AS what,
       md5(string_agg(concat_ws('|', id, employee_code, lower(email), first_name, last_name,
                                department_id, employee_id, created_at), E'\n' ORDER BY id)) AS md5
  FROM users
UNION ALL
SELECT 'users (role, status, password, google)',
       md5(string_agg(concat_ws('|', id, role::text, status::text, password_hash, google_sub), E'\n' ORDER BY id))
  FROM users
UNION ALL
SELECT 'departments (id, name, description, active)',
       md5(string_agg(concat_ws('|', id, name, description, is_active), E'\n' ORDER BY id))
  FROM departments
UNION ALL
SELECT 'V-L4 leave_requests (id, user, dates, days, year, reason, created)',
       md5(string_agg(concat_ws('|', id, user_id, start_date, end_date, requested_days, leave_year,
                                reason, created_at), E'\n' ORDER BY id))
  FROM leave_requests
UNION ALL
SELECT 'attendance_records (id, user, date, note, created)',
       md5(string_agg(concat_ws('|', id, user_id, attendance_date, note, created_at), E'\n' ORDER BY id))
  FROM attendance_records
UNION ALL
SELECT 'attendance_records single-session days (id, in, out)',
       md5(string_agg(concat_ws('|', r.id, r.first_clock_in_at, r.last_clock_out_at), E'\n' ORDER BY r.id))
  FROM attendance_records r
 WHERE (SELECT count(*) FROM attendance_sessions s WHERE s.attendance_record_id = r.id) <= 1
   AND NOT EXISTS (SELECT 1 FROM attendance_sessions s WHERE s.attendance_record_id = r.id AND s.ended_at IS NULL)
UNION ALL
SELECT 'company_events (kept columns)',
       md5(COALESCE(string_agg(concat_ws('|', id, title, start_date, end_date, created_by_id, cancelled_at), E'\n' ORDER BY id), ''))
  FROM company_events
UNION ALL
SELECT 'migrations (V1 rows)',
       md5(string_agg(concat_ws('|', id, timestamp, name), E'\n' ORDER BY id))
  FROM migrations WHERE timestamp <= 1790700000000
ORDER BY 1;

\echo '== V-U1 users by role/status (expect: equal before/after migration; OWNER only after cut-over)'
SELECT role::text AS role, status::text AS status, count(*) FROM users GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== V-U3 employment type (before: V1 type mapped by SPEC §2.3; after: users.employment_type)'
\if :is_v2
SELECT employment_type AS mapped_type, count(*) FROM users GROUP BY 1 ORDER BY 1;
\else
SELECT CASE lower(regexp_replace(et.name, '[^a-z]', '', 'gi'))
         WHEN 'probation' THEN 'PROBATION' WHEN 'intern' THEN 'INTERN' WHEN 'internship' THEN 'INTERN'
         ELSE 'FULL_TIME' END AS mapped_type, count(*)
  FROM users u LEFT JOIN employee_types et ON et.id = u.employee_type_id
 GROUP BY 1 ORDER BY 1;
\endif
SELECT COALESCE(et.name, '<none>') AS v1_employee_type, count(*)
  FROM users u LEFT JOIN employee_types et ON et.id = u.employee_type_id
 GROUP BY 1 ORDER BY 1;

\echo '== V-U4 employee codes (expect: max code and sequence never decrease)'
SELECT max(substring(employee_code FROM '\d+$')::int) AS max_code_number,
       count(*) FILTER (WHERE employee_code IS NULL) AS without_code,
       count(*) FILTER (WHERE employee_code !~ '^[A-Z]+-\d{4,}$') AS bad_format
  FROM users;
SELECT last_value, is_called FROM employee_code_seq;

\echo '== V-K1 active API keys (expect: unchanged)'
SELECT count(*) AS active_api_keys FROM api_keys
 WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now());

\echo '== V-L1 leave requests by status, V2 names (expect: equal before/after)'
SELECT :lr_status AS status, count(*), sum(requested_days) AS days FROM leave_requests r GROUP BY 1 ORDER BY 1;

\echo '== V-L2 requests whose asked-for type differs from the charged type (expect 0)'
SELECT count(*) AS type_mismatch FROM leave_requests WHERE leave_type_id IS DISTINCT FROM charged_leave_type_id;

\echo '== V-L3 leave days by status/type/month of start (expect: equal before/after)'
SELECT :lr_status AS status, :lr_type AS leave_type, to_char(r.start_date, 'YYYY-MM') AS month,
       count(*), sum(r.requested_days) AS days
  FROM leave_requests r GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;

\echo '== V-L5 stored requested_days vs working days (Mon-Fri, active holidays excluded; half = 0.5) - informational'
SELECT :lr_status AS status, count(*) AS mismatches
  FROM leave_requests r
  CROSS JOIN LATERAL (
    SELECT count(*)::numeric AS wd FROM generate_series(r.start_date, r.end_date, interval '1 day') g(d)
     WHERE extract(isodow FROM g.d) < 6
       AND NOT EXISTS (SELECT 1 FROM holidays h WHERE h.is_active AND h.holiday_date = g.d::date)) w
 WHERE r.requested_days <> CASE WHEN r.duration_type::text = 'HALF_DAY' THEN LEAST(w.wd, 1) * 0.5 ELSE w.wd END
 GROUP BY 1 ORDER BY 1;

\echo '== LEDGER V1 balance ledger and balance rows (dead; expect: equal before/after)'
SELECT transaction_type::text AS transaction_type, count(*), sum(amount) FROM leave_balance_transactions GROUP BY 1 ORDER BY 1;
SELECT b.leave_year, upper(t.code) AS code, count(*), sum(b.allocated_days) AS allocated,
       sum(b.manual_allocated_days) AS manual, sum(b.carried_forward_days) AS carried,
       sum(b.opening_used_days) AS opening_used
  FROM leave_balances b JOIN leave_types t ON t.id = b.leave_type_id GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== V-A1 attendance by month/V1 status (expect: counts equal; clock-outs drop only by V-A2 open sessions)'
SELECT to_char(attendance_date, 'YYYY-MM') AS month, COALESCE(attendance_status::text, '<none>') AS v1_status,
       count(*) AS records, count(first_clock_in_at) AS with_in, count(last_clock_out_at) AS with_out,
       sum(total_work_seconds) AS v1_work_seconds,
       sum(extract(epoch FROM last_clock_out_at - first_clock_in_at))::bigint AS in_to_out_seconds
  FROM attendance_records GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== V-A2 records not equal to first-in/last-out of their sessions (expect 0 after migration)'
SELECT count(*) FILTER (WHERE r.first_clock_in_at IS DISTINCT FROM s.first_in) AS in_differs,
       count(*) FILTER (WHERE NOT s.has_open AND r.last_clock_out_at IS DISTINCT FROM s.last_out) AS out_differs,
       count(*) FILTER (WHERE s.has_open AND r.last_clock_out_at IS NOT NULL) AS open_but_has_out,
       count(*) FILTER (WHERE s.has_open) AS records_with_open_session,
       count(*) FILTER (WHERE s.n > 1) AS multi_session_records
  FROM attendance_records r
  JOIN (SELECT attendance_record_id, count(*) AS n, min(started_at) AS first_in, max(ended_at) AS last_out,
               bool_or(ended_at IS NULL) AS has_open
          FROM attendance_sessions GROUP BY 1) s ON s.attendance_record_id = r.id;

\echo '== V-X1 orphans (expect 0)'
SELECT 'leave_requests.user_id' AS ref, count(*) FROM leave_requests x WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = x.user_id)
UNION ALL SELECT 'attendance_records.user_id', count(*) FROM attendance_records x WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = x.user_id)
UNION ALL SELECT 'attendance_sessions.record', count(*) FROM attendance_sessions x WHERE NOT EXISTS (SELECT 1 FROM attendance_records r WHERE r.id = x.attendance_record_id)
UNION ALL SELECT 'leave_balances.user_id', count(*) FROM leave_balances x WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = x.user_id)
UNION ALL SELECT 'leave_balance_transactions.user_id', count(*) FROM leave_balance_transactions x WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = x.user_id)
UNION ALL SELECT 'leave_balance_transactions.request', count(*) FROM leave_balance_transactions x WHERE x.leave_request_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM leave_requests r WHERE r.id = x.leave_request_id)
UNION ALL SELECT 'sessions.user_id', count(*) FROM sessions x WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id = x.user_id)
UNION ALL SELECT 'users.department_id', count(*) FROM users x WHERE x.department_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM departments d WHERE d.id = x.department_id)
UNION ALL SELECT 'active users without department', count(*) FROM users WHERE status::text = 'ACTIVE' AND department_id IS NULL
ORDER BY 1;

\if :is_v2
\echo '== V2 ONLY ======================================================'

\echo '== V-U2 users missing a required V2 value (expect 0)'
SELECT count(*) AS missing FROM users
 WHERE employee_code IS NULL OR joined_on IS NULL OR employment_type IS NULL OR employment_type_since IS NULL
    OR (employment_type <> 'FULL_TIME' AND trial_ends_on IS NULL);

\echo '== V-U5 accounts (expect after cut-over: OWNER = 1; system accounts as configured)'
SELECT role, status, is_system_account, employment_type, count(*) FROM users GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;

\echo '== V-D1 department leads breaking the SPEC §1.2 invariant (expect 0)'
SELECT count(*) AS bad_leads FROM departments d JOIN users u ON u.id = d.lead_user_id
 WHERE u.status <> 'ACTIVE' OR u.is_system_account OR u.employment_type <> 'FULL_TIME'
    OR u.department_id IS DISTINCT FROM d.id OR u.joined_on > (now() AT TIME ZONE :'tz')::date;
SELECT count(*) FILTER (WHERE lead_user_id IS NOT NULL) AS departments_with_lead,
       count(*) FILTER (WHERE is_active) AS active_departments,
       (SELECT count(*) FROM department_lead_changes) AS lead_change_rows
  FROM departments;

\echo '== V-O1 office time versions (expect: one per distinct default-policy effective date; 0 unresolved days)'
SELECT count(*) AS office_time_versions,
       (SELECT count(DISTINCT v.effective_from) FROM attendance_policy_versions v
          JOIN attendance_policies p ON p.id = v.policy_id AND p.is_default) AS v1_default_policy_dates,
       (SELECT count(*) FROM attendance_records r
         WHERE NOT EXISTS (SELECT 1 FROM office_time_versions o WHERE o.effective_from <= r.attendance_date)) AS unresolved_days
  FROM office_time_versions;
SELECT effective_from, start_minute, end_minute, break_start_minute, break_end_minute, grace_minutes,
       latest_arrival_minute, monthly_late_limit
  FROM office_time_versions ORDER BY effective_from;

\echo '== V-A3 V1 on-time (ON_TIME/BUFFER) vs V2 arrival <= start + grace (expect 0 mismatches)'
SELECT r.attendance_status::text AS v1_status,
       count(*) FILTER (WHERE (m.arrival <= o.start_minute + o.grace_minutes) <> (r.attendance_status::text IN ('ON_TIME', 'BUFFER'))) AS mismatches,
       count(*) AS records
  FROM attendance_records r
  CROSS JOIN LATERAL (SELECT (extract(hour FROM r.first_clock_in_at AT TIME ZONE :'tz') * 60
                              + extract(minute FROM r.first_clock_in_at AT TIME ZONE :'tz'))::int AS arrival) m
  CROSS JOIN LATERAL (SELECT * FROM office_time_versions o WHERE o.effective_from <= r.attendance_date
                       ORDER BY o.effective_from DESC LIMIT 1) o
 WHERE r.first_clock_in_at IS NOT NULL AND r.attendance_status IS NOT NULL
 GROUP BY 1 ORDER BY 1;

\echo '== V-A4 clock sources (expect: V1 for every migrated timestamp)'
SELECT clock_in_source, COALESCE(clock_out_source, '<none>') AS clock_out_source, count(*)
  FROM attendance_records GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== V-L6 V2 request columns (expect: every non-draft has applied_on; decided rows have rules_version_id)'
SELECT status, leave_type, half, count(*) AS n,
       count(*) FILTER (WHERE applied_on IS NULL) AS no_applied_on,
       count(*) FILTER (WHERE rules_version_id IS NOT NULL) AS with_rules,
       count(*) FILTER (WHERE final_by_id IS NOT NULL) AS with_final_by,
       count(*) FILTER (WHERE excused_at IS NOT NULL) AS excused
  FROM leave_requests GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;

\echo '== V-B0 leave_year_balances rows'
SELECT leave_year, leave_type, source, count(*), sum(entitled_days) AS entitled,
       sum(opening_used_days) AS opening_used, sum(carried_days) AS carried
  FROM leave_year_balances GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
\endif

\echo '== V-B1 2026 balances: V1 rule (balance-arithmetic.ts) per active non-system user and type'
-- V1: allocated = manual ?? (accrues ? accrued : (qualifying && probation_default ? probation_default : default));
--     remaining = allocated + carried + adjustments - (approved charged days + opening used).
-- V2 (after only): (entitled ?? rules) + carried - opening_used - approved days with start in 2026.
-- Expect after cut-over: diff = 0 for every FULL_TIME row (|diff| <= 0.01).
\if :is_v2
  \set v2_cols ', v2.v2_left, round(v2.v2_left - v1.remaining, 2) AS diff'
  \set v2_join 'LEFT JOIN LATERAL (SELECT COALESCE(y.entitled_days, (SELECT (rules->$$entitlement$$->>v1.code)::numeric FROM leave_rule_versions ORDER BY version DESC LIMIT 1)) + COALESCE(y.carried_days, 0) - COALESCE(y.opening_used_days, 0) - COALESCE((SELECT sum(q.requested_days) FROM leave_requests q WHERE q.user_id = v1.user_id AND q.status = $$APPROVED$$ AND q.leave_type = v1.code AND extract(year FROM q.start_date) = 2026), 0) AS v2_left FROM (SELECT 1) one LEFT JOIN leave_year_balances y ON y.user_id = v1.user_id AND y.leave_year = 2026 AND y.leave_type = v1.code) v2 ON true'
  \set emp_col 'u.employment_type'
  \set active_filter 'u.status = $$ACTIVE$$ AND NOT u.is_system_account'
\else
  \set v2_cols ''
  \set v2_join ''
  \set emp_col '(SELECT et.name FROM employee_types et WHERE et.id = u.employee_type_id)'
  \set active_filter 'u.status::text = $$ACTIVE$$'
\endif
WITH lt AS (
  SELECT t.id, upper(t.code) AS code, t.default_days, t.probation_default_days,
         COALESCE(t.accrual_working_days, 0) > 0 AS accrues
    FROM leave_types t WHERE upper(t.code) IN ('ANNUAL', 'CASUAL', 'SICK')
), v1 AS (
  SELECT u.id AS user_id, u.employee_code, :emp_col AS employment, lt.code,
         EXISTS (SELECT 1 FROM employee_type_leave_types x WHERE x.employee_type_id = u.employee_type_id) AS qualifying,
         COALESCE(b.manual_allocated_days,
                  CASE WHEN lt.accrues THEN COALESCE(b.allocated_days, 0)
                       WHEN EXISTS (SELECT 1 FROM employee_type_leave_types x WHERE x.employee_type_id = u.employee_type_id)
                            AND lt.probation_default_days IS NOT NULL THEN lt.probation_default_days
                       ELSE lt.default_days END) AS allocated,
         COALESCE(b.carried_forward_days, 0) AS carried,
         COALESCE((SELECT sum(x.amount) FROM leave_balance_transactions x
                    WHERE x.user_id = u.id AND x.leave_type_id = lt.id AND x.leave_year = 2026
                      AND x.transaction_type::text = 'ADJUSTMENT'), 0) AS adjustments,
         COALESCE((SELECT sum(r.requested_days) FROM leave_requests r
                    WHERE r.user_id = u.id AND r.charged_leave_type_id = lt.id AND r.leave_year = 2026
                      AND r.status::text = 'APPROVED'), 0) AS approved,
         COALESCE(b.opening_used_days, 0) AS opening_used
    FROM users u CROSS JOIN lt
    LEFT JOIN leave_balances b ON b.user_id = u.id AND b.leave_type_id = lt.id AND b.leave_year = 2026
   WHERE :active_filter
     -- V1 shows a qualifying (probation/intern) employee only the types open to them.
     AND (NOT EXISTS (SELECT 1 FROM employee_type_leave_types x WHERE x.employee_type_id = u.employee_type_id)
          OR EXISTS (SELECT 1 FROM employee_type_leave_types x WHERE x.employee_type_id = u.employee_type_id AND x.leave_type_id = lt.id))
)
SELECT v1.employee_code, v1.employment, v1.code, v1.allocated, v1.carried, v1.adjustments, v1.approved,
       v1.opening_used, v1.allocated + v1.carried + v1.adjustments - v1.approved - v1.opening_used AS remaining :v2_cols
  FROM (SELECT v1.*, allocated + carried + adjustments - approved - opening_used AS remaining FROM v1) v1
  :v2_join
 ORDER BY 1, 3;

ROLLBACK;
