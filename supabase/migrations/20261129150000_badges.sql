-- Badges, earned automatically from what PaceLedger already records.
-- Nobody claims one: they come from appointments set, sales, recruits,
-- licensing, promotions and challenges.
--
--   First appointment   the first appointment you set (not a follow-up)
--   10 in 30            10 appointments set in your first 30 days
--   First recruit       your first recruit (an invite sign-up, or a recruit
--                       appointment marked recruited)
--   Licensed            licensed and appointed
--   First sale          your first sale (a split sale counts for both)
--   33 Club             a week with 33 appointments (set or presented,
--                       like pace)
--   4-week streak       33 or more four weeks in a row
--   Promotion           each level you reach above Unlicensed Associate
--   Challenge champion  1st place in a challenge category, once it ends
--
-- Everyone who has already earned some gets them quietly when this runs
-- (no Team wins, no notifications). From then on a new badge:
--   - tells its earner (notification kind 'badges');
--   - posts a Team win, unless the moment already posts one (a license,
--     first sale, promotion, 33-appointment week and a recruit do).
-- Badges never get in the way of saving anything, and stay once earned.
-- Safe to run more than once.

-- 1. The badges -------------------------------------------------------------
create table if not exists public.badges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  badge text not null check (badge in ('first_appointment', 'ten_in_30', 'first_recruit', 'licensed', 'first_sale',
                                       'club_33', 'streak_4', 'promotion', 'champion')),
  ref text not null default '',            -- the level for a promotion, the challenge for a champion
  detail jsonb not null default '{}'::jsonb,
  earned_at timestamptz not null default now(),
  unique (user_id, badge, ref)
);
create index if not exists badges_user_idx on public.badges (user_id, earned_at desc);
alter table public.badges enable row level security;
drop policy if exists "badges: people you can see" on public.badges;
create policy "badges: people you can see" on public.badges for select to authenticated using (public.pl_sees_person(user_id));
revoke all on public.badges from anon, authenticated;
grant select on public.badges to authenticated;

-- Challenges: when their champions got their badges.
alter table public.challenges add column if not exists champions_at timestamptz;

-- 2. Team wins can be a badge ----------------------------------------------
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.wins'::regclass and contype = 'c' and conname <> 'wins_user_needed'
              and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.wins drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.wins add constraint wins_kind_check
  check (kind in ('sale', 'first_sale', 'recruit', 'joined', 'licensed', 'promotion', 'pace', 'issued', 'exam', 'winners', 'badge'));

-- 3. Names --------------------------------------------------------------------
create or replace function public.pl_badge_name(p_badge text, p_ref text default '') returns text
language sql immutable set search_path = public as $$
  select case p_badge
    when 'first_appointment' then 'First appointment' when 'ten_in_30' then '10 in 30'
    when 'first_recruit' then 'First recruit' when 'licensed' then 'Licensed' when 'first_sale' then 'First sale'
    when 'club_33' then '33 Club' when 'streak_4' then '4-week streak'
    when 'promotion' then coalesce(public.pl_tier_name(p_ref), 'Promotion')
    when 'champion' then 'Challenge champion' else 'Badge' end;
$$;

