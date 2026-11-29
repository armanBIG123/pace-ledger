\set ON_ERROR_STOP 1
-- Badges: the quiet catch-up, then earning them live, the Team wins and
-- notifications that come with them, challenge champions, and who sees what.
-- People (stubs/base.sql): BIG: Morgan (super admin, EVC), Dana (manager, FD), Jordan (UA) + Riley (FA) under Dana.
-- BHB: Sam (Super Manager), Casey (advisor).
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, false); end $$;
create or replace function pg_temp.expect_error(sql text, want text) returns void language plpgsql as $$
begin execute sql; raise exception 'EXPECTED ERROR % but it worked: %', want, sql;
exception when others then if position(want in sqlerrm) = 0 then raise exception 'WRONG ERROR for %: got "%" want "%"', sql, sqlerrm, want; end if;
  raise notice 'ok (error %)', want; end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create or replace function pg_temp.badges_of(p uuid) returns text language sql as $$
  select coalesce(string_agg(badge || case when ref <> '' and badge <> 'champion' then ':' || ref else '' end, ', ' order by badge, ref), '') from public.badges where user_id = p;
$$;
create or replace function pg_temp.queued(after_id bigint, k text) returns text language sql as $$
  select coalesce(string_agg(split_part(p.display_name, ' ', 1) || ': ' || o.title || ' / ' || o.body, ' | ' order by p.display_name, o.id), '')
    from public.push_outbox o join public.profiles p on p.id = o.user_id where o.id > after_id and o.kind = k;
$$;
create or replace function pg_temp.mark() returns bigint language sql as $$ select coalesce(max(id), 0) from public.push_outbox $$;
create or replace function pg_temp.badge_wins() returns text language sql as $$
  select coalesce(string_agg(public.pl_win_line(w), ' | ' order by w.created_at, w.ref), '') from public.wins w where w.kind = 'badge';
$$;
grant execute on all functions in schema pg_temp to authenticated;

\echo == 1 the quiet catch-up when the migration runs
select pg_temp.check(pg_temp.badges_of('44444444-4444-4444-4444-444444444444')
  = 'champion, club_33, first_appointment, licensed, promotion:FA, streak_4, ten_in_30', 'Riley: ' || pg_temp.badges_of('44444444-4444-4444-4444-444444444444'));
select pg_temp.check((select count(*) = 1 from public.badges where user_id = '44444444-4444-4444-4444-444444444444' and badge = 'champion'), 'Riley: October Sprint champion');
select pg_temp.check((select detail->>'challenge' = 'October Sprint' and detail->>'category' = 'Appointments set' and (detail->>'n')::int = 99
  from public.badges where badge = 'champion'), 'with the challenge, the category and her number');
select pg_temp.check((select champions_at is not null from public.challenges where title = 'October Sprint'), 'the challenge is marked done');
select pg_temp.check((select champions_at is null from public.challenges where title = 'BIG Bird Blitz'), 'the Blitz is still on: no champion yet');
select pg_temp.check((select earned_at = '2026-10-20 15:00+00' from public.badges where badge = 'licensed'), 'earned when it happened (licensed Oct 20)');
select pg_temp.check((select (detail->>'week_of') = '2026-10-17' and earned_at::date = '2026-10-24' from public.badges where badge = 'club_33'), '33 Club: the week of Oct 17');
select pg_temp.check((select detail->>'week_of' = '2026-11-07' from public.badges where badge = 'streak_4'), 'the streak: done the week of Nov 7');
select pg_temp.check(pg_temp.badges_of('33333333-3333-3333-3333-333333333333') = 'promotion:FD'
  and pg_temp.badges_of('11111111-1111-1111-1111-111111111111') = 'promotion:EVC', 'Dana and Morgan: their levels');
select pg_temp.check(pg_temp.badges_of('22222222-2222-2222-2222-222222222222') = '', 'Jordan: nothing yet');
select pg_temp.check(pg_temp.badges_of('66666666-6666-6666-6666-666666666666') = 'first_appointment', 'Casey (BHB): first appointment');
select pg_temp.check((select count(*) = 0 from public.wins where kind = 'badge') and (select count(*) = 0 from public.push_outbox), 'quietly: no Team wins, no notifications');

