-- Complete the issuer-first synthetic identity migration across all persisted TEI market layers.
-- This changes identifiers only. It does not change observations, source classification, or rights.
create temporary table tei_synthetic_identity_map (
  old_code text primary key,
  new_code text not null unique
) on commit drop;

insert into tei_synthetic_identity_map (old_code, new_code) values
  ('SYNTH01', 'NMB-SIM'),
  ('SYNTH02', 'CRDB-SIM'),
  ('SYNTH03', 'TBL-SIM'),
  ('SYNTH04', 'VODA-SIM'),
  ('SYNTH05', 'DSE-SIM'),
  ('SYNTH06', 'DCB-SIM'),
  ('SYNTH07', 'EABL-SIM'),
  ('SYNTH08', 'JHL-SIM'),
  ('SYNTH09', 'KA-SIM'),
  ('SYNTH10', 'KCB-SIM'),
  ('SYNTH11', 'MBP-SIM'),
  ('SYNTH12', 'NICO-SIM'),
  ('SYNTH13', 'NMG-SIM'),
  ('SYNTH14', 'PAL-SIM'),
  ('SYNTH15', 'SWIS-SIM'),
  ('SYNTH16', 'TCPLC-SIM'),
  ('SYNTH17', 'TOL-SIM'),
  ('SYNTH18', 'TTP-SIM'),
  ('SYNTH19', 'SWALA-SIM'),
  ('SYNTH20', 'USL-SIM'),
  ('SYNTH21', 'MKCB-SIM'),
  ('SYNTH22', 'MCB-SIM'),
  ('SYNTH23', 'YETU-SIM'),
  ('SYNTH24', 'MUCOBA-SIM'),
  ('SYNTH25', 'AFRIPRISE-SIM'),
  ('SYNTH26', 'JATU-SIM'),
  ('SYNTH27', 'TCC-SIM'),
  ('SYNTH28', 'TPCC-SIM'),
  ('SYNTH29', 'TEI-SIM-29'),
  ('SYNTH30', 'TEI-SIM-30'),
  ('SYNTH31', 'TEI-SIM-31'),
  ('SYNTH32', 'TEI-SIM-32'),
  ('SYNTH33', 'TEI-SIM-33'),
  ('SYNTH34', 'TEI-SIM-34'),
  ('SYNTH35', 'TEI-SIM-35'),
  ('SYNTH36', 'TEI-SIM-36'),
  ('SYNTH37', 'TEI-SIM-37'),
  ('SYNTH38', 'TEI-SIM-38'),
  ('SYNTH39', 'TEI-SIM-39'),
  ('SYNTH40', 'TEI-SIM-40');

do $$
declare
  synthetic_source_id uuid;
  collisions bigint;
begin
  select id into synthetic_source_id
  from public.tei_market_data_sources
  where source_code = 'TEI_SYNTHETIC_DEMO';

  if synthetic_source_id is null then
    raise exception 'TEI_SYNTHETIC_DEMO source is missing; refusing identity migration';
  end if;

  select
    (select count(*) from public.tei_equity_daily_bars b
      join tei_synthetic_identity_map m on m.new_code = b.instrument_code
      where b.source_id = synthetic_source_id)
    +
    (select count(*) from public.tei_analytics_equity_daily_bars b
      join tei_synthetic_identity_map m on m.new_code = b.instrument_code
      where b.source_id = synthetic_source_id)
    +
    (select count(*) from public.tei_equity_market_cap_snapshots c
      join tei_synthetic_identity_map m on m.new_code = c.instrument_code
      where c.source_id = synthetic_source_id)
    +
    (select count(*) from public.tei_analytics_equity_market_caps c
      join tei_synthetic_identity_map m on m.new_code = c.instrument_code
      where c.source_id = synthetic_source_id)
  into collisions;

  if collisions > 0 then
    raise exception 'Found % destination-code rows already in TEI_SYNTHETIC_DEMO; refusing possible duplicate merge', collisions;
  end if;
end $$;

update public.tei_equity_daily_bars b
set instrument_code = m.new_code,
    source_record_reference = replace(b.source_record_reference, m.old_code, m.new_code)
from tei_synthetic_identity_map m
join public.tei_market_data_sources s on s.source_code = 'TEI_SYNTHETIC_DEMO'
where b.source_id = s.id and b.instrument_code = m.old_code;

update public.tei_analytics_equity_daily_bars b
set instrument_code = m.new_code,
    source_record_reference = replace(b.source_record_reference, m.old_code, m.new_code)
from tei_synthetic_identity_map m
join public.tei_market_data_sources s on s.source_code = 'TEI_SYNTHETIC_DEMO'
where b.source_id = s.id and b.instrument_code = m.old_code;

update public.tei_equity_market_cap_snapshots c
set instrument_code = m.new_code,
    source_record_reference = replace(c.source_record_reference, m.old_code, m.new_code)
from tei_synthetic_identity_map m
join public.tei_market_data_sources s on s.source_code = 'TEI_SYNTHETIC_DEMO'
where c.source_id = s.id and c.instrument_code = m.old_code;

update public.tei_analytics_equity_market_caps c
set instrument_code = m.new_code,
    source_record_reference = replace(c.source_record_reference, m.old_code, m.new_code)
from tei_synthetic_identity_map m
join public.tei_market_data_sources s on s.source_code = 'TEI_SYNTHETIC_DEMO'
where c.source_id = s.id and c.instrument_code = m.old_code;

update public.tei_market_data_coverage c
set series_code = m.new_code
from tei_synthetic_identity_map m
where c.source_code = 'TEI_SYNTHETIC_DEMO'
  and c.series_code = m.old_code;
