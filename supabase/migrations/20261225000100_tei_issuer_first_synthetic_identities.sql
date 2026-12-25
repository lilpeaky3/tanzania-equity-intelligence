-- Rename only TEI's generated demo identifiers; preserve the synthetic source.
-- No DSE/BOT observations are created or reclassified by this migration.
with code_map(old_code, new_code) as (
  values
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
  ('SYNTH40', 'TEI-SIM-40')
)
update public.tei_equity_daily_bars as b
set instrument_code = m.new_code,
    source_record_reference = replace(b.source_record_reference, m.old_code, m.new_code)
from code_map as m
join public.tei_market_data_sources as s
  on s.source_code = 'TEI_SYNTHETIC_DEMO'
where b.source_id = s.id
  and b.instrument_code = m.old_code
  and not exists (
    select 1
    from public.tei_equity_daily_bars as existing
    where existing.source_id = b.source_id
      and existing.instrument_code = m.new_code
      and existing.trade_date = b.trade_date
  );

-- If a target row was already imported, discard only its old synthetic duplicate.
with code_map(old_code, new_code) as (
  values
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
  ('SYNTH40', 'TEI-SIM-40')
)
delete from public.tei_equity_daily_bars as b
using code_map as m, public.tei_market_data_sources as s
where s.source_code = 'TEI_SYNTHETIC_DEMO'
  and b.source_id = s.id
  and b.instrument_code = m.old_code
  and exists (
    select 1
    from public.tei_equity_daily_bars as existing
    where existing.source_id = b.source_id
      and existing.instrument_code = m.new_code
      and existing.trade_date = b.trade_date
  );
