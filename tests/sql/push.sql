\set ON_ERROR_STOP 1
-- Push notifications: devices, settings, and what gets queued when.
-- People (stubs/base.sql): BIG: Morgan (super admin), Dana (manager), Jordan + Riley (advisors under Dana).
-- BHB: Sam (Super Manager), Casey (advisor).
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', case when p is null then '' else json_build_object('sub', p, 'role', 'authenticated')::text end, false); end $$;
create or replace function pg_temp.expect_error(sql text, want text) returns void language plpgsql as $$
begin execute sql; raise exception 'EXPECTED ERROR % but it worked: %', want, sql;
exception when others then if position(want in sqlerrm) = 0 then raise exception 'WRONG ERROR for %: got "%" want "%"', sql, sqlerrm, want; end if;
  raise notice 'ok (error %)', want; end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
-- what's queued since a mark, as "Name: body" lines
create or replace function pg_temp.queued(after_id bigint, k text) returns text language sql as $$
  select coalesce(string_agg(split_part(p.display_name, ' ', 1) || ': ' || o.body, ' | ' order by p.display_name), '')
    from public.push_outbox o join public.profiles p on p.id = o.user_id where o.id > after_id and o.kind = k;
$$;
create or replace function pg_temp.mark() returns bigint language sql as $$ select coalesce(max(id), 0) from public.push_outbox $$;
grant execute on all functions in schema pg_temp to authenticated;

\echo == 1 settings and the queue are the server's alone
select pg_temp.check((select char_length(token) = 64 from public.push_settings), 'a token for calling push-send');
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error($$select * from public.push_settings$$, 'permission denied');
select pg_temp.expect_error($$select * from public.push_outbox$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_notify_many(array['22222222-2222-2222-2222-222222222222'::uuid], 'wins', 't', 'b')$$, 'permission denied');
select pg_temp.expect_error($$select * from public.push_claim(10)$$, 'permission denied');
select pg_temp.check(public.push_public_key() is null, 'the browser key: made by push-send the first time');

\echo == 2 signing a phone or browser up
select pg_temp.expect_error($$select public.push_register('web', 'https://push.example.com/abc123', null)$$, 'bad_keys');
select pg_temp.expect_error($$select public.push_register('fax', 'tok-123456789')$$, 'bad_platform');
select pg_temp.expect_error($$select public.push_register('ios', 'short')$$, 'bad_token');
select public.push_register('ios', 'ios-token-jordan', null, 'iPhone app');
select public.push_register('web', 'https://push.example.com/jordan', '{"p256dh":"BP...","auth":"aa"}', 'Chrome');
select pg_temp.check((select count(*) = 2 from public.push_devices), 'Jordan sees their two devices');
select pg_temp.check((select keys is null from public.push_devices where platform = 'ios'), 'a phone keeps no browser keys');
select pg_temp.check((select wins and cheers and challenges and megaphone and urgent and badges from public.notification_prefs), 'everything on to start');
-- the same phone, someone else signs in: it moves to them
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select public.push_register('ios', 'ios-token-jordan', null, 'iPhone app');
select pg_temp.check((select count(*) = 1 from public.push_devices), 'Riley now has the phone');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 1 from public.push_devices), 'and Jordan only the browser');
select public.push_unregister('https://push.example.com/jordan');
select pg_temp.check((select count(*) = 0 from public.push_devices), 'signing out removes it');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select public.push_unregister('https://push.example.com/jordan');
select pg_temp.check((select count(*) = 1 from public.push_devices), 'nobody removes someone else''s');
reset role;
-- devices for the rest of the tests (everyone but Casey)
insert into public.push_devices (user_id, platform, token) values
 ('11111111-1111-1111-1111-111111111111', 'ios', 'tok-morgan-1'), ('33333333-3333-3333-3333-333333333333', 'android', 'tok-dana-1'),
 ('22222222-2222-2222-2222-222222222222', 'ios', 'tok-jordan-1'), ('55555555-5555-5555-5555-555555555555', 'ios', 'tok-sam-1');

