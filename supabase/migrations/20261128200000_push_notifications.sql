-- Push notifications: the phone apps (iPhone, Android) and browsers.
-- Things that already happen queue a notification here, and the push-send
-- server function delivers it right away (and retries every minute):
--   wins       a Team win in your solar system (not your own)
--   cheers     someone high-fived your win
--   challenges someone passed you, or you moved up, in a live challenge's top 3
--   megaphone  a MegaPhone post for you, when it starts
--   urgent     Urgent help in Chat, to the leaders it emails (chat-notify)
--   badges     a badge you earned (when badges arrive)
-- People turn each kind off in their Notifications settings. Nothing is
-- queued for someone with no phone or browser signed up for notifications.
-- Safe to run again.

-- 1. Settings: the token the cron job and the database use to call push-send,
--    and the browser-push (VAPID) keys, made by push-send the first time.
create table if not exists public.push_settings (
  id boolean primary key default true check (id),
  token text not null default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  vapid_public text,
  vapid_private jsonb,
  updated_at timestamptz not null default now()
);
insert into public.push_settings (id) values (true) on conflict (id) do nothing;
alter table public.push_settings enable row level security;
revoke all on public.push_settings from anon, authenticated;

-- The browser key the app subscribes with (public by design).
create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = public as $$
  select vapid_public from public.push_settings where id;
$$;
revoke all on function public.push_public_key() from public, anon;
grant execute on function public.push_public_key() to authenticated;

-- 2. The phones and browsers that get notifications.
create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'web')),
  token text not null unique check (char_length(token) between 8 and 4096),
  keys jsonb,
  label text check (label is null or char_length(label) <= 80),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);
alter table public.push_devices enable row level security;
drop policy if exists "push devices: your own" on public.push_devices;
create policy "push devices: your own" on public.push_devices for select to authenticated using (user_id = auth.uid());
drop policy if exists "push devices: remove your own" on public.push_devices;
create policy "push devices: remove your own" on public.push_devices for delete to authenticated using (user_id = auth.uid());
grant select, delete on public.push_devices to authenticated;