-- The Team win line for a badge (push notifications and the office TV use
-- pl_win_line; this adds 'badge' to it).
create or replace function public.pl_win_line(w public.wins) returns text
language plpgsql stable security definer set search_path = public as $$
declare who text := public.pl_full_name(w.user_id); other text; rec text;
begin
  case w.kind
    when 'sale', 'first_sale' then
      if w.detail ? 'with' then
        other := public.pl_full_name(nullif(w.detail->>'with', '')::uuid);
        return who || ' & ' || coalesce(other, 'a teammate') || ' made a sale' || case when w.kind = 'first_sale' then ': ' || who || '''s first!' else '' end;
      end if;
      return case when w.kind = 'first_sale' then who || ' made their first sale!' else who || ' made a sale' end;
    when 'recruit' then
      rec := coalesce(public.pl_full_name(nullif(w.detail->>'recruit_id', '')::uuid), nullif(w.detail->>'name', ''));
      return case when rec is not null then who || ' recruited ' || rec || '. Welcome to the team!' else who || ' recruited a new teammate' end;
    when 'licensed' then return who || ' is licensed and appointed';
    when 'promotion' then return who || ' was promoted to ' || coalesce(public.pl_tier_name(w.detail->>'tier'), 'a new level');
    when 'pace' then return who || ' hit 33 appointments this week!';
    when 'issued' then return who || ' got a policy issued';
    when 'exam' then return who || ' passed the ' || coalesce(nullif(w.detail->>'state', '') || ' ', '') || 'licensing exam';
    when 'winners' then return 'Last week''s top 3 are in. See who won!';
    when 'badge' then
      return case w.detail->>'badge'
        when 'first_appointment' then who || ' set their first appointment!'
        when 'ten_in_30' then who || ' set 10 appointments in their first 30 days!'
        when 'streak_4' then who || ' hit 33 four weeks in a row!'
        when 'champion' then who || ' won ' || coalesce(w.detail->>'challenge', 'the challenge')
                             || coalesce(' (' || (w.detail->>'category') || ')', '') || '!'
        else who || ' earned the ' || public.pl_badge_name(w.detail->>'badge', w.detail->>'ref') || ' badge' end;
    else return who || ' had a win';
  end case;
exception when others then
  return who || ' had a win';
end;
$$;

-- 4. Giving one -------------------------------------------------------------
-- Saves it once. Unless quiet: tells the earner, and posts a Team win for
-- the ones nothing else posts. Returns true when it's new.
create or replace function public.pl_give_badge(p_user uuid, p_badge text, p_ref text, p_detail jsonb, p_at timestamptz, p_quiet boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare got uuid; name text := public.pl_badge_name(p_badge, p_ref);
begin
  insert into public.badges (user_id, badge, ref, detail, earned_at)
    values (p_user, p_badge, coalesce(p_ref, ''), coalesce(p_detail, '{}'::jsonb), case when p_quiet then coalesce(p_at, now()) else now() end)
    on conflict (user_id, badge, ref) do nothing
    returning id into got;
  if got is null then return false; end if;
  if p_quiet then return true; end if;
  if p_badge in ('first_appointment', 'ten_in_30', 'streak_4', 'champion') then
    insert into public.wins (user_id, kind, ref, detail)
      values (p_user, 'badge', 'badge:' || p_user || ':' || p_badge || ':' || coalesce(p_ref, ''),
              jsonb_build_object('badge', p_badge, 'ref', coalesce(p_ref, '')) || coalesce(p_detail, '{}'::jsonb))
      on conflict (ref) do nothing;
  end if;
  perform public.pl_notify_many(array[p_user], 'badges', '🏅 New badge: ' || name,
    case p_badge
      when 'first_appointment' then 'Your first appointment is on the books. 32 more makes a week!'
      when 'ten_in_30' then '10 appointments in your first 30 days. That''s the standard. Keep going!'
      when 'first_recruit' then 'Your first recruit. You''re building a team!'
      when 'licensed' then 'Licensed and appointed. Time to write business!'
      when 'first_sale' then 'Your first sale. The first of many!'
      when 'club_33' then '33 appointments in a week. Welcome to the 33 Club!'
      when 'streak_4' then '33 or more four weeks in a row. Unstoppable!'
      when 'promotion' then 'You made ' || name || '. Congratulations!'
      when 'champion' then 'You won ' || coalesce(p_detail->>'challenge', 'the challenge')
                           || coalesce(' (' || (p_detail->>'category') || ')', '') || '!'
      else 'You earned a new badge.' end,
    '/growth', 'badge:' || p_badge || ':' || coalesce(p_ref, ''));
  return true;
exception when others then
  raise warning 'pl_give_badge: %', sqlerrm;
  return false;
end;
$$;

-- Checks everything one person may have earned (all but Challenge
-- champion, which comes when a challenge ends). Returns how many are new.
create or replace function public.pl_award_badges(p_user uuid, p_quiet boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare
  me public.profiles;
  n int := 0;
  at timestamptz;
  r record;
begin
  select * into me from public.profiles where id = p_user;
  if me.id is null then return 0; end if;

  -- First appointment, and 10 in 30 (appointments you set, by when you set them)
  select min(coalesce(a.set_at, a.created_at)) into at
    from public.appointments a where a.user_id = p_user and not coalesce(a.is_follow_up, false);
  if at is not null and public.pl_give_badge(p_user, 'first_appointment', '', '{}', at, p_quiet) then n := n + 1; end if;
  select s.at into at from (
    select coalesce(a.set_at, a.created_at) as at, row_number() over (order by coalesce(a.set_at, a.created_at), a.id) as k
      from public.appointments a
     where a.user_id = p_user and not coalesce(a.is_follow_up, false)
       and coalesce(a.set_at, a.created_at) < me.created_at + interval '30 days') s
   where s.k = 10;
  if at is not null and public.pl_give_badge(p_user, 'ten_in_30', '', '{}', at, p_quiet) then n := n + 1; end if;

  -- First recruit: a sign-up with your invite link, or a recruit appointment marked recruited
  select min(t) into at from (
    select i.used_at as t from public.recruit_invites i where i.upline_id = p_user and i.used_at is not null and i.used_by is not null
    union all
    select coalesce(a.set_at, a.created_at) from public.appointments a where a.user_id = p_user and coalesce(a.officially_recruited, false)
    union all
    select w.occurred_at from public.wins w where w.user_id = p_user and w.kind = 'recruit') x;
  if at is not null and public.pl_give_badge(p_user, 'first_recruit', '', '{}', at, p_quiet) then n := n + 1; end if;

  -- Licensed
  if me.licensed_at is not null and public.pl_give_badge(p_user, 'licensed', '', '{}', me.licensed_at, p_quiet) then n := n + 1; end if;

  -- First sale (yours, or one you split)
  select min(t) into at from (
    select w.occurred_at as t from public.wins w
     where w.kind in ('sale', 'first_sale') and (w.user_id = p_user or w.detail->>'with' = p_user::text)
    union all
    select coalesce(a.set_at, a.created_at) from public.appointments a
     where coalesce(a.officially_sold, false) and (a.user_id = p_user or a.split_user_id = p_user)) x;
  if at is not null and public.pl_give_badge(p_user, 'first_sale', '', '{}', at, p_quiet) then n := n + 1; end if;

  -- 33 Club and the 4-week streak: weeks with 33 set or presented (like pace)
  for r in
    with wk as (
      select a.week_of, count(*) as c from public.appointments a
       where not coalesce(a.is_follow_up, false) and a.week_of is not null
         and (a.user_id = p_user or (a.presenter_id = p_user and a.user_id <> p_user))
       group by a.week_of having count(*) >= 33),
    runs as (select w.week_of, w.c, w.week_of - (row_number() over (order by w.week_of) * 7)::int as grp from wk w),
    streaks as (select grp, count(*) as len, min(week_of) as first_week, (array_agg(week_of order by week_of))[4] as fourth from runs group by grp)
    select (select min(week_of) from wk) as first33, (select c from wk order by week_of limit 1) as first_n,
           (select min(fourth) from streaks where len >= 4) as streak_week
  loop
    if r.first33 is not null and public.pl_give_badge(p_user, 'club_33', '', jsonb_build_object('week_of', r.first33, 'n', r.first_n),
         (r.first33 + 7)::timestamptz, p_quiet) then n := n + 1; end if;
    if r.streak_week is not null and public.pl_give_badge(p_user, 'streak_4', '', jsonb_build_object('week_of', r.streak_week),
         (r.streak_week + 7)::timestamptz, p_quiet) then n := n + 1; end if;
  end loop;

  -- Promotion: the level you're at, above Unlicensed Associate
  if public.tier_rank(me.hierarchy_tier) > public.tier_rank('UA')
     and public.pl_give_badge(p_user, 'promotion', me.hierarchy_tier, jsonb_build_object('tier', me.hierarchy_tier), null, p_quiet) then n := n + 1; end if;
  return n;
exception when others then
  raise warning 'pl_award_badges: %', sqlerrm;
  return n;
end;
$$;

-- Challenge champions: 1st in each category of every challenge that has
-- ended, once. Returns how many badges were given.
create or replace function public.pl_award_champions(p_quiet boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare c public.challenges; m text; top record; n int := 0;
begin
  for c in select * from public.challenges where ends_at <= now() and champions_at is null order by ends_at for update skip locked loop
    foreach m in array c.metrics loop
      select * into top from public.pl_challenge_places(c.id, m, null) p where p.place = 1;
      if top.user_id is not null and public.pl_give_badge(top.user_id, 'champion', c.id || ':' || m,
           jsonb_build_object('challenge', c.title, 'category', case m when 'appointments' then 'Appointments set' else 'Recruits' end, 'n', top.n),
           c.ends_at, p_quiet) then n := n + 1; end if;
    end loop;
    update public.challenges set champions_at = now() where id = c.id;
  end loop;
  return n;
end;
$$;

revoke all on function public.pl_give_badge(uuid, text, text, jsonb, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.pl_award_badges(uuid, boolean) from public, anon, authenticated;
revoke all on function public.pl_award_champions(boolean) from public, anon, authenticated;

-- 5. When to check --------------------------------------------------------
-- Appointments: whoever set it, presented it, or split the sale.
create or replace function public.badges_on_appointment() returns trigger
language plpgsql security definer set search_path = public as $$
declare p uuid;
begin
  foreach p in array array_remove(array[new.user_id, new.presenter_id, new.split_user_id], null) loop
    perform public.pl_award_badges(p);
  end loop;
  return null;
exception when others then
  raise warning 'badges_on_appointment: %', sqlerrm;
  return null;
end;
$$;
drop trigger if exists badges_on_appointment on public.appointments;
create trigger badges_on_appointment
  after insert or update of officially_sold, officially_recruited, is_follow_up, week_of, presenter_id, user_id, split_user_id
  on public.appointments for each row execute function public.badges_on_appointment();

-- Licensed and promoted.
create or replace function public.badges_on_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.pl_award_badges(new.id);
  return null;
exception when others then
  raise warning 'badges_on_profile: %', sqlerrm;
  return null;
end;
$$;
drop trigger if exists badges_on_profile on public.profiles;
create trigger badges_on_profile after update of licensed_at, hierarchy_tier on public.profiles
  for each row execute function public.badges_on_profile();

-- A sign-up with someone's invite link.
create or replace function public.badges_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.used_at is not null and old.used_at is null then perform public.pl_award_badges(new.upline_id); end if;
  return null;
exception when others then
  raise warning 'badges_on_signup: %', sqlerrm;
  return null;
end;
$$;
drop trigger if exists badges_on_signup on public.recruit_invites;
create trigger badges_on_signup after update of used_at on public.recruit_invites
  for each row execute function public.badges_on_signup();

-- 6. Badges for a person, with progress toward the rest (your own, or
--    anyone you can see; progress is only for yourself).
create or replace function public.badge_shelf(p_user uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  who uuid := coalesce(p_user, auth.uid());
  me public.profiles;
  earned jsonb;
  prog jsonb := null;
  wk jsonb;
begin
  if auth.uid() is null or who is null or not public.pl_sees_person(who) then return null; end if;
  select * into me from public.profiles where id = who;
  if me.id is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('badge', b.badge, 'ref', b.ref, 'name', public.pl_badge_name(b.badge, b.ref),
           'detail', b.detail, 'earned_at', b.earned_at) order by b.earned_at), '[]'::jsonb)
    into earned from public.badges b where b.user_id = who;
  if who = auth.uid() then
    with weeks as (
      select a.week_of, count(*) as c from public.appointments a
       where not coalesce(a.is_follow_up, false) and a.week_of is not null
         and (a.user_id = who or (a.presenter_id = who and a.user_id <> who))
       group by a.week_of)
    select jsonb_build_object(
      'best_week', coalesce((select max(c) from weeks), 0),
      'this_week', coalesce((select c from weeks where week_of = public.pl_week_start(public.pl_today())), 0),
      -- completed weeks of 33 in a row, up to last week (this week joins once it's 33)
      'streak', (with recursive s(w, k) as (
                   select public.pl_week_start(public.pl_today()) - 7, 0
                   union all
                   select s.w - 7, s.k + 1 from s where exists (select 1 from weeks x where x.week_of = s.w and x.c >= 33))
                 select max(k) from s)
               + case when coalesce((select c from weeks where week_of = public.pl_week_start(public.pl_today())), 0) >= 33 then 1 else 0 end,
      'first30', (select count(*) from public.appointments a where a.user_id = who and not coalesce(a.is_follow_up, false)
                     and coalesce(a.set_at, a.created_at) < me.created_at + interval '30 days'),
      'first30_days_left', greatest(0, ceil(extract(epoch from (me.created_at + interval '30 days' - now())) / 86400))::int,
      'tier', me.hierarchy_tier)
    into prog;
  end if;
  return jsonb_build_object('earned', earned, 'progress', prog);
end;
$$;
revoke all on function public.badge_shelf(uuid) from public, anon;
grant execute on function public.badge_shelf(uuid) to authenticated;

-- 7. Everyone's badges so far, quietly; champions of challenges already over.
do $$
declare p uuid;
begin
  for p in select id from public.profiles loop
    perform public.pl_award_badges(p, true);
  end loop;
  perform public.pl_award_champions(true);
end $$;

-- 8. Challenge champions as each challenge ends (every 10 minutes).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'pl-badges';
    perform cron.schedule('pl-badges', '*/10 * * * *', 'select public.pl_award_champions();');
  end if;
end $$;
