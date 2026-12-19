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

\echo == 6 corporation name and EIN
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.expect_error($$select public.pl_desk_update('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"ein":"12-345"}')$$, 'bad_ein');
select pg_temp.expect_error($$select public.pl_desk_update('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"corp_name":"A"}')$$, 'bad_corp');
select pg_temp.check((select r ->> 'corp_name' = 'Stone Insurance Agency LLC' and r ->> 'ein' = '12-3456789'
  from public.pl_desk_update('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"corp_name":"  Stone   Insurance Agency LLC ","ein":"123456789"}') r), 'the desk adds a corporation and EIN (tidied)');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where action = 'Contracting desk' and target_name = 'Avery Stone' and details = 'corporation name updated, EIN updated')
  and not exists (select 1 from public.audit_log where coalesce(details, '') || coalesce(reason, '') ~ '3456789'), 'logged, without the EIN');
set role authenticated;
select pg_temp.check((select e ->> 'ein' from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Avery Stone') = '12-3456789', 'on the board');
select public.pl_desk_update('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"note":"same"}');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where target_name = 'Avery Stone' and details = 'note')
  and (select count(*) = 1 from public.audit_log where target_name = 'Avery Stone' and details like '%corporation%'), 'an unchanged corporation isn''t logged again');
set role authenticated;
-- the agent's own
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.check((select r ->> 'ein' = '98-7654321' and r ->> 'corp_name' = 'Ortiz Financial Inc' from public.pl_my_business('{"corp_name":"Ortiz Financial Inc","ein":"98 7654321"}') r), 'Jamie adds her own');
select pg_temp.check((select count(*) = 1 and min(corp_name) = 'Ortiz Financial Inc' from public.agent_business), 'she reads only her own');
select pg_temp.expect_error($$insert into public.agent_business (user_id, corp_name) values ('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', 'x y')$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_put_business('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'Mine Now', null, 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', true, false)$$, 'permission denied');
select pg_temp.check((select r ->> 'ein' is null and r ->> 'corp_name' = 'Ortiz Financial Inc' from public.pl_my_business('{"ein":""}') r), 'she clears just her EIN');
select pg_temp.check((select r ->> 'corp_name' is null from public.pl_my_business('{"corp_name":null}') r), 'and her corporation');
select pg_temp.check((select count(*) = 0 from public.agent_business), 'nothing left on file');
reset role;
select pg_temp.check((select count(*) = 3 from public.audit_log where action = 'Business details' and target_name = 'Jamie Ortiz'), 'each change logged');
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error($$select public.pl_my_business('{"corp_name":"Jordan LLC"}')$$, 'not_offered');

\echo == 7 a carrier's %, level and office status
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.expect_error($$select public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'Acme Life', '{"pct":"90"}')$$, 'bad_carrier');
select pg_temp.expect_error($$select public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"pct":"250"}')$$, 'bad_pct');
select pg_temp.expect_error($$select public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"pct":"ninety"}')$$, 'bad_pct');
select pg_temp.expect_error($$select public.pl_desk_terms('22222222-2222-2222-2222-222222222222', 'AFLAC', '{"pct":"90"}')$$, 'not_allowed');
select pg_temp.check((select r -> 'terms' -> 'CICA' ->> 'pct' = '102.5' and r -> 'terms' -> 'CICA' ->> 'level' = 'Level 3' and r -> 'terms' -> 'CICA' ->> 'office_status' = 'Sent to carrier'
  from public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'CICA', '{"pct":"102.5%","level":" Level  3 ","office_status":"Sent to carrier"}') r), 'CICA: 102.5%, Level 3, sent to carrier');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where action = 'Contracting desk' and details = 'CICA: 102.5%, level Level 3, office status: Sent to carrier'), 'logged');
set role authenticated;
select pg_temp.check((select r -> 'terms' -> 'CICA' ->> 'pct' = '102.5' and r -> 'terms' -> 'CICA' ->> 'office_status' = 'Approved'
  from public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'CICA', '{"office_status":"Approved"}') r), 'office status changes alone; the rest stays');