\echo == 2 earning one live: Jordan's first appointment
insert into public.push_devices (user_id, platform, token) values
 ('11111111-1111-1111-1111-111111111111', 'ios', 'tok-morgan-1'), ('33333333-3333-3333-3333-333333333333', 'android', 'tok-dana-1'),
 ('22222222-2222-2222-2222-222222222222', 'ios', 'tok-jordan-1'), ('44444444-4444-4444-4444-444444444444', 'ios', 'tok-riley-1'),
 ('66666666-6666-6666-6666-666666666666', 'ios', 'tok-casey-1');
update public.profiles set created_at = now() - interval '5 days' where id = '22222222-2222-2222-2222-222222222222';
select pg_temp.mark() as m \gset
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.appointments (user_id, client_name, week_of) values ('22222222-2222-2222-2222-222222222222', 'Client J1', public.pl_week_start(public.pl_today()));
reset role;
select pg_temp.check(pg_temp.badges_of('22222222-2222-2222-2222-222222222222') = 'first_appointment', 'Jordan: First appointment');
select pg_temp.check(pg_temp.queued(:m, 'badges') = 'Jordan: 🏅 New badge: First appointment / Your first appointment is on the books. 32 more makes a week!', 'Jordan hears about it: ' || pg_temp.queued(:m, 'badges'));
select pg_temp.check(pg_temp.badge_wins() = 'Jordan Ellis set their first appointment!', 'a Team win: ' || pg_temp.badge_wins());
select pg_temp.check(pg_temp.queued(:m, 'wins') = 'Dana: 🎉 Team win / Jordan Ellis set their first appointment! | Morgan: 🎉 Team win / Jordan Ellis set their first appointment! | Riley: 🎉 Team win / Jordan Ellis set their first appointment!',
  'the team hears about the win (not Casey in BHB): ' || pg_temp.queued(:m, 'wins'));
select pg_temp.check((select url from public.push_outbox where kind = 'badges' order by id desc limit 1) = '/growth', 'tapping it opens Growth');

\echo == 3 10 in 30, once; follow-ups don't count
select pg_temp.mark() as m \gset
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.appointments (user_id, client_name, week_of, is_follow_up) select '22222222-2222-2222-2222-222222222222', 'Follow ' || k, public.pl_week_start(public.pl_today()), true from generate_series(1, 9) k;
reset role;
select pg_temp.check(pg_temp.badges_of('22222222-2222-2222-2222-222222222222') = 'first_appointment', '9 follow-ups: no 10 in 30');
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.appointments (user_id, client_name, week_of) select '22222222-2222-2222-2222-222222222222', 'Client J' || k, public.pl_week_start(public.pl_today()) from generate_series(2, 9) k;
reset role;
select pg_temp.check(pg_temp.badges_of('22222222-2222-2222-2222-222222222222') = 'first_appointment', '9 set: not yet');
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.appointments (user_id, client_name, week_of) values ('22222222-2222-2222-2222-222222222222', 'Client J10', public.pl_week_start(public.pl_today())),
  ('22222222-2222-2222-2222-222222222222', 'Client J11', public.pl_week_start(public.pl_today()));
reset role;
select pg_temp.check(pg_temp.badges_of('22222222-2222-2222-2222-222222222222') = 'first_appointment, ten_in_30', 'the 10th: 10 in 30');
select pg_temp.check(pg_temp.queued(:m, 'badges') = 'Jordan: 🏅 New badge: 10 in 30 / 10 appointments in your first 30 days. That''s the standard. Keep going!', 'once: ' || pg_temp.queued(:m, 'badges'));
select pg_temp.check((select count(*) = 2 from public.wins where kind = 'badge'), 'one more Team win');

