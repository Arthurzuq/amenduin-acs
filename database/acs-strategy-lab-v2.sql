-- ACS Strategy Lab v2
-- Run after database/acs-strategy-library.sql has been installed.
-- Adds authenticated team sharing, immutable strategy snapshots and a private grenade lineup library.

alter table public.acs_strategies
  add column if not exists shared_team_id uuid references public.teams(id) on delete set null;

create index if not exists acs_strategies_shared_team_idx
  on public.acs_strategies (shared_team_id, updated_at desc)
  where shared_team_id is not null;

drop policy if exists "Users can view own ACS strategies" on public.acs_strategies;
create policy "Users can view own or team-shared ACS strategies"
  on public.acs_strategies for select to authenticated
  using (
    (select auth.uid()) = user_id
    or shared_team_id in (
      select tm.team_id
      from public.team_members tm
      join public.players p on p.id = tm.player_id
      where p.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users can insert own ACS strategies" on public.acs_strategies;
create policy "Users can insert own ACS strategies"
  on public.acs_strategies for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (
      shared_team_id is null
      or shared_team_id in (
        select tm.team_id
        from public.team_members tm
        join public.players p on p.id = tm.player_id
        where p.user_id = (select auth.uid())
      )
    )
  );

drop policy if exists "Users can update own ACS strategies" on public.acs_strategies;
create policy "Users can update own ACS strategies"
  on public.acs_strategies for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (
      shared_team_id is null
      or shared_team_id in (
        select tm.team_id
        from public.team_members tm
        join public.players p on p.id = tm.player_id
        where p.user_id = (select auth.uid())
      )
    )
  );

create table if not exists public.acs_strategy_versions (
  id bigint generated always as identity primary key,
  strategy_id uuid not null references public.acs_strategies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  map_name text not null,
  side text not null,
  description text not null default '',
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists acs_strategy_versions_owner_idx
  on public.acs_strategy_versions (strategy_id, user_id, created_at desc);

create index if not exists acs_strategy_versions_user_id_idx
  on public.acs_strategy_versions (user_id);

alter table public.acs_strategy_versions enable row level security;

drop policy if exists "Owners can view their strategy versions" on public.acs_strategy_versions;
create policy "Owners can view their strategy versions"
  on public.acs_strategy_versions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Owners can record their strategy versions" on public.acs_strategy_versions;
create policy "Owners can record their strategy versions"
  on public.acs_strategy_versions for insert to authenticated
  with check ((select auth.uid()) = user_id);

grant select, insert on public.acs_strategy_versions to authenticated;
revoke all on public.acs_strategy_versions from anon;

create or replace function public.acs_record_strategy_version()
returns trigger
language plpgsql
set search_path = ''
as $
begin
  if tg_op = 'INSERT' then
    insert into public.acs_strategy_versions
      (strategy_id, user_id, title, map_name, side, description, payload)
    values
      (new.id, new.user_id, new.title, new.map_name, new.side, new.description, new.payload);
    return new;
  end if;

  if tg_op = 'UPDATE' then
    insert into public.acs_strategy_versions
      (strategy_id, user_id, title, map_name, side, description, payload)
    values
      (old.id, old.user_id, old.title, old.map_name, old.side, old.description, old.payload);
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists acs_strategy_version_history on public.acs_strategies;
create trigger acs_strategy_version_history
  after insert or update on public.acs_strategies
  for each row execute function public.acs_record_strategy_version();

create table if not exists public.acs_utilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 100),
  map_name text not null,
  grenade_type text not null check (grenade_type in ('smoke','flash','he','molotov')),
  side text not null default 'both' check (side in ('T','CT','both')),
  description text not null default '',
  throw_position jsonb not null check (jsonb_typeof(throw_position) = 'object'),
  target_position jsonb not null check (jsonb_typeof(target_position) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists acs_utilities_owner_map_idx
  on public.acs_utilities (user_id, map_name, grenade_type, created_at desc);

alter table public.acs_utilities enable row level security;

drop policy if exists "Users can view own ACS utilities" on public.acs_utilities;
create policy "Users can view own ACS utilities"
  on public.acs_utilities for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own ACS utilities" on public.acs_utilities;
create policy "Users can insert own ACS utilities"
  on public.acs_utilities for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own ACS utilities" on public.acs_utilities;
create policy "Users can update own ACS utilities"
  on public.acs_utilities for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own ACS utilities" on public.acs_utilities;
create policy "Users can delete own ACS utilities"
  on public.acs_utilities for delete to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.acs_utilities to authenticated;
revoke all on public.acs_utilities from anon;

comment on table public.acs_utilities is
  'Lineups privados de granadas do ACS Strategy Lab, com posição de arremesso e alvo.';
comment on table public.acs_strategy_versions is
  'Snapshots imutáveis das versões anteriores de estratégias do ACS Strategy Lab.';