select pg_temp.check((select (public.pl_desk_board(:'fides') -> 0 -> 'requests' -> 'CICA' ->> 'status') = 'pending'), 'the status agents see is separate (still pending)');
select pg_temp.check((select not ((r -> 'terms') ? 'CICA') from public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'CICA', '{"pct":"","level":null,"office_status":""}') r), 'all cleared: gone');
select public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"pct":"90","level":"90","office_status":"Pending paperwork"}');
-- agents never see these
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
select pg_temp.expect_error($$select * from public.carrier_terms$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"office_status":"Approved"}')$$, 'not_allowed');
select pg_temp.expect_error($$select public.pl_desk_row('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2')$$, 'permission denied');
select pg_temp.check((select count(*) = 1 and min(ein) = '12-3456789' from public.agent_business), 'Avery reads his own corporation and EIN');

\echo == 8 SureLC links and the AML course
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.expect_error($$select public.pl_desk_update('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', '{"surelc_link":"https://evil.example.com/surancebay.com/x"}')$$, 'bad_surelc_link');
select pg_temp.expect_error($$select public.pl_desk_update('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', '{"surelc_link":"http://surelc.surancebay.com/producer/#/signup?id=1"}')$$, 'bad_surelc_link');
select pg_temp.expect_error($$select public.pl_desk_update('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', '{"surelc_link":"https://surancebay.com.evil.io/x"}')$$, 'bad_surelc_link');
select pg_temp.check((select r ->> 'surelc_link' = 'https://surelc.surancebay.com/producer/#/signup?gaId=1234' and r -> 'surelc' ->> 'from_name' = 'Fran Lake'
  from public.pl_desk_update('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', '{"surelc_link":" https://surelc.surancebay.com/producer/#/signup?gaId=1234 "}') r), 'the desk sets Fran''s team link');
