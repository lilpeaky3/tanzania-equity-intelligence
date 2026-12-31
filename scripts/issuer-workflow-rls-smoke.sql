\set ON_ERROR_STOP on

CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE
AS $auth$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$auth$;
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;

INSERT INTO auth.users (id) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');

\i supabase/migrations/20261208000200_tei_issuer_workflow_governance.sql
\i supabase/migrations/20261208000300_tei_issuer_review_maker_checker.sql
\i supabase/migrations/20261208000400_tei_issuer_review_workflow_hardening.sql
\i supabase/migrations/20261218000100_tei_extraction_confidence.sql

INSERT INTO public.tei_role_assignments(user_id,role,issuer_code) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','analyst','TBL'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','analyst','NMB'),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','data_admin',null);

INSERT INTO public.tei_issuer_reports
 (id,issuer_code,title,period_type,period_start,period_end,reporting_currency,registered_by)
VALUES
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','TBL','TBL annual report','annual','2025-01-01','2025-12-31','TZS','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','NMB','NMB annual report','annual','2025-01-01','2025-12-31','TZS','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

-- TBL-only analyst must not discover or read NMB report rows.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
DO $test$
BEGIN
 IF (SELECT count(*) FROM public.tei_issuer_reports) <> 1 THEN
   RAISE EXCEPTION 'TBL analyst should see exactly one issuer report';
 END IF;
 IF EXISTS (SELECT 1 FROM public.tei_issuer_reports WHERE issuer_code <> 'TBL') THEN
   RAISE EXCEPTION 'TBL analyst crossed issuer boundary';
 END IF;
 IF (SELECT count(*) FROM public.tei_role_assignments) <> 1 THEN
   RAISE EXCEPTION 'user should only read own role assignments';
 END IF;
 IF has_table_privilege(current_user,'public.tei_issuer_reports','INSERT')
    OR has_table_privilege(current_user,'public.tei_issuer_reports','UPDATE')
    OR has_table_privilege(current_user,'public.tei_issuer_reports','DELETE') THEN
   RAISE EXCEPTION 'browser role unexpectedly has issuer report write privileges';
 END IF;
END
$test$;
RESET ROLE;

-- NMB-only analyst must not discover or read TBL report rows.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',false);
DO $test$
BEGIN
 IF (SELECT count(*) FROM public.tei_issuer_reports) <> 1
    OR EXISTS (SELECT 1 FROM public.tei_issuer_reports WHERE issuer_code <> 'NMB') THEN
   RAISE EXCEPTION 'NMB analyst crossed issuer boundary';
 END IF;
END
$test$;
RESET ROLE;

-- A global data administrator can see both issuers.
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',false);
DO $test$
BEGIN
 IF (SELECT count(*) FROM public.tei_issuer_reports) <> 2 THEN
   RAISE EXCEPTION 'global data administrator should see both issuer reports';
 END IF;
END
$test$;
RESET ROLE;

DO $test$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM information_schema.columns
   WHERE table_schema='public'
     AND table_name='tei_observation_candidates'
     AND column_name='extraction_confidence'
 ) THEN
   RAISE EXCEPTION 'extraction confidence migration did not add its column';
 END IF;
END
$test$;

-- Browser roles must not receive direct table access; RLS is enabled.
DO $test$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY[
  'tei_role_assignments','tei_issuer_reports','tei_evidence_artifacts',
  'tei_extraction_runs','tei_observation_candidates',
  'tei_observation_revisions','tei_candidate_validation_reports',
  'tei_review_decisions','tei_workflow_audit_events'
 ] LOOP
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=('public.'||t)::regclass) THEN
   RAISE EXCEPTION 'RLS missing on %',t;
  END IF;
  IF has_table_privilege('anon','public.'||t,'SELECT')
     OR has_table_privilege('anon','public.'||t,'INSERT')
     OR has_table_privilege('anon','public.'||t,'UPDATE')
     OR has_table_privilege('anon','public.'||t,'DELETE') THEN
   RAISE EXCEPTION 'anon unexpectedly has privileges on %',t;
  END IF;
 END LOOP;
END
$test$;

\echo 'Issuer workflow RLS and issuer-scope smoke tests passed.'
