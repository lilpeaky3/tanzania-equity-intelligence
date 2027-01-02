-- Records a signed DSE agreement. Replace every value written in CAPITALS first.
update public.tei_market_data_sources
   set rights_status = 'permitted',
       agreement_reference = 'AGREEMENT NUMBER',
       terms_version = 'VERSION OR DATE OF THE TERMS',
       rights_approved_by = 'NAME OF THE PERSON WHO APPROVED IT',
       rights_reviewed_at = now(),
       rights_expires_at = 'YYYY-MM-DD',
       permitted_uses = array['analytics']  -- only what the agreement grants. Pages show DSE prices only with 'display'
 where source_code = 'DSE_OFFICIAL';
