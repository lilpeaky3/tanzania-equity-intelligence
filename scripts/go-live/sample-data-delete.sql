-- Deletes every stored sample row for good. DSE rows and the rights history are not touched.
-- Run sample-data-hide.sql first and use TEI for a few days. The samples can be exported again from
-- the DSE Data Sandbox and imported, so this can be undone by hand.
do $$
declare
  sample uuid := (select id from public.tei_market_data_sources where source_code = 'TEI_SYNTHETIC_DEMO');
begin
  delete from public.tei_market_data_conflicts where source_id = sample;
  delete from public.tei_market_data_corporate_actions where source_id = sample;
  delete from public.tei_market_data_quotes where source_id = sample;
  delete from public.tei_equity_daily_bars where source_id = sample;
  delete from public.tei_equity_market_cap_snapshots where source_id = sample;
  delete from public.tei_index_daily_levels where source_id = sample;
  delete from public.tei_market_daily_summaries where source_id = sample;
  delete from public.tei_market_data_quarantine
   where batch_id in (select id from public.tei_market_data_import_batches where source_id = sample);
  delete from public.tei_market_data_import_batches where source_id = sample;
  delete from public.tei_market_data_ingestion_runs where source_id = sample;
  delete from public.tei_market_data_sources where id = sample;
end $$;