-- Sign this phone or browser up (moving it over if someone else used it).
create or replace function public.push_register(p_platform text, p_token text, p_keys jsonb default null, p_label text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_platform not in ('ios', 'android', 'web') then raise exception 'bad_platform'; end if;
  if p_token is null or char_length(p_token) not between 8 and 4096 then raise exception 'bad_token'; end if;
  if p_platform = 'web' and (p_keys is null or p_keys->>'p256dh' is null or p_keys->>'auth' is null) then raise exception 'bad_keys'; end if;
  insert into public.push_devices (user_id, platform, token, keys, label)
  values (auth.uid(), p_platform, p_token, case when p_platform = 'web' then p_keys end, left(p_label, 80))
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, keys = excluded.keys,
    label = excluded.label, last_seen_at = now();
  insert into public.notification_prefs (user_id) values (auth.uid()) on conflict (user_id) do nothing;
end;
$$;
create or replace function public.push_unregister(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_devices where token = p_token and user_id = auth.uid();
$$;

-- 3. What each person wants (no row = everything on).
create table if not exists public.notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  wins boolean not null default true,
  cheers boolean not null default true,
  challenges boolean not null default true,
  megaphone boolean not null default true,
  urgent boolean not null default true,
  badges boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;
drop policy if exists "notification prefs: your own" on public.notification_prefs;
create policy "notification prefs: your own" on public.notification_prefs for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on public.notification_prefs to authenticated;
revoke all on function public.push_register(text, text, jsonb, text) from public, anon;
grant execute on function public.push_register(text, text, jsonb, text) to authenticated;
revoke all on function public.push_unregister(text) from public, anon;
grant execute on function public.push_unregister(text) to authenticated;

-- 4. The queue push-send works through.
create table if not exists public.push_outbox (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('wins', 'cheers', 'challenges', 'megaphone', 'urgent', 'badges')),
  title text not null,
  body text not null,
  url text not null default '/',
  collapse text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  attempts int not null default 0,
  error text
);
create index if not exists push_outbox_waiting_idx on public.push_outbox (id) where sent_at is null;
alter table public.push_outbox enable row level security;
revoke all on public.push_outbox from anon, authenticated;

-- Queue one notification for each of these people who has a device and
-- hasn't turned this kind off. One insert, so push-send is called once.
create or replace function public.pl_notify_many(p_users uuid[], p_kind text, p_title text, p_body text,
  p_url text default '/', p_collapse text default null)
returns int language plpgsql security definer set search_path = public as $$
declare k int;
begin
  insert into public.push_outbox (user_id, kind, title, body, url, collapse)
  select distinct u, p_kind, left(p_title, 120), left(p_body, 400), coalesce(p_url, '/'), p_collapse
    from unnest(p_users) u
   where u is not null
     and exists (select 1 from public.push_devices d where d.user_id = u)
     and coalesce((select (to_jsonb(np) ->> p_kind)::boolean from public.notification_prefs np where np.user_id = u), true)
     -- the same thing again within the hour (a high-five taken back and given again)
     and not exists (select 1 from public.push_outbox o where o.user_id = u and o.kind = p_kind and o.collapse is not distinct from p_collapse
                       and o.body = left(p_body, 400) and o.created_at > now() - interval '1 hour');
  get diagnostics k = row_count;
  return k;
end;
$$;
revoke all on function public.pl_notify_many(uuid[], text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.pl_notify_many(uuid[], text, text, text, text, text) to service_role;

-- Call push-send as soon as something is queued (after the change is saved;
-- pg_net sends it then). Without pg_net (a local copy), the minute job sends.
create or replace function public.push_kick() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform net.http_post(
      url := 'https://ifiqjixvvexaiooozjaa.supabase.co/functions/v1/push-send',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-token', (select token from public.push_settings where id)),
      body := '{"action":"send"}'::jsonb,
      timeout_milliseconds := 30000);
  exception when others then null;
  end;
  return null;
end;
$$;
drop trigger if exists push_kick on public.push_outbox;
create trigger push_kick after insert on public.push_outbox for each statement execute function public.push_kick();

-- push-send takes a batch to send (a batch nobody finished is taken again
-- after 2 minutes; 5 tries at most).
create or replace function public.push_claim(p_limit int default 200)
returns setof public.push_outbox language sql security definer set search_path = public as $$
  update public.push_outbox o set claimed_at = now(), attempts = o.attempts + 1
   where o.id in (select id from public.push_outbox
                   where sent_at is null and attempts < 5 and created_at > now() - interval '1 day'
                     and (claimed_at is null or claimed_at < now() - interval '2 minutes')
                   order by id limit p_limit for update skip locked)
  returning o.*;
$$;
revoke all on function public.push_claim(int) from public, anon, authenticated;
grant execute on function public.push_claim(int) to service_role;

-- 5. Words for notifications.
create or replace function public.pl_first_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(split_part(btrim(display_name), ' ', 1), ''), 'Someone') from public.profiles where id = p_user;
$$;
create or replace function public.pl_full_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(display_name), ''), 'Someone') from public.profiles where id = p_user;
$$;
create or replace function public.pl_ordinal(n int) returns text language sql immutable as $$
  select n || case when n % 100 between 11 and 13 then 'th' when n % 10 = 1 then 'st' when n % 10 = 2 then 'nd' when n % 10 = 3 then 'rd' else 'th' end;
$$;
create or replace function public.pl_tier_name(k text) returns text language sql immutable as $$
  select case k when 'UA' then 'Unlicensed Associate' when 'FA' then 'Field Associate' when 'SA' then 'Senior Associate'
    when 'AD' then 'Associate Director' when 'FD' then 'Field Director' when 'SFD' then 'Senior Field Director'
    when 'DFD' then 'Direct Field Director' when 'EFD' then 'Executive Field Director' when 'FVC' then 'Field Vice Chairman'
    when 'EVC' then 'Executive Vice Chairman' else null end;
$$;

-- A win, in words (the same as Team wins on Today).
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
    else return who || ' had a win';
  end case;
exception when others then
  return who || ' had a win';
end;
$$;

