-- Shows the generated sample prices again after sample-data-hide.sql.
update public.tei_market_data_sources
   set rights_status = 'permitted'
 where source_code = 'TEI_SYNTHETIC_DEMO';
