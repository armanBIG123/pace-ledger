-- What the push notifications migration needs beyond stubs/base.sql,
-- stubs/challenges-extra.sql and the activity tools and challenges
-- migrations: Team wins, high-fives, MegaPhone posts and is_team_leader, as
-- they are live (supabase/migrations/20261110180404_baseline.sql).
create table public.wins (id uuid primary key default gen_random_uuid(), user_id uuid, kind text not null, ref text not null default 'x',
  detail jsonb not null default '{}', occurred_at timestamptz not null default now(), created_at timestamptz not null default now(), solar_system_id uuid);
create table public.win_reactions (win_id uuid not null references public.wins(id) on delete cascade, user_id uuid not null, emoji text not null,
  created_at timestamptz not null default now(), primary key (win_id, user_id, emoji));
create table public.announcements (id uuid primary key default gen_random_uuid(), title text not null, body text not null,
  audience text not null default 'everyone', must_confirm boolean not null default false, starts_at timestamptz not null default now(),
  ends_at timestamptz not null, ended_at timestamptz, created_by uuid, created_by_name text, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), solar_system_id uuid);
create or replace function public.is_team_leader(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_user and role in ('manager', 'super_manager', 'super_admin'))
      or exists (select 1 from public.profiles where manager_id = p_user);
$$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
grant usage on schema public to service_role;