\echo == 3 who gets queued
select pg_temp.mark() as m \gset
select public.pl_notify_many(array['22222222-2222-2222-2222-222222222222', '66666666-6666-6666-6666-666666666666']::uuid[], 'wins', 'T', 'Hello', '/', 'x1');
select pg_temp.check(pg_temp.queued(:m, 'wins') = 'Jordan: Hello', 'only people with a device');
select public.pl_notify_many(array['22222222-2222-2222-2222-222222222222']::uuid[], 'wins', 'T', 'Hello', '/', 'x1');
select pg_temp.check(pg_temp.queued(:m, 'wins') = 'Jordan: Hello', 'the same thing twice within the hour: once');
insert into public.notification_prefs (user_id, wins) values ('33333333-3333-3333-3333-333333333333', false);
select public.pl_notify_many(array['33333333-3333-3333-3333-333333333333']::uuid[], 'wins', 'T', 'Hi Dana', '/', 'x2');
select public.pl_notify_many(array['33333333-3333-3333-3333-333333333333']::uuid[], 'cheers', 'T', 'Hi Dana', '/', 'x2');
select pg_temp.check(pg_temp.queued(:m, 'wins') = 'Jordan: Hello' and pg_temp.queued(:m, 'cheers') = 'Dana: Hi Dana', 'a kind turned off is skipped; the rest still come');
update public.notification_prefs set wins = true where user_id = '33333333-3333-3333-3333-333333333333';

