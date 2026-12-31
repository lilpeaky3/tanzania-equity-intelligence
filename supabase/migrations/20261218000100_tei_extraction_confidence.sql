-- Persist explainable extraction confidence without changing prior candidate history.
-- Apply only after the migration has been reviewed and approved for the target database.
alter table public.tei_observation_candidates
    add column if not exists extraction_confidence numeric(5,4);

alter table public.tei_observation_candidates
    drop constraint if exists tei_observation_candidates_extraction_confidence_check;

alter table public.tei_observation_candidates
    add constraint tei_observation_candidates_extraction_confidence_check
    check (
        extraction_confidence is null
        or extraction_confidence between 0 and 1
    );

comment on column public.tei_observation_candidates.extraction_confidence is
    'Heuristic extraction confidence in [0,1]; informational only and never an approval decision.';
