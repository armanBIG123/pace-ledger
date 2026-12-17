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