\echo == 4 the ones whose moment is already a Team win: a notification only
select pg_temp.mark() as m \gset
update public.appointments set officially_sold = true, split_user_id = '33333333-3333-3333-3333-333333333333' where client_name = 'Client J1';
select pg_temp.check(pg_temp.badges_of('22222222-2222-2222-2222-222222222222') = 'first_appointment, first_sale, ten_in_30'
  and pg_temp.badges_of('33333333-3333-3333-3333-333333333333') = 'first_sale, promotion:FD', 'a split sale: First sale for both');
select pg_temp.check(pg_temp.queued(:m, 'badges') = 'Dana: 🏅 New badge: First sale / Your first sale. The first of many! | Jordan: 🏅 New badge: First sale / Your first sale. The first of many!', 'both hear: ' || pg_temp.queued(:m, 'badges'));
select pg_temp.check((select count(*) = 2 from public.wins where kind = 'badge'), 'no extra Team win (the sale posts its own)');
-- a recruit signs up with Jordan's link
select pg_temp.mark() as m \gset
insert into public.recruit_invites (upline_id) values ('22222222-2222-2222-2222-222222222222');
update public.recruit_invites set used_at = now(), used_by = '66666666-6666-6666-6666-666666666666' where upline_id = '22222222-2222-2222-2222-222222222222';
select pg_temp.check(pg_temp.queued(:m, 'badges') = 'Jordan: 🏅 New badge: First recruit / Your first recruit. You''re building a team!', 'a sign-up: First recruit');
-- licensed, then promoted twice
select pg_temp.mark() as m \gset
select set_config('pl.trusted_profile_edit', 'on', false);
update public.profiles set licensed_at = now() where id = '22222222-2222-2222-2222-222222222222';
update public.profiles set hierarchy_tier = 'FA' where id = '22222222-2222-2222-2222-222222222222';
update public.profiles set hierarchy_tier = 'SA' where id = '22222222-2222-2222-2222-222222222222';
select set_config('pl.trusted_profile_edit', '', false);
select pg_temp.check(pg_temp.badges_of('22222222-2222-2222-2222-222222222222')
  = 'first_appointment, first_recruit, first_sale, licensed, promotion:FA, promotion:SA, ten_in_30', 'licensed, FA and SA: ' || pg_temp.badges_of('22222222-2222-2222-2222-222222222222'));
select pg_temp.check(pg_temp.queued(:m, 'badges') = 'Jordan: 🏅 New badge: Licensed / Licensed and appointed. Time to write business! | Jordan: 🏅 New badge: Field Associate / You made Field Associate. Congratulations! | Jordan: 🏅 New badge: Senior Associate / You made Senior Associate. Congratulations!',
  'each one: ' || pg_temp.queued(:m, 'badges'));
select pg_temp.check((select count(*) = 2 from public.wins where kind = 'badge'), 'still no extra Team wins');
-- badges stay once earned
select set_config('pl.trusted_profile_edit', 'on', false);
update public.profiles set hierarchy_tier = 'FA' where id = '22222222-2222-2222-2222-222222222222';
update public.profiles set hierarchy_tier = 'SA' where id = '22222222-2222-2222-2222-222222222222';
select set_config('pl.trusted_profile_edit', '', false);
update public.appointments set officially_sold = false where client_name = 'Client J1';
select pg_temp.check((select count(*) = 7 from public.badges where user_id = '22222222-2222-2222-2222-222222222222'), 'down and back up, a sale undone: still 7, no repeats');

\echo == 5 switched off: no notification, still the badge and the win
select pg_temp.mark() as m \gset
-- Riley sets 2 during the Blitz (Jordan has 11 and a recruit in it), then it ends
insert into public.appointments (user_id, client_name, week_of) select '44444444-4444-4444-4444-444444444444', 'Blitz ' || k, public.pl_week_start(public.pl_today()) from generate_series(1, 2) k;
update public.challenges set starts_at = now() - interval '3 days', ends_at = now(), show_until = now() + interval '5 days'
 where title = 'BIG Bird Blitz';
