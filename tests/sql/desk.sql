\set ON_ERROR_STOP 1
-- The Contracting desk: who can use it, the board, carrier statuses, NPN,
-- profile submitted and notes, and what agents see of it.
-- People (stubs/base.sql): BIG: Morgan (super admin), Jordan (advisor). BHB: Sam (Super Manager).
-- Fides, added below: Fran (Super Manager), Desi (contracting team), Avery and Jamie (agents).
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false); end $$;
create or replace function pg_temp.expect_error(sql text, want text) returns void language plpgsql as $$
begin execute sql; raise exception 'EXPECTED ERROR % but it worked: %', want, sql;
exception when others then if position(want in sqlerrm) = 0 then raise exception 'WRONG ERROR for %: got "%" want "%"', sql, sqlerrm, want; end if;
  raise notice 'ok (error %)', want; end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
grant execute on all functions in schema pg_temp to authenticated;
insert into auth.users values ('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', 'a'), ('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1', 'b'),
  ('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'c'), ('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', 'd');
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id, manager_id)
  select x.id::uuid, x.name, x.role, 'UA', s.id, x.mgr::uuid from public.solar_systems s,
    (values ('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', 'Fran Lake', 'super_manager', null),
            ('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1', 'Desi Park', 'advisor', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0'),
            ('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'Avery Stone', 'advisor', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0'),
            ('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', 'Jamie Ortiz', 'advisor', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0')) as x(id, name, role, mgr)
  where s.short_name = 'FIDES';
select id as fides from public.solar_systems where short_name = 'FIDES' \gset
select id as big from public.solar_systems where short_name = 'BIG' \gset

set role authenticated;
\echo == 1 who has the desk
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
select pg_temp.check(not public.pl_desk_ok(:'fides'), 'an agent: no desk');
select pg_temp.expect_error(format('select public.pl_desk_board(%L)', :'fides'), 'not_allowed');
select pg_temp.as_user('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0');
select pg_temp.check(public.pl_desk_ok(:'fides') and not public.pl_desk_ok(:'big'), 'a Fides Super Manager: Fides''s desk, nobody else''s');
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.check(not public.pl_desk_ok((select solar_system_id from public.profiles where id = '55555555-5555-5555-5555-555555555555')), 'BHB contracts through BIG: no desk there');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.pl_desk_ok(:'fides') and not public.pl_desk_ok(:'big'), 'a super admin: every desk of a solar system that contracts on its own');
select pg_temp.expect_error($$select public.pl_set_system_tools((select id from public.solar_systems where short_name = 'FIDES'), '{"desk":true}')$$, 'bad_tools');
select pg_temp.expect_error($$select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":{"desk":true}}', null)$$, 'tool_not_offered');
select public.pl_admin_save_person('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1', '{"tools":{"desk":true}}', null);
select pg_temp.check((select details = 'Contracting desk on' from public.audit_log where action = 'Changed tools' and target_name = 'Desi Park'), 'Desi gets the desk (logged)');
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.check(public.pl_desk_ok(:'fides'), 'Desi (contracting team) has Fides''s desk');

\echo == 2 the board
select pg_temp.check((select jsonb_array_length(public.pl_desk_board(:'fides')) = 4), 'everyone in Fides (4), no super admins');
select pg_temp.check((select (public.pl_desk_board(:'fides') -> 0 ->> 'name') = 'Avery Stone' and (public.pl_desk_board(:'fides') -> 0 ->> 'manager') = 'Fran Lake'), 'by name, with their upline');

\echo == 3 carriers
select pg_temp.expect_error($$select public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'Acme Life', 'requested')$$, 'bad_carrier');
select pg_temp.expect_error($$select public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', 'maybe')$$, 'bad_status');
select pg_temp.expect_error($$select public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', 'appointed', ' ')$$, 'number_required');
select pg_temp.expect_error($$select public.pl_desk_carrier('22222222-2222-2222-2222-222222222222', 'AFLAC', 'requested')$$, 'not_allowed');
select pg_temp.check((public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', 'requested', null, ' sent  Monday ') -> 'requests' -> 'AFLAC' ->> 'status') = 'requested', 'AFLAC requested');
reset role;
select pg_temp.check((select note = 'sent Monday' from public.carrier_requests where carrier = 'AFLAC'), 'with its note, tidied');
set role authenticated;
select pg_temp.check((public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', 'appointed', ' AF-55120 ') -> 'numbers' ->> 'AFLAC') = 'AF-55120', 'appointed: the writing number goes on file');
reset role;
select pg_temp.check((select count(*) = 0 from public.carrier_requests where carrier = 'AFLAC'), 'and the request is done');
set role authenticated;
reset role;
select pg_temp.check((select count(*) = 1 from public.audit_log where action = 'Contracting desk' and details = 'AFLAC: appointed (writing number on file)'), 'logged');
set role authenticated;
select public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'CICA', 'pending', null, 'needs E&O');
select public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', 'pending');
reset role;
select pg_temp.check((select not (carrier_writing_numbers ? 'AFLAC') from public.profiles where id = 'f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2'), 'back to pending takes the number off');
set role authenticated;
select public.pl_desk_carrier('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', 'none');
reset role;
select pg_temp.check((select count(*) = 1 from public.carrier_requests where user_id = 'f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2'), 'cleared: only CICA left');
set role authenticated;

\echo == 4 NPN, profile submitted, note
select pg_temp.expect_error($$select public.pl_desk_update('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"npn":"12"}')$$, 'bad_npn');
select pg_temp.check((public.pl_desk_update('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"npn":"2043-1177","profile_submitted_on":"2026-12-10","note":"Waiting on E&O"}') ->> 'npn') = '20431177', 'NPN on file (digits only)');
select pg_temp.check((select e -> 'progress' ->> 'profile_submitted_on' from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Jamie Ortiz') = '2026-12-10', 'profile submitted Dec 10');
reset role;
select pg_temp.check((select details = 'NPN updated, profile submitted Dec 10, note' from public.audit_log where action = 'Contracting desk' and target_name = 'Jamie Ortiz'), 'logged');
set role authenticated;
select public.pl_desk_update('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"note":""}');
select pg_temp.check((select e ->> 'note' from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Jamie Ortiz') is null, 'note cleared');

\echo == 5 what agents see
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
select pg_temp.check((select count(*) = 1 from public.carrier_requests), 'Avery reads his own carrier statuses');
select pg_temp.expect_error($$select * from public.desk_notes$$, 'permission denied');
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.check((select count(*) = 0 from public.carrier_requests), 'Jamie can''t read Avery''s');
