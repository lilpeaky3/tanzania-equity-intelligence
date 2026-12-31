-- 1. Licensed data stops being usable the moment its agreement ends.
-- 2. Every change to a source's rights is recorded and cannot be edited.
-- 3. Browser roles lose table rights they never needed.

-- ---------- 1. Agreement details and expiry ----------
alter table public.tei_market_data_sources
  add column if not exists agreement_reference text check (length(agreement_reference) between 3 and 200),
  add column if not exists rights_approved_by text check (length(rights_approved_by) between 2 and 200),
  add column if not exists rights_expires_at timestamptz;

alter table public.tei_market_data_sources
  drop constraint if exists tei_licensed_source_needs_agreement,
  add constraint tei_licensed_source_needs_agreement check (
    rights_status <> 'permitted'
    or source_type not in ('exchange', 'licensed_vendor')
    or (agreement_reference is not null and rights_approved_by is not null and rights_expires_at is not null)
  );

-- Every view that checks "permitted" now also checks the end date.
do $$
declare
  v record;
  body text;
begin
  for v in
    select c.oid, c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
      and pg_get_viewdef(c.oid) like '%s.rights_status = ''permitted''::text%'
      and pg_get_viewdef(c.oid) not like '%rights_expires_at%'
  loop
    body := replace(pg_get_viewdef(v.oid), '(s.rights_status = ''permitted''::text)',
      '((s.rights_status = ''permitted''::text) and (s.rights_expires_at is null or s.rights_expires_at > now()))');
    body := regexp_replace(body, '(GROUP BY [^\n)]*s\.permitted_uses)', '\1, s.rights_expires_at', 'g');
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v.relname, body);
  end loop;
end $$;

-- ---------- 2. Rights history ----------
create table if not exists public.tei_market_data_rights_log (
  id bigint generated always as identity primary key,
  -- No foreign key: the history stays even if a source is removed.
  source_id uuid not null,
  source_code text not null,
  changed_at timestamptz not null default now(),
  changed_by text not null default current_user,
  rights_before jsonb,
  rights_after jsonb
);
create index if not exists tei_market_data_rights_log_source_idx
  on public.tei_market_data_rights_log (source_id, changed_at desc);
alter table public.tei_market_data_rights_log enable row level security;

create or replace function public.tei_log_rights_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  keys text[] := array['rights_status','terms_version','terms_url','rights_reviewed_at','permitted_uses',
                       'rights_review_notes','agreement_reference','rights_approved_by','rights_expires_at'];
  before jsonb := (select jsonb_object_agg(key, value) from jsonb_each(to_jsonb(old)) where key = any(keys));
  after jsonb := (select jsonb_object_agg(key, value) from jsonb_each(to_jsonb(new)) where key = any(keys));
begin
  if before is distinct from after then
    insert into public.tei_market_data_rights_log (source_id, source_code, changed_by, rights_before, rights_after)
    values (coalesce(new.id, old.id), coalesce(new.source_code, old.source_code), session_user, before, after);
  end if;
  return null;
end $$;
drop trigger if exists tei_market_data_sources_log_rights on public.tei_market_data_sources;
create trigger tei_market_data_sources_log_rights
  after insert or update or delete on public.tei_market_data_sources
  for each row execute function public.tei_log_rights_change();

create or replace function public.tei_reject_rights_log_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'The rights history cannot be changed.';
end $$;
drop trigger if exists tei_market_data_rights_log_locked on public.tei_market_data_rights_log;
create trigger tei_market_data_rights_log_locked
  before update or delete or truncate on public.tei_market_data_rights_log
  for each statement execute function public.tei_reject_rights_log_change();

-- ---------- 3. Least privilege ----------
-- Row rules already blocked these writes. Removing the grants means a mistake in
-- one rule can no longer open a table. TRUNCATE ignores row rules altogether.
do $$
declare
  t record;
begin
  for t in
    select c.oid::regclass as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
  loop
    execute format('revoke insert, update, delete, truncate, references, trigger on %s from anon', t.name);
    execute format('revoke truncate, references, trigger on %s from authenticated', t.name);
  end loop;
end $$;
revoke all on public.tei_market_data_rights_log from anon, authenticated;
revoke all on function public.tei_log_rights_change(), public.tei_reject_rights_log_change() from public, anon, authenticated;

-- New tables start closed. A migration must grant what a feature needs.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke truncate, references, trigger on tables from authenticated;
