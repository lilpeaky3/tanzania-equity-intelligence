-- Shared request counters for rate limiting.
--
-- Serverless instances do not share memory, so a limit needs one place to count. This uses
-- the existing database. It adds one table and changes nothing else. Until it is applied,
-- the API counts per instance and logs that the shared counter is missing.
--
-- "bucket" is a SHA-256 of the limit name and a keyed hash of the client. No address, email
-- or user ID is stored.
create table if not exists public.tei_rate_limits (
  bucket text primary key check (bucket ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null default now(),
  hits integer not null default 1 check (hits > 0)
);
create index if not exists tei_rate_limits_window_idx on public.tei_rate_limits (window_started_at);

-- Only the API's own database connection may use it.
alter table public.tei_rate_limits enable row level security;
revoke all on public.tei_rate_limits from public, anon, authenticated;
