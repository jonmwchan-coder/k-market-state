-- Service-only credentials and backup receipts. No existing journal tables are modified.
begin;
create table if not exists public.market_state_drive_connections (
 user_id uuid primary key references auth.users(id) on delete cascade,
 cloud_email text not null,
 google_email text,
 google_permission_id text not null,
 folder_id text not null,
 encrypted_refresh text not null,
 connected_at timestamptz not null default now(),
 lease_id uuid,
 lease_until timestamptz,
 last_attempt_at timestamptz,
 last_success_at timestamptz,
 last_error text,
 last_auto_day date
);
alter table public.market_state_drive_connections enable row level security;
revoke all on table public.market_state_drive_connections from public, anon, authenticated;
grant select, insert, update on table public.market_state_drive_connections to service_role;
create table if not exists public.market_state_drive_runs (
 id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 folder_id text not null,
 started_at timestamptz not null,
 finished_at timestamptz,
 mode text not null check (mode in ('manual','automatic')),
 status text not null check (status in ('running','verified','failed')),
 file_id text,
 file_name text,
 bytes bigint,
 event_count integer,
 chunk_count integer,
 sha256 text,
 error text
);
alter table public.market_state_drive_runs enable row level security;
revoke all on table public.market_state_drive_runs from public, anon, authenticated;
grant select, insert, update on table public.market_state_drive_runs to service_role;
create index if not exists market_state_drive_runs_history on public.market_state_drive_runs (user_id, started_at desc);
commit;
