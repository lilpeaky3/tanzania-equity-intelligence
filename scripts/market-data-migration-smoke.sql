\set ON_ERROR_STOP on
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $$;
\ir ../supabase/migrations/20261208000500_tei_dse_market_data_ingestion.sql
\ir ../supabase/migrations/20261208000600_tei_dse_market_capitalisation.sql
\ir ../supabase/migrations/20261208000700_tei_market_data_series_expansion.sql
\ir ../supabase/migrations/20261214000100_tei_market_data_live_ingestion.sql
\ir ../supabase/migrations/20261231120000_tei_rights_expiry_and_least_privilege.sql

DO $$
DECLARE
  source_uuid uuid := 'd5e0f6b1-2b4f-4e5c-8d30-1c8a9b4e2d10';
  batch_uuid uuid := 'd5e0f6b1-2b4f-4e5c-8d30-1c8a9b4e2d11';
  cap_batch_uuid uuid := 'd5e0f6b1-2b4f-4e5c-8d30-1c8a9b4e2d13';
  summary_batch_uuid uuid := 'd5e0f6b1-2b4f-4e5c-8d30-1c8a9b4e2d14';
  before_count bigint;
  after_count bigint;
BEGIN
  IF has_table_privilege('anon','public.tei_equity_daily_bars','SELECT')
     OR has_table_privilege('authenticated','public.tei_equity_daily_bars','SELECT') THEN
    RAISE EXCEPTION 'browser roles unexpectedly have direct market-data table access';
  END IF;
  IF has_table_privilege('anon','public.tei_market_data_quotes','SELECT')
     OR has_table_privilege('authenticated','public.tei_market_data_quotes','SELECT')
     OR has_table_privilege('anon','public.tei_market_data_ingestion_runs','SELECT')
     OR has_table_privilege('authenticated','public.tei_market_data_ingestion_runs','SELECT') THEN
    RAISE EXCEPTION 'browser roles unexpectedly have direct live-ingestion table access';
  END IF;

  INSERT INTO public.tei_market_data_import_batches
    (id,source_id,series_type,filename,content_sha256,imported_by,imported_at,
     accepted_count,quarantined_count,duplicate_count,status)
  VALUES
    (batch_uuid,source_uuid,'equity_daily_bar','smoke.csv',repeat('a',64),
     'ci-smoke',now(),1,0,0,'completed');

  INSERT INTO public.tei_equity_daily_bars
    (id,batch_id,source_id,instrument_code,trade_date,open_price,high_price,
     low_price,close_price,volume,turnover,deal_count,currency_code,
     source_record_reference,captured_at)
  VALUES
    ('d5e0f6b1-2b4f-4e5c-8d30-1c8a9b4e2d12',batch_uuid,source_uuid,'CI_TEST',
     date '2026-12-01',100,110,90,105,1000,105000,10,'TZS','ci-fixture',now());

  INSERT INTO public.tei_market_data_import_batches
    (id,source_id,series_type,filename,content_sha256,imported_by,imported_at,
     accepted_count,quarantined_count,duplicate_count,status)
  VALUES
    (cap_batch_uuid,source_uuid,'equity_market_cap','cap.csv',repeat('b',64),
     'ci-smoke',now(),1,0,0,'completed'),
    (summary_batch_uuid,source_uuid,'market_daily_summary','summary.csv',repeat('c',64),
     'ci-smoke',now(),1,0,0,'completed');

  INSERT INTO public.tei_equity_market_cap_snapshots
    (id,batch_id,source_id,instrument_code,trade_date,market_cap,currency_code,
     source_record_reference,captured_at)
  VALUES
    ('d5e0f6b1-2b4f-4e5c-8d30-1c8a9b4e2d15',cap_batch_uuid,source_uuid,'CI_TEST',
     date '2026-12-01',1000000,'TZS','ci-cap-fixture',now());

  INSERT INTO public.tei_market_daily_summaries
    (id,batch_id,source_id,trade_date,total_market_cap,domestic_market_cap,
     equity_turnover,equity_volume,equity_deal_count,currency_code,
     source_record_reference,captured_at)
  VALUES
    ('d5e0f6b1-2b4f-4e5c-8d30-1c8a9b4e2d16',summary_batch_uuid,source_uuid,
     date '2026-12-01',1000000,900000,10000,100,5,'TZS','ci-summary-fixture',now());

  SELECT count(*) INTO before_count FROM public.tei_analytics_equity_daily_bars
   WHERE instrument_code='CI_TEST';
  IF before_count <> 0 THEN RAISE EXCEPTION 'unassessed source leaked into analytics view'; END IF;
  IF EXISTS (SELECT 1 FROM public.tei_analytics_equity_market_caps WHERE instrument_code='CI_TEST')
     OR EXISTS (SELECT 1 FROM public.tei_analytics_market_daily_summaries WHERE trade_date=date '2026-12-01') THEN
    RAISE EXCEPTION 'unassessed market-cap or summary data leaked into analytics views';
  END IF;

  BEGIN
    UPDATE public.tei_market_data_sources
       SET rights_status='permitted',terms_version='ci-test-v1',rights_reviewed_at=now(),permitted_uses=ARRAY['analytics']
     WHERE id=source_uuid;
    RAISE EXCEPTION 'exchange data was permitted without an agreement';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  UPDATE public.tei_market_data_sources
     SET rights_status='permitted',terms_version='ci-test-v1',
         agreement_reference='CI-AGREEMENT',rights_approved_by='ci',rights_expires_at=now()+interval '1 day',
         rights_reviewed_at=now(),permitted_uses=ARRAY['analytics'],
         rights_review_notes='CI-only permission fixture'
   WHERE id=source_uuid;

  SELECT count(*) INTO after_count FROM public.tei_analytics_equity_daily_bars
   WHERE instrument_code='CI_TEST';
  IF after_count <> 1 THEN RAISE EXCEPTION 'permitted source missing from analytics view'; END IF;
  IF (SELECT count(*) FROM public.tei_analytics_equity_market_caps WHERE instrument_code='CI_TEST') <> 1
     OR (SELECT count(*) FROM public.tei_analytics_market_daily_summaries WHERE trade_date=date '2026-12-01') <> 1 THEN
    RAISE EXCEPTION 'permitted market-cap or summary data missing from analytics views';
  END IF;

  -- The agreement ends: the same rows must disappear from every analytics view.
  UPDATE public.tei_market_data_sources SET rights_expires_at=now()-interval '1 minute' WHERE id=source_uuid;
  IF EXISTS (SELECT 1 FROM public.tei_analytics_equity_daily_bars WHERE instrument_code='CI_TEST')
     OR EXISTS (SELECT 1 FROM public.tei_analytics_equity_market_caps WHERE instrument_code='CI_TEST')
     OR EXISTS (SELECT 1 FROM public.tei_analytics_market_daily_summaries WHERE trade_date=date '2026-12-01')
     OR EXISTS (SELECT 1 FROM public.tei_market_data_coverage WHERE source_code='DSE_OFFICIAL' AND analytics_eligible) THEN
    RAISE EXCEPTION 'expired data is still visible to analytics';
  END IF;

  IF (SELECT count(*) FROM public.tei_market_data_rights_log WHERE source_id=source_uuid) <> 2 THEN
    RAISE EXCEPTION 'rights changes were not recorded';
  END IF;
  BEGIN
    DELETE FROM public.tei_market_data_rights_log;
    RAISE EXCEPTION USING MESSAGE='rights history could be deleted', ERRCODE='ZZ001';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;

  IF EXISTS (
    SELECT 1 FROM pg_class c
     WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')
       AND (has_table_privilege('anon',c.oid,'INSERT') OR has_table_privilege('anon',c.oid,'UPDATE')
         OR has_table_privilege('anon',c.oid,'DELETE') OR has_table_privilege('anon',c.oid,'TRUNCATE')
         OR has_table_privilege('authenticated',c.oid,'TRUNCATE'))) THEN
    RAISE EXCEPTION 'browser roles can still write to a table they should not';
  END IF;
END $$;
