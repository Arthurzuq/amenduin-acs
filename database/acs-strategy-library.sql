-- ACS Strategy Lab: one private strategy library per authenticated ACS account.
-- RLS restricts every read/write operation to auth.uid() = user_id.

create table if not exists public.acs_strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 100),
  map_name text not null,
  side text not null default 'both' check (side in ('T','CT','both')),
  description text not null default '',
  payload jsonb not null default '{"version":1,"durationSeconds":30,"players":[],"sitePositions":{}}'::jsonb
    check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists acs_strategies_user_updated_idx
  on public.acs_strategies (user_id, updated_at desc);

alter table public.acs_strategies enable row level security;

drop policy if exists "Users can view own ACS strategies" on public.acs_strategies;
create policy "Users can view own ACS strategies"
  on public.acs_strategies for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own ACS strategies" on public.acs_strategies;
create policy "Users can insert own ACS strategies"
  on public.acs_strategies for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own ACS strategies" on public.acs_strategies;
create policy "Users can update own ACS strategies"
  on public.acs_strategies for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own ACS strategies" on public.acs_strategies;
create policy "Users can delete own ACS strategies"
  on public.acs_strategies for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.acs_strategies to authenticated;
revoke all on public.acs_strategies from anon;

comment on table public.acs_strategies is
  'Biblioteca privada de estratégias táticas do ACS Strategy Lab. Cada usuário acessa somente seus próprios registros.';
