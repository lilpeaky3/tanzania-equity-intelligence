-- Hides TEI's generated sample prices from every market-data view. Nothing is deleted.
update public.tei_market_data_sources
   set rights_status = 'restricted'
 where source_code = 'TEI_SYNTHETIC_DEMO';