select pg_temp.check((select e -> 'surelc' ->> 'from_name' = 'Fran Lake' and e ->> 'surelc_link' is null from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Avery Stone'), 'Avery (under Fran) gets Fran''s link');
select public.pl_desk_update('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"surelc_link":"https://surelc.surancebay.com/producer/#/signup?gaId=999"}');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where target_name = 'Fran Lake' and details like 'SureLC link set: https://surelc.surancebay.com/%'), 'logged');
set role authenticated;
-- what agents get
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
select pg_temp.check((public.pl_my_surelc_link() ->> 'url') = 'https://surelc.surancebay.com/producer/#/signup?gaId=1234', 'Avery opens SureLC with Fran''s link');
select pg_temp.expect_error($$select * from public.surelc_links$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_surelc_link_for('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3')$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_desk_update('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"surelc_link":"https://surelc.surancebay.com/x"}')$$, 'not_allowed');
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.check((public.pl_my_surelc_link() ->> 'url') like '%gaId=999', 'Jamie has a link of their own, so it wins');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check(public.pl_my_surelc_link() is null, 'nobody above Jordan has one: none');
-- AML
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
insert into public.licensing_progress (user_id, aml_completed_on) values ('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '2026-12-01')
  on conflict (user_id) do update set aml_completed_on = excluded.aml_completed_on;
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.check((select e -> 'progress' ->> 'aml_completed_on' from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Avery Stone') = '2026-12-01', 'Avery marks the AML course; the desk sees it');
select pg_temp.expect_error($$select public.pl_desk_update('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"aml_completed_on":"2099-01-01"}')$$, 'bad_aml_date');
select pg_temp.check((public.pl_desk_update('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"aml_completed_on":"2025-06-02"}') -> 'progress' ->> 'aml_completed_on') = '2025-06-02', 'the desk fixes Jamie''s AML date');
select pg_temp.check((public.pl_desk_update('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', '{"surelc_link":""}') ->> 'surelc_link') is null, 'Fran''s link removed');
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
select pg_temp.check(public.pl_my_surelc_link() is null, 'and Avery has none now');

\echo == 9 contracted dates and level changes
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.expect_error($$select public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"contracted_on":"2099-01-01"}')$$, 'bad_contracted_on');
select pg_temp.expect_error($$select public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"contracted_on":"June 1"}')$$, 'bad_contracted_on');
select pg_temp.check((select r -> 'terms' -> 'AFLAC' ->> 'contracted_on' = (current_date - 30)::text and r -> 'terms' -> 'AFLAC' ->> 'pct' = '90'
  from public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', jsonb_build_object('contracted_on', (current_date - 30)::text)) r), 'AFLAC contracted 30 days ago; the % stays');
select pg_temp.check((select r -> 'terms' -> 'CICA' ->> 'contracted_on' = '2025-01-15' and r -> 'terms' -> 'CICA' ->> 'level' is null
  from public.pl_desk_terms('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'CICA', '{"contracted_on":"2025-01-15"}') r), 'a contracted date on its own is enough to keep');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where details = 'CICA: contracted Jan 15, 2025'), 'logged');
set role authenticated;
-- months per carrier
select pg_temp.check((select r ->> 'AFLAC' = '6' and r ->> 'CICA' = '6' from public.pl_desk_rules(:'fides') r), '6 months unless set');
select pg_temp.expect_error(format('select public.pl_desk_set_rule(%L, %L, 99)', :'fides', 'AFLAC'), 'bad_months');
select pg_temp.expect_error(format('select public.pl_desk_set_rule(%L, %L, 3)', :'fides', 'Acme Life'), 'bad_carrier');
select pg_temp.check((select r ->> 'CICA' = '12' and r ->> 'AFLAC' = '6' from public.pl_desk_set_rule(:'fides', 'CICA', 12) r), 'CICA: 12 months');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where target_name = 'Fides Insurance Group' and details = 'CICA: level changes after 12 months contracted (was 6)'), 'logged');
select pg_temp.check(public.pl_level_change_from('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'CICA') = '2026-01-15', 'CICA: Jan 15, 2025 + 12 months');
select pg_temp.check(public.pl_level_change_from('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC') = (current_date - 30 + interval '6 months')::date, 'AFLAC: 6 months after');
set role authenticated;
-- a request
select pg_temp.expect_error($$select public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"from_level":"90"}')$$, 'to_level_required');
select pg_temp.expect_error($$select public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"to_level":"100","requested_on":"2099-01-01"}')$$, 'bad_requested_on');
select pg_temp.expect_error($$select public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"to_level":"100","to_pct":"300"}')$$, 'bad_pct');
select pg_temp.expect_error($$select public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"to_level":"100","status":"maybe"}')$$, 'bad_status');
select pg_temp.expect_error($$select public.pl_desk_level_change('22222222-2222-2222-2222-222222222222', 'AFLAC', '{"to_level":"100"}')$$, 'not_allowed');
select pg_temp.check((select jsonb_array_length(r -> 'level_changes') = 1 and r -> 'level_changes' -> 0 ->> 'status' = 'requested' and r -> 'level_changes' -> 0 ->> 'requested_by' = 'Fran Lake'
    and r -> 'level_changes' -> 0 ->> 'requested_on' = current_date::text and r -> 'level_changes' -> 0 ->> 'to_pct' = '100'
  from public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"from_level":"90","to_level":" 100 ","to_pct":"100%","requested_by":"Fran  Lake"}') r), 'AFLAC 90 → 100 requested today by Fran');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where details like 'AFLAC: level change 90 → 100 (100%) requested % by Fran Lake, before they can have one (%)'), 'logged as early');
set role authenticated;
reset role;
select id as change from public.level_changes where carrier = 'AFLAC' \gset
set role authenticated;
select pg_temp.expect_error(format('select public.pl_desk_level_change(%L, %L, %L)', 'f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'CICA', jsonb_build_object('id', :'change', 'status', 'approved')), 'no_level_change');
select pg_temp.check((select r -> 'level_changes' -> 0 ->> 'status' = 'submitted' and r -> 'level_changes' -> 0 ->> 'decided_on' is null
  from public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', jsonb_build_object('id', :'change', 'status', 'submitted')) r), 'submitted to the carrier');
select pg_temp.check((select r -> 'level_changes' -> 0 ->> 'status' = 'approved' and r -> 'level_changes' -> 0 ->> 'decided_on' = current_date::text
    and r -> 'terms' -> 'AFLAC' ->> 'level' = '100' and r -> 'terms' -> 'AFLAC' ->> 'pct' = '100' and r -> 'terms' -> 'AFLAC' ->> 'office_status' = 'Pending paperwork'
  from public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', jsonb_build_object('id', :'change', 'status', 'approved')) r), 'approved: AFLAC is now level 100 at 100%, the rest stays');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where details = 'AFLAC: level change 90 → 100 (100%): approved'), 'logged');
set role authenticated;
-- a second one, on a carrier with no terms yet, then removed
select pg_temp.check((select (r -> 'terms') ? 'AMAM' and r -> 'terms' -> 'AMAM' ->> 'level' = 'Gold' and r -> 'terms' -> 'AMAM' ->> 'pct' is null
  from public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AMAM', '{"to_level":"Gold","status":"approved","requested_on":"2026-01-02","decided_on":"2026-01-05"}') r), 'approved on entry: AMAM gets its level');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where details = 'AMAM: level change to Gold requested Jan 2, 2026, no contracted date on file, approved'), 'logged: no contracted date');
select id as amam from public.level_changes where carrier = 'AMAM' \gset
set role authenticated;
select pg_temp.expect_error(format('select public.pl_desk_level_change(%L, %L, %L)', 'f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AMAM', jsonb_build_object('id', :'amam', 'decided_on', '2025-12-01')), 'bad_decided_on');
select pg_temp.check((select jsonb_array_length(r -> 'level_changes') = 1
  from public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AMAM', jsonb_build_object('id', :'amam', 'delete', true)) r), 'removed');
select pg_temp.check((select e -> 'level_changes' -> 0 ->> 'carrier' = 'AFLAC' from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Avery Stone'), 'on the board');
-- agents never see any of it
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
select pg_temp.expect_error($$select * from public.level_changes$$, 'permission denied');
select pg_temp.expect_error($$select * from public.carrier_rules$$, 'permission denied');
select pg_temp.expect_error(format('select public.pl_desk_rules(%L)', :'fides'), 'not_allowed');
select pg_temp.expect_error(format('select public.pl_desk_set_rule(%L, %L, 1)', :'fides', 'AFLAC'), 'not_allowed');
select pg_temp.expect_error($$select public.pl_desk_level_change('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC', '{"to_level":"110"}')$$, 'not_allowed');
select pg_temp.expect_error($$select public.pl_level_change_from('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'AFLAC')$$, 'permission denied');

\echo == 10 licensing dates
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.expect_error($$select public.pl_desk_licensing('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"exam_passed_on":"2099-01-01"}')$$, 'bad_licensing_date');
select pg_temp.expect_error($$select public.pl_desk_licensing('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"course_started_on":"soon"}')$$, 'bad_licensing_date');
select pg_temp.expect_error($$select public.pl_desk_licensing('22222222-2222-2222-2222-222222222222', '{"course_started_on":"2026-01-01"}')$$, 'not_allowed');
select pg_temp.check((select r -> 'progress' ->> 'course_started_on' = '2026-11-02' and r -> 'progress' ->> 'exam_on' = (current_date + 10)::text
  from public.pl_desk_licensing('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', jsonb_build_object('course_started_on', '2026-11-02', 'exam_on', (current_date + 10)::text)) r), 'course started, exam booked ahead');
select pg_temp.check((select r -> 'progress' ->> 'course_started_on' is null and r -> 'progress' ->> 'aml_completed_on' = '2025-06-02'
  from public.pl_desk_licensing('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"course_started_on":""}') r), 'cleared; the rest stays');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where target_name = 'Jamie Ortiz' and details like 'course started Nov 2, 2026, exam date %'), 'logged');
set role authenticated;
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.expect_error($$select public.pl_desk_licensing('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{"exam_passed_on":"2026-12-01"}')$$, 'not_allowed');

\echo == 11 each agent's carriers
-- Fran's team: Desi, Avery, Jamie. Jamie is an agent.
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.check((select carrier_list is null from public.profiles where id = 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3'), 'to start: all of Fides'' carriers');
select pg_temp.expect_error($$select public.pl_desk_set_carriers('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', array['AFLAC'])$$, 'not_allowed');
reset role;
-- an agent can't change their own (the table's own rules aside)
select pg_temp.expect_error($$update public.profiles set carrier_list = array['AFLAC'] where id = 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3'$$, 'Only the Contracting desk');
set role authenticated;
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.expect_error($$select public.pl_desk_set_carriers('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', array['AFLAC', 'Acme Life'])$$, 'bad_carrier');
select pg_temp.expect_error($$select public.pl_desk_set_carriers('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', '{}'::text[])$$, 'no_carriers');
select pg_temp.expect_error($$select public.pl_desk_set_carriers('22222222-2222-2222-2222-222222222222', array['AFLAC'])$$, 'not_allowed');
select pg_temp.check((select r -> 'carriers' = '["AFLAC", "AMAM"]'::jsonb and (r ->> 'also_set')::int = 0
  from public.pl_desk_set_carriers('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', array['AMAM', 'AFLAC', 'AMAM']) r), 'Jamie: AFLAC and AMAM, in Fides'' order, once each');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where target_name = 'Jamie Ortiz' and details like 'carriers (2 of %): AFLAC, AMAM'), 'logged');
set role authenticated;
select pg_temp.check((select e -> 'carriers' = '["AFLAC", "AMAM"]'::jsonb and e ->> 'manager_id' = 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0'
  from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Jamie Ortiz'), 'on the board, with their upline''s id');
-- for everyone under Fran: Desi, Avery and Jamie (Jamie already has them)
select pg_temp.check((select (r ->> 'also_set')::int = 2 from public.pl_desk_set_carriers('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', array['AFLAC', 'AMAM'], true) r), 'Fran and the 2 under her who changed');
select pg_temp.check((select count(*) = 4 from public.profiles where solar_system_id = :'fides' and carrier_list = array['AFLAC', 'AMAM']), 'all four have them');
select pg_temp.check((select count(*) = 0 from public.profiles where solar_system_id <> :'fides' and carrier_list is not null), 'nobody outside Fides');
-- all of them is the same as none picked
select pg_temp.check((select r -> 'carriers' = 'null'::jsonb
  from public.pl_desk_set_carriers('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', (select writing_carriers from public.solar_systems where short_name = 'FIDES')) r), 'every carrier: back to all');
select pg_temp.check((select r -> 'carriers' = 'null'::jsonb from public.pl_desk_set_carriers('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', null) r), 'or none given');
-- agents see their own
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.check((select carrier_list = array['AFLAC', 'AMAM'] from public.profiles where id = auth.uid()), 'Desi reads her own carriers');

\echo == 12 the Contracting role
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"role":"contracting"}', 'test')$$, 'role_not_offered');
select public.pl_admin_save_person('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1', '{"role":"contracting","tools":{"desk":null}}', 'Contracting team');
reset role;
select pg_temp.check((select role = 'contracting' and not (coalesce(tools, '{}'::jsonb) ? 'desk') from public.profiles where id = 'f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1'), 'Desi is Contracting, desk back to the default');
select pg_temp.check(exists (select 1 from public.audit_log where action = 'Changed role' and details = 'Advisor → Contracting'), 'logged');
select pg_temp.check((select public.pl_tool_on(p, s, 'desk') and not public.pl_tool_on(p, s, 'today') and not public.pl_tool_on(p, s, 'team') and not public.pl_tool_on(p, s, 'clients')
  from public.profiles p join public.solar_systems s on s.id = p.solar_system_id where p.id = 'f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1'), 'Contracting: the desk on, activity tools off');
set role authenticated;
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.check(public.pl_desk_ok(:'fides'), 'Desi works the desk');
select pg_temp.check((select count(*) = 0 from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Desi Park'), 'and isn''t on the board');
select pg_temp.check((select count(*) = 3 from jsonb_array_elements(public.pl_desk_board(:'fides'))), 'the board: Fran, Avery and Jamie');
select pg_temp.as_user('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0');
select public.pl_admin_save_person('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"role":"contracting"}', 'test');
select public.pl_admin_save_person('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"role":"advisor"}', 'test');
select pg_temp.expect_error($$select public.pl_admin_save_person('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', '{"role":"super_manager"}', 'test')$$, 'not_allowed_role');
select pg_temp.check((select role = 'advisor' from public.profiles where id = 'f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2'), 'a Super Manager switches Advisor and Contracting, nothing higher');

\echo == 13 documents on an agent's card
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
insert into public.agent_documents (user_id, file_path, file_name, kind, shared)
  values ('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3/1-eo.pdf', ' E&O certificate.pdf ', 'certificate', false);
select pg_temp.check((select shared and uploaded_by = auth.uid() and file_name = 'E&O certificate.pdf' and uploaded_by_name = 'Jamie Ortiz' from public.agent_documents where file_path like '%1-eo.pdf'), 'an agent''s own: always shared, stamped');
select pg_temp.expect_error($$insert into public.agent_documents (user_id, file_path, file_name) values ('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2', 'f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2/x.pdf', 'x.pdf')$$, 'row-level security');
select pg_temp.expect_error($$insert into public.agent_documents (user_id, file_path, file_name) values ('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', 'f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2/x.pdf', 'x.pdf')$$, 'row-level security');
insert into storage.objects (bucket_id, name) values ('agent-docs', 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3/1-eo.pdf');
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
insert into public.agent_documents (user_id, file_path, file_name, kind, carrier)
  values ('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3', 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3/2-levels.png', 'NewBridge levels.png', 'screenshot', 'AMAM');
insert into storage.objects (bucket_id, name) values ('agent-docs', 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3/2-levels.png');
select pg_temp.check((select count(*) = 2 from public.agent_documents where user_id = 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3'), 'the desk sees both');
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.check((select count(*) = 1 from public.agent_documents), 'Jamie: only his own (the desk''s is office only)');
select pg_temp.check((select count(*) = 1 from storage.objects where bucket_id = 'agent-docs'), 'and only that file');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('agent-docs', 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3/3-other.pdf')$$, 'row-level security');
update public.agent_documents set shared = false;
delete from public.agent_documents where file_path like '%2-levels.png';
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.check((select count(*) = 2 and bool_and(shared = (kind = 'certificate')) from public.agent_documents), 'an agent can''t hide or delete the desk''s');
update public.agent_documents set shared = true where file_path like '%2-levels.png';
select pg_temp.expect_error($$update public.agent_documents set file_path = 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3/9.pdf' where file_path like '%2-levels.png'$$, 'Only the name');
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.check((select count(*) = 2 from public.agent_documents), 'shared: Jamie sees it now');
delete from storage.objects where name like '%1-eo.pdf';
delete from public.agent_documents where file_path like '%1-eo.pdf';
select pg_temp.check((select count(*) = 1 from public.agent_documents), 'Jamie deletes what he added');
select pg_temp.as_user('f2f2f2f2-f2f2-f2f2-f2f2-f2f2f2f2f2f2');
select pg_temp.check((select count(*) = 0 from public.agent_documents) and (select count(*) = 0 from storage.objects where bucket_id = 'agent-docs'), 'another agent sees none of it');
reset role;
select pg_temp.check((select count(*) = 4 from public.audit_log where action = 'Documents'), 'added, added, shared, deleted: all logged');
select pg_temp.check((select public and file_size_limit = 26214400 from storage.buckets where id = 'agent-docs') is false, 'a private bucket');

\echo == 14 new agent intake and My team's contracting
insert into auth.users values ('f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4', 'e'), ('f5f5f5f5-f5f5-f5f5-f5f5-f5f5f5f5f5f5', 'f');
insert into public.recruit_invites (id, upline_id, created_by, intake_carriers, intake_note) values
  ('a4a4a4a4-a4a4-a4a4-a4a4-a4a4a4a4a4a4', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', array['AMAM', 'AFLAC', 'Acme Life'], '  Coming from another IMO; needs a release. '),
  ('a5a5a5a5-a5a5-a5a5-a5a5-a5a5a5a5a5a5', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', null, null);
select pg_temp.expect_error($$insert into public.recruit_invites (upline_id, created_by, intake_note) values ('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0', repeat('x', 501))$$, 'recruit_invites_intake_size');
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id, manager_id)
  values ('f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4', 'Riley Moss', 'advisor', 'UA', :'fides', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0'),
         ('f5f5f5f5-f5f5-f5f5-f5f5-f5f5f5f5f5f5', 'Casey Lin', 'advisor', 'UA', :'fides', 'f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0');
update public.recruit_invites set used_at = now(), used_by = 'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4' where id = 'a4a4a4a4-a4a4-a4a4-a4a4-a4a4a4a4a4a4';
update public.recruit_invites set used_at = now(), used_by = 'f5f5f5f5-f5f5-f5f5-f5f5-f5f5f5f5f5f5' where id = 'a5a5a5a5-a5a5-a5a5-a5a5-a5a5a5a5a5a5';
select pg_temp.check((select carrier_list = array['AFLAC', 'AMAM'] from public.profiles where id = 'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4'), 'Riley''s carriers: what Fran picked, in Fides'' order, Fides'' only');
select pg_temp.check((select note = 'Coming from another IMO; needs a release.' and requested_by_name = 'Fran Lake' and seen_at is null from public.agent_intake where user_id = 'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4'), 'the intake, for the desk');
select pg_temp.check(not exists (select 1 from public.agent_intake where user_id = 'f5f5f5f5-f5f5-f5f5-f5f5-f5f5f5f5f5f5'), 'no intake, nothing for the desk');
set role authenticated;
select pg_temp.as_user('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1');
select pg_temp.check((select e -> 'intake' ->> 'by' = 'Fran Lake' and e -> 'intake' -> 'seen_at' = 'null'::jsonb
  from jsonb_array_elements(public.pl_desk_board(:'fides')) e where e ->> 'name' = 'Riley Moss'), 'on the board: new from Fran');
select pg_temp.check((select r -> 'intake' ->> 'seen_by' = 'Desi Park' from public.pl_desk_intake_seen('f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4') r), 'Got it');
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.expect_error($$select public.pl_desk_intake_seen('f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4')$$, 'not_allowed');
select pg_temp.check((select count(*) = 0 from public.agent_intake), 'agents don''t see intakes');
select pg_temp.check(public.pl_team_contracting() = '[]'::jsonb, 'Jamie leads nobody: an empty team');
select pg_temp.as_user('f0f0f0f0-f0f0-f0f0-f0f0-f0f0f0f0f0f0');
select pg_temp.check((select string_agg(e ->> 'name', ', ' order by e ->> 'name') = 'Avery Stone, Casey Lin, Jamie Ortiz, Riley Moss'
  from jsonb_array_elements(public.pl_team_contracting()) e), 'Fran''s team: agents only (no Desi, not herself)');
select pg_temp.check((select bool_and(not (e ? 'note') and not (e ? 'corp_name') and not (e ? 'intake') and e ? 'requests' and e ? 'numbers')
  from jsonb_array_elements(public.pl_team_contracting()) e), 'no team note, corporation or intake');
reset role;
update public.profiles set manager_id = 'f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3' where id = 'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4';
set role authenticated;
select pg_temp.as_user('f3f3f3f3-f3f3-f3f3-f3f3-f3f3f3f3f3f3');
select pg_temp.check((select string_agg(e ->> 'name', ', ') = 'Riley Moss' and bool_and(e -> 'carriers' = '["AFLAC", "AMAM"]'::jsonb) from jsonb_array_elements(public.pl_team_contracting()) e), 'Jamie leads Riley: just Riley, with her carriers');