-- Everyone who sees a solar system's Team wins: its people with activity
-- tools (super admins see BIG's).
create or replace function public.pl_system_people(p_system uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}')
    from public.profiles p left join public.solar_systems s on s.id = p.solar_system_id
   where coalesce(p.solar_system_id, public.pl_big_system()) = coalesce(p_system, public.pl_big_system())
     and (p.role = 'super_admin' or coalesce(p.activity_tools, (to_jsonb(s) ->> 'activity_tools_default')::boolean, true));
$$;

-- 6. Team wins: everyone in the solar system but the people in it.
create or replace function public.push_on_win() returns trigger
language plpgsql security definer set search_path = public as $$
declare sys uuid;
begin
  if new.kind = 'joined' or new.occurred_at < now() - interval '2 days' then return null; end if;
  sys := coalesce(new.solar_system_id, (select solar_system_id from public.profiles where id = new.user_id));
  perform public.pl_notify_many(
    array(select u from unnest(public.pl_system_people(sys)) u
           where u is distinct from new.user_id and u::text is distinct from (new.detail->>'with')),
    'wins', '🎉 Team win', public.pl_win_line(new), '/', 'win:' || new.id);
  return null;
end;
$$;
drop trigger if exists push_on_win on public.wins;
create trigger push_on_win after insert on public.wins for each row execute function public.push_on_win();

-- 7. High-fives: to the people the win is about.
create or replace function public.push_on_cheer() returns trigger
language plpgsql security definer set search_path = public as $$
declare w public.wins; what text; emoji text;
begin
  select * into w from public.wins where id = new.win_id;
  if w.id is null or w.user_id is null then return null; end if;
  what := case w.kind when 'sale' then 'sale' when 'first_sale' then 'first sale' when 'recruit' then 'recruit'
    when 'licensed' then 'license' when 'promotion' then 'promotion' when 'pace' then '33-appointment week'
    when 'issued' then 'issued policy' when 'exam' then 'exam' when 'joined' then 'welcome' else 'win' end;
  emoji := case new.emoji when 'clap' then '👏' when 'fire' then '🔥' when 'muscle' then '💪' when 'party' then '🎉'
    when 'raise' then '🙌' when 'hundred' then '💯' else '👏' end;
  perform public.pl_notify_many(
    array(select u from unnest(array[w.user_id, nullif(w.detail->>'with', '')::uuid]) u where u is distinct from new.user_id),
    'cheers', emoji || ' High-five', public.pl_full_name(new.user_id) || ' reacted ' || emoji || ' to your ' || what, '/', 'cheer:' || w.id);
  return null;
exception when others then
  return null;
end;
$$;
drop trigger if exists push_on_cheer on public.win_reactions;
create trigger push_on_cheer after insert on public.win_reactions for each row execute function public.push_on_cheer();

-- 8. MegaPhone: when a post starts (now, or later by the minute job).
alter table public.announcements add column if not exists pushed_at timestamptz;
create or replace function public.push_due_announcements() returns int
language plpgsql security definer set search_path = public as $$
declare a public.announcements; k int := 0;
begin
  for a in update public.announcements set pushed_at = now()
            where pushed_at is null and starts_at <= now() and starts_at > now() - interval '1 day'
              and ended_at is null and ends_at > now()
           returning * loop
    perform public.pl_notify_many(
      array(select u from unnest(public.pl_system_people(a.solar_system_id)) u
             where u is distinct from a.created_by
               and (a.audience = 'everyone' or public.is_team_leader(u)
                    or exists (select 1 from public.profiles sa where sa.id = u and sa.role = 'super_admin'))),
      'megaphone', '📣 ' || a.title, a.body, '/', 'mega:' || a.id);
    k := k + 1;
  end loop;
  return k;
end;
$$;
revoke all on function public.push_due_announcements() from public, anon, authenticated;
create or replace function public.push_on_announcement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.push_due_announcements();
  return null;
end;
$$;
drop trigger if exists push_on_announcement on public.announcements;
create trigger push_on_announcement after insert on public.announcements for each statement execute function public.push_on_announcement();
-- Posts already up when this runs don't ping anyone.
update public.announcements set pushed_at = now() where pushed_at is null;

-- 9. Challenges: who moved in a live challenge's top 3.
-- Places in one category, leaving out one event (to see the board before it).
create or replace function public.pl_challenge_places(p_challenge uuid, p_metric text, p_skip uuid default null)
returns table (user_id uuid, n int, place int)
language sql stable security definer set search_path = public as $$
  with c as (select * from public.challenges where id = p_challenge),
  ev as (
    select a.user_id, coalesce(a.set_at, a.created_at) as at
      from public.appointments a, c
     where p_metric = 'appointments' and 'appointments' = any (c.metrics) and not coalesce(a.is_follow_up, false)
       and coalesce(a.set_at, a.created_at) >= c.starts_at and coalesce(a.set_at, a.created_at) < c.ends_at
       and a.id is distinct from p_skip
    union all
    select i.upline_id, i.used_at
      from public.recruit_invites i, c
     where p_metric = 'recruits' and 'recruits' = any (c.metrics) and i.used_at is not null and i.used_by is not null
       and i.solar_system_id is null and i.used_at >= c.starts_at and i.used_at < c.ends_at
       and not public.signup_already_counted(i.appointment_id) and i.id is distinct from p_skip
  ),
  tally as (
    select e.user_id, count(*)::int as n, max(e.at) as reached
      from ev e join public.profiles p on p.id = e.user_id, c
     where coalesce(p.solar_system_id, public.pl_big_system()) = coalesce(c.solar_system_id, public.pl_big_system())
     group by e.user_id
  )
  select t.user_id, t.n, row_number() over (order by t.n desc, t.reached, t.user_id)::int from tally t;
$$;

create or replace function public.push_challenge_moves(p_user uuid, p_metric text, p_event uuid, p_at timestamptz, p_old_at timestamptz default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.challenges; mine_before int; mine_after int; label text; r record;
begin
  label := case p_metric when 'appointments' then 'Appointments set' else 'Recruits' end;
  for c in select ch.* from public.challenges ch join public.profiles p on p.id = p_user
            where p_metric = any (ch.metrics) and ch.starts_at <= p_at and p_at < ch.ends_at and now() < ch.ends_at
              and coalesce(ch.solar_system_id, public.pl_big_system()) = coalesce(p.solar_system_id, public.pl_big_system()) loop
    -- A reschedule that was already counted in this challenge changes nothing.
    if p_old_at is not null and p_old_at >= c.starts_at and p_old_at < c.ends_at then continue; end if;
    select b.place into mine_before from public.pl_challenge_places(c.id, p_metric, p_event) b where b.user_id = p_user;
    select a.place into mine_after from public.pl_challenge_places(c.id, p_metric, null) a where a.user_id = p_user;
    if mine_after is null or (mine_before is not null and mine_after >= mine_before) then continue; end if;
    -- You moved up into (or within) the top 3.
    if mine_after <= 3 then
      perform public.pl_notify_many(array[p_user], 'challenges', '🏁 ' || c.title,
        case when mine_after = 1 then 'You''re in 1st in ' || label || '!' else 'You''re now ' || public.pl_ordinal(mine_after) || ' in ' || label || '.' end,
        '/', 'chal:' || c.id || ':' || p_metric || ':' || p_user);
    end if;
    -- The people you passed who were in the top 3.
    for r in select b.user_id, a.place
               from public.pl_challenge_places(c.id, p_metric, p_event) b
               join public.pl_challenge_places(c.id, p_metric, null) a using (user_id)
              where b.user_id <> p_user and b.place <= 3 and a.place > b.place loop
      perform public.pl_notify_many(array[r.user_id], 'challenges', '🏁 ' || c.title,
        public.pl_full_name(p_user) || ' passed you. You''re now ' || public.pl_ordinal(r.place) || ' in ' || label || '.',
        '/', 'chal:' || c.id || ':' || p_metric || ':' || r.user_id);
    end loop;
  end loop;
exception when others then
  raise warning 'push_challenge_moves: %', sqlerrm;
end;
$$;

create or replace function public.push_on_appointment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.is_follow_up, false) then return null; end if;
  if tg_op = 'UPDATE' and coalesce(new.set_at, new.created_at) is not distinct from coalesce(old.set_at, old.created_at) then return null; end if;
  perform public.push_challenge_moves(new.user_id, 'appointments', new.id, coalesce(new.set_at, new.created_at),
    case when tg_op = 'UPDATE' then coalesce(old.set_at, old.created_at) end);
  return null;
end;
$$;
drop trigger if exists push_on_appointment on public.appointments;
create trigger push_on_appointment after insert or update on public.appointments for each row execute function public.push_on_appointment();

create or replace function public.push_on_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.used_at is null or new.used_by is null or new.solar_system_id is not null then return null; end if;
  if tg_op = 'UPDATE' and old.used_at is not null then return null; end if;
  perform public.push_challenge_moves(new.upline_id, 'recruits', new.id, new.used_at);
  return null;
end;
$$;
drop trigger if exists push_on_signup on public.recruit_invites;
create trigger push_on_signup after insert or update on public.recruit_invites for each row execute function public.push_on_signup();

-- 10. Every minute: MegaPhone posts that just started, anything not yet
--     sent, and clearing out two-week-old history.
do $do$
begin
  create extension if not exists pg_cron;
exception when others then raise notice 'PaceLedger: pg_cron is not available (%).', sqlerrm;
end
$do$;
do $do$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'PaceLedger: pg_net is not available (%).', sqlerrm;
end
$do$;
do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'pl-push';
    perform cron.schedule('pl-push', '* * * * *', $job$
      select public.push_due_announcements();
      select net.http_post(
        url := 'https://ifiqjixvvexaiooozjaa.supabase.co/functions/v1/push-send',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-token', (select token from public.push_settings where id)),
        body := '{"action":"send"}'::jsonb,
        timeout_milliseconds := 30000)
       where exists (select 1 from public.push_outbox where sent_at is null and attempts < 5 and created_at > now() - interval '1 day'
                       and (claimed_at is null or claimed_at < now() - interval '2 minutes'));
      delete from public.push_outbox where created_at < now() - interval '14 days';
    $job$);
  end if;
end
$do$;
