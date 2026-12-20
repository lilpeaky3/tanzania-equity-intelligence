-- Isolated, clearly classified synthetic source for TEI demonstrations.
-- This source is permitted only for internal analytics demonstrations; it is
-- never an exchange source and must never be described as official DSE data.
insert into public.tei_market_data_sources
  (id, source_code, display_name, source_type, rights_status, terms_version,
   rights_reviewed_at, permitted_uses, rights_review_notes)
values
  ('b2a2f8d1-5c77-4d7c-9f5a-202612200001', 'TEI_SYNTHETIC_DEMO',
   'TEI Generated Synthetic Market Demonstration Dataset',
   'manual_research', 'permitted', 'tei-generated-synthetic-v1',
   now(), array['analytics','internal_demo'],
   'Self-generated deterministic test observations. Not DSE data, not exchange-reported, not suitable for investment decisions or external market-data distribution.')
on conflict (source_code) do update set
  display_name = excluded.display_name,
  source_type = excluded.source_type,
  rights_status = excluded.rights_status,
  terms_version = excluded.terms_version,
  rights_reviewed_at = excluded.rights_reviewed_at,
  permitted_uses = excluded.permitted_uses,
  rights_review_notes = excluded.rights_review_notes;