\echo == 4 Team wins
select pg_temp.mark() as m \gset
insert into public.wins (user_id, kind, detail, solar_system_id) values
 ('22222222-2222-2222-2222-222222222222', 'recruit', '{"recruit_id":"44444444-4444-4444-4444-444444444444"}', 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.queued(:m, 'wins') as q \gset
\echo :q
select pg_temp.check(:'q' = 'Dana: Jordan Ellis recruited Riley "Dynamite" Park. Welcome to the team! | Morgan: Jordan Ellis recruited Riley "Dynamite" Park. Welcome to the team! | Riley: Jordan Ellis recruited Riley "Dynamite" Park. Welcome to the team!',
  'everyone in BIG with a device but Jordan; nobody in BHB');
select set_config('pl.trusted_profile_edit', 'on', false);  -- as the Manage Team save does
update public.profiles set activity_tools = true where id = '55555555-5555-5555-5555-555555555555';  -- BHB starts with them off
select pg_temp.mark() as m \gset
insert into public.wins (user_id, kind, solar_system_id) values ('44444444-4444-4444-4444-444444444444', 'joined', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.wins (user_id, kind, occurred_at, solar_system_id) values ('33333333-3333-3333-3333-333333333333', 'issued', now() - interval '3 days', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.wins (user_id, kind, detail, solar_system_id) values ('66666666-6666-6666-6666-666666666666', 'licensed', '{}', 'aaaaaaaa-0000-0000-0000-000000000002');
select pg_temp.check(pg_temp.queued(:m, 'wins') = 'Sam: Casey Ng is licensed and appointed', '"joined" and old wins skipped; BHB''s win goes to BHB');
select pg_temp.mark() as m \gset
insert into public.wins (user_id, kind, detail, solar_system_id) values
 ('22222222-2222-2222-2222-222222222222', 'sale', '{"with":"33333333-3333-3333-3333-333333333333"}', 'aaaaaaaa-0000-0000-0000-000000000001'),
 ('44444444-4444-4444-4444-444444444444', 'promotion', '{"tier":"SA"}', 'aaaaaaaa-0000-0000-0000-000000000001'),
 ('44444444-4444-4444-4444-444444444444', 'exam', '{"state":"TX"}', 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.check(pg_temp.queued(:m, 'wins') like '%Morgan: Jordan Ellis & Dana Brooks made a sale%'
  and pg_temp.queued(:m, 'wins') not like '%Dana: Jordan Ellis & Dana Brooks%' and pg_temp.queued(:m, 'wins') not like '%Jordan: Jordan Ellis & Dana%',
  'a split sale: not to either of the two');
select pg_temp.check(pg_temp.queued(:m, 'wins') like '%Jordan: Riley "Dynamite" Park was promoted to Senior Associate%'
  and pg_temp.queued(:m, 'wins') like '%Jordan: Riley "Dynamite" Park passed the TX licensing exam%', 'promotions name the level; exams the state');
-- someone with activity tools off doesn't see Team wins, so no pushes
update public.profiles set activity_tools = false where id = '33333333-3333-3333-3333-333333333333';
select pg_temp.mark() as m \gset
insert into public.wins (user_id, kind, solar_system_id) values ('22222222-2222-2222-2222-222222222222', 'pace', 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.check(pg_temp.queued(:m, 'wins') = 'Morgan: Jordan Ellis hit 33 appointments this week! | Riley: Jordan Ellis hit 33 appointments this week!',
  'activity tools off (Dana): no Team wins pushes');
update public.profiles set activity_tools = null where id = '33333333-3333-3333-3333-333333333333';

\echo == 5 high-fives
select id as w from public.wins where kind = 'recruit' \gset
select pg_temp.mark() as m \gset
insert into public.win_reactions (win_id, user_id, emoji) values (:'w', '33333333-3333-3333-3333-333333333333', 'fire');
insert into public.win_reactions (win_id, user_id, emoji) values (:'w', '22222222-2222-2222-2222-222222222222', 'clap');
select pg_temp.check(pg_temp.queued(:m, 'cheers') = 'Jordan: Dana Brooks reacted 🔥 to your recruit', 'to the win''s person, not for your own');
select id as ws from public.wins where kind = 'sale' \gset
select pg_temp.mark() as m \gset
insert into public.win_reactions (win_id, user_id, emoji) values (:'ws', '11111111-1111-1111-1111-111111111111', 'hundred');
select pg_temp.check(pg_temp.queued(:m, 'cheers') = 'Dana: Morgan Lee reacted 💯 to your sale | Jordan: Morgan Lee reacted 💯 to your sale', 'a split sale: both of them');

\echo == 6 MegaPhone
select pg_temp.mark() as m \gset
insert into public.announcements (title, body, ends_at, created_by, solar_system_id)
  values ('Team call at 7', 'Everyone on Zoom tonight.', now() + interval '2 days', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.check(pg_temp.queued(:m, 'megaphone') = 'Dana: Everyone on Zoom tonight. | Jordan: Everyone on Zoom tonight. | Riley: Everyone on Zoom tonight.', 'everyone in BIG but the poster');
select pg_temp.check((select title = '📣 Team call at 7' from public.push_outbox where kind = 'megaphone' limit 1), 'its title on top');
select pg_temp.mark() as m \gset
insert into public.announcements (title, body, audience, ends_at, created_by, solar_system_id)
  values ('Leaders only', 'Promotion night.', 'leaders', now() + interval '2 days', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.announcements (title, body, starts_at, ends_at, created_by, solar_system_id)
  values ('Later', 'Starts tomorrow.', now() + interval '1 day', now() + interval '3 days', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.check(pg_temp.queued(:m, 'megaphone') = 'Dana: Promotion night.', 'leaders only: Dana, not Jordan or Riley; a later post waits');
update public.announcements set starts_at = now() - interval '1 minute' where title = 'Later';
select public.push_due_announcements();
select public.push_due_announcements();
select pg_temp.check(pg_temp.queued(:m, 'megaphone') = 'Dana: Promotion night. | Dana: Starts tomorrow. | Jordan: Starts tomorrow. | Riley: Starts tomorrow.', 'the minute job sends it when it starts, once');

\echo == 7 challenges: who moved in the top 3
delete from public.appointments;
delete from public.challenges;  -- the BIG Bird Blitz the challenges migration set up
insert into public.challenges (title, metrics, starts_at, ends_at, show_until, solar_system_id)
  values ('Blitz', array['appointments', 'recruits'], now() - interval '1 day', now() + interval '5 days', now() + interval '9 days', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.appointments (user_id, client_name) values ('33333333-3333-3333-3333-333333333333', 'D1');
insert into public.appointments (user_id, client_name) values ('33333333-3333-3333-3333-333333333333', 'D2');
insert into public.appointments (user_id, client_name) values ('44444444-4444-4444-4444-444444444444', 'R1');
-- board: Dana 2, Riley 1
select pg_temp.mark() as m \gset
insert into public.appointments (user_id, client_name) values ('22222222-2222-2222-2222-222222222222', 'J1');
select pg_temp.check(pg_temp.queued(:m, 'challenges') = 'Jordan: You''re now 3rd in Appointments set.', 'Jordan joins in 3rd (Riley got to 1 first)');
select pg_temp.mark() as m \gset
insert into public.appointments (user_id, client_name) values ('22222222-2222-2222-2222-222222222222', 'J2');
select pg_temp.check(pg_temp.queued(:m, 'challenges') = 'Jordan: You''re now 2nd in Appointments set. | Riley: Jordan Ellis passed you. You''re now 3rd in Appointments set.',
  'Jordan passes Riley for 2nd');
select pg_temp.mark() as m \gset
insert into public.appointments (user_id, client_name) values ('22222222-2222-2222-2222-222222222222', 'J3');
select pg_temp.check(pg_temp.queued(:m, 'challenges') = 'Dana: Jordan Ellis passed you. You''re now 2nd in Appointments set. | Jordan: You''re in 1st in Appointments set!',
  'and Dana for 1st');
select pg_temp.mark() as m \gset
insert into public.appointments (user_id, client_name, is_follow_up) values ('44444444-4444-4444-4444-444444444444', 'R follow-up', true);
update public.appointments set week_of = '2026-11-21' where client_name = 'J1';
insert into public.appointments (user_id, client_name) values ('22222222-2222-2222-2222-222222222222', 'J4');
select pg_temp.check(pg_temp.queued(:m, 'challenges') = '', 'follow-ups, reschedules inside the dates and moving nowhere: nothing');
-- recruits: an invite used
select pg_temp.mark() as m \gset
insert into public.recruit_invites (upline_id) values ('44444444-4444-4444-4444-444444444444');
update public.recruit_invites set used_at = now(), used_by = gen_random_uuid() where upline_id = '44444444-4444-4444-4444-444444444444';
select pg_temp.check(pg_temp.queued(:m, 'challenges') = 'Riley: You''re in 1st in Recruits!', 'a recruit signs up: Riley takes 1st in Recruits');
-- a challenge that's over moves nobody
update public.challenges set ends_at = now() - interval '1 minute', show_until = now() + interval '5 days', starts_at = now() - interval '2 days';
select pg_temp.mark() as m \gset
insert into public.appointments (user_id, client_name) values ('44444444-4444-4444-4444-444444444444', 'R2');
insert into public.appointments (user_id, client_name) values ('44444444-4444-4444-4444-444444444444', 'R3');
select pg_temp.check(pg_temp.queued(:m, 'challenges') = '', 'after the end: nothing');

\echo == 8 push-send takes batches
select count(*) as waiting from public.push_outbox where sent_at is null \gset
select pg_temp.check((select count(*) from public.push_claim(500)) = :waiting, 'it takes everything waiting');
select pg_temp.check((select count(*) from public.push_claim(500)) = 0, 'and nothing twice while it works');
update public.push_outbox set claimed_at = now() - interval '3 minutes' where id = (select min(id) from public.push_outbox);
select pg_temp.check((select count(*) from public.push_claim(500)) = 1, 'one nobody finished is taken again after 2 minutes');
select pg_temp.check((select attempts = 2 from public.push_outbox where id = (select min(id) from public.push_outbox)), 'counting the tries');
\echo ALL PUSH SQL TESTS PASSED