select pg_temp.check(public.pl_award_champions() = 2, 'the Blitz ends: a champion for each category');
select pg_temp.check((select string_agg(split_part(p.display_name, ' ', 1) || ' ' || (b.detail->>'category'), ', ') from public.badges b join public.profiles p on p.id = b.user_id
  where b.badge = 'champion' and b.ref like (select id::text from public.challenges where title = 'BIG Bird Blitz') || '%') = 'Jordan Appointments set, Jordan Recruits', 'Jordan won both (11 set, 1 recruit; Riley set 2)');
select pg_temp.check(pg_temp.badge_wins() like '%Jordan Ellis won BIG Bird Blitz (Appointments set)! | Jordan Ellis won BIG Bird Blitz (Recruits)!', 'Team wins: ' || pg_temp.badge_wins());
select pg_temp.check(pg_temp.queued(:m, 'badges') = 'Jordan: 🏅 New badge: Challenge champion / You won BIG Bird Blitz (Appointments set)! | Jordan: 🏅 New badge: Challenge champion / You won BIG Bird Blitz (Recruits)!', 'Jordan hears: ' || pg_temp.queued(:m, 'badges'));
select pg_temp.check(public.pl_award_champions() = 0, 'only once');
-- Jordan switches badge notifications off, then wins another
insert into public.notification_prefs (user_id, badges) values ('22222222-2222-2222-2222-222222222222', false);
select pg_temp.mark() as m \gset
update public.challenges set ends_at = now(), champions_at = null, starts_at = now() - interval '2 hours', show_until = now() + interval '1 day' where title = 'October Sprint';
select pg_temp.check(public.pl_award_champions() = 1 and pg_temp.queued(:m, 'badges') = '' and pg_temp.badge_wins() like '%Jordan Ellis won October Sprint (Appointments set)!',
  'switched off: the badge and the Team win, no notification');

\echo == 6 who sees what
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error($$insert into public.badges (user_id, badge) values ('22222222-2222-2222-2222-222222222222', 'licensed')$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_award_badges('22222222-2222-2222-2222-222222222222')$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_award_champions()$$, 'permission denied');
select pg_temp.check((select count(*) from public.badges) >= 14 and not exists (select 1 from public.badges where user_id = '66666666-6666-6666-6666-666666666666'), 'BIG people see BIG badges, not BHB''s');
select pg_temp.check((select jsonb_array_length(s->'earned') = 10 and (s->'progress'->>'this_week')::int = 11 and (s->'progress'->>'first30')::int = 11
  and (s->'progress'->>'first30_days_left')::int between 24 and 25 and s->'progress'->>'tier' = 'SA' from public.badge_shelf() s), 'my shelf: 10 badges, this week 11, 11 in my first 30 days');
select pg_temp.check((select (s->'earned'->0->>'name') is not null and s->'earned'->0 ? 'earned_at' from public.badge_shelf() s), 'each with its name and when');
select pg_temp.check((select s->'progress' = 'null'::jsonb and jsonb_array_length(s->'earned') >= 6 from public.badge_shelf('44444444-4444-4444-4444-444444444444') s), 'Riley''s: her badges, not her progress');
select pg_temp.check(public.badge_shelf('66666666-6666-6666-6666-666666666666') is null, 'someone in another solar system: nothing');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.check((select (s->'progress'->>'best_week')::int = 33 and (s->'progress'->>'streak')::int = 0 from public.badge_shelf() s), 'Riley: best week 33, no streak going now');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select pg_temp.check((select string_agg(badge, ', ' order by badge) from public.badges) = 'first_appointment, promotion', 'Casey sees only BHB''s: theirs and Sam''s');
reset role;

\echo == 7 a save never fails because of badges
alter table public.badges rename to badges_gone;
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.appointments (user_id, client_name, week_of) values ('22222222-2222-2222-2222-222222222222', 'Client Z', public.pl_week_start(public.pl_today()));
reset role;
alter table public.badges_gone rename to badges;
select pg_temp.check(exists (select 1 from public.appointments where client_name = 'Client Z'), 'the appointment saved anyway');
