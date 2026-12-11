\set ON_ERROR_STOP 1
-- Tool switches: one switch per tool, per person and per solar system. The
-- old activity tools carry over; only super admins change them; the Quoter
-- only where it's offered (EFS).
-- People (stubs/base.sql): BIG: Morgan (super admin), Dana (manager), Jordan + Riley (advisors).
-- BHB: Sam (Super Manager), Casey (advisor under Sam). EFS: Ellis (advisor), added below.
-- Before the migration (see run.mjs): Riley had activity tools off, Casey on.
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false); end $$;
create or replace function pg_temp.expect_error(sql text, want text) returns void language plpgsql as $$
begin execute sql; raise exception 'EXPECTED ERROR % but it worked: %', want, sql;
exception when others then if position(want in sqlerrm) = 0 then raise exception 'WRONG ERROR for %: got "%" want "%"', sql, sqlerrm, want; end if;
  raise notice 'ok (error %)', want; end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create or replace function pg_temp.tool(p uuid, t text) returns boolean language sql as $$
  select public.pl_tool_on(pr, s, t) from public.profiles pr left join public.solar_systems s on s.id = pr.solar_system_id where pr.id = p $$;
grant execute on all functions in schema pg_temp to authenticated;
create policy "own row" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
insert into auth.users values ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'e');
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id)
  select 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'Ellis Vaughn', 'advisor', 'UA', id from public.solar_systems where short_name = 'EFS';

\echo == 1 carried over
select pg_temp.check((select tool_defaults = '{"today":true,"clients":true,"calendar":true,"growth":true,"team":true}' and not quoter from public.solar_systems where short_name = 'BIG'), 'BIG: all five on, no Quoter');
select pg_temp.check((select tool_defaults = '{"today":false,"clients":false,"calendar":false,"growth":false,"team":false}' from public.solar_systems where short_name = 'BHB'), 'BHB: all five off');
select pg_temp.check((select quoter and tool_defaults ->> 'today' = 'false' from public.solar_systems where short_name = 'EFS'), 'EFS: the Quoter offered, activity tools off');
select pg_temp.check((select tools = '{"today":false,"clients":false,"calendar":false,"growth":false,"team":false}' from public.profiles where id = '44444444-4444-4444-4444-444444444444'), 'Riley (turned off before): all five off');
select pg_temp.check((select tools ->> 'clients' = 'true' from public.profiles where id = '66666666-6666-6666-6666-666666666666'), 'Casey (turned on before): on');
select pg_temp.check((select tools = '{}' from public.profiles where id = '22222222-2222-2222-2222-222222222222'), 'Jordan (no setting): follows BIG');

\echo == 2 whether a tool is on
select pg_temp.check(pg_temp.tool('22222222-2222-2222-2222-222222222222', 'clients') and not pg_temp.tool('22222222-2222-2222-2222-222222222222', 'quoter'), 'Jordan: Clients on, no Quoter (BIG)');
select pg_temp.check(not pg_temp.tool('44444444-4444-4444-4444-444444444444', 'today'), 'Riley: Today off');
select pg_temp.check(pg_temp.tool('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'quoter') and not pg_temp.tool('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'clients'), 'Ellis (EFS): the Quoter, no Clients');
select pg_temp.check(pg_temp.tool('11111111-1111-1111-1111-111111111111', 'quoter') and pg_temp.tool('11111111-1111-1111-1111-111111111111', 'team'), 'super admins: everything, the Quoter too');
select pg_temp.check(public.pl_tool_on(null::public.profiles, null::public.solar_systems, 'today') = false, 'nobody: nothing');

set role authenticated;
\echo == 3 only super admins change tools
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error($$select public.pl_admin_save_person('66666666-6666-6666-6666-666666666666', '{"tools":{"calendar":false}}', null)$$, 'not_allowed_tools');
select pg_temp.expect_error($$update public.profiles set tools = '{"calendar":false}' where id = '66666666-6666-6666-6666-666666666666'$$, 'Only super admins can turn tools on or off');
select pg_temp.expect_error($$select public.pl_set_system_tools((select id from public.solar_systems where short_name = 'BHB'), '{"today":true}')$$, 'not_allowed');
-- sending what's already saved isn't a change
select public.pl_admin_save_person('66666666-6666-6666-6666-666666666666', '{"tools":{"clients":true},"display_name":"Casey Ngo"}', null);
select pg_temp.check((select display_name = 'Casey Ngo' from public.profiles where id = '66666666-6666-6666-6666-666666666666'), 'a Super Manager still edits the rest');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.expect_error($$update public.profiles set tools = '{"quoter":true}' where id = '22222222-2222-2222-2222-222222222222'$$, 'Not authorized');

\echo == 4 a super admin, one person
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":{"payroll":true}}', null)$$, 'bad_tools');
select pg_temp.expect_error($$select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":{"today":"yes"}}', null)$$, 'bad_tools');
select pg_temp.expect_error($$select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":["today"]}', null)$$, 'bad_tools');
select pg_temp.expect_error($$select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":{"quoter":true}}', null)$$, 'tool_not_offered');
select (public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":{"calendar":false,"growth":false}}', null)->'tools') as t \gset
select pg_temp.check(:'t'::jsonb = '{"calendar":false,"growth":false}', 'Jordan: Calendar and Growth off, nothing else, no reason needed');
select pg_temp.check((select details = 'Calendar off, Growth off' from public.audit_log where action = 'Changed tools' and target_name = 'Jordan Ellis'), 'logged: Changed tools (Calendar off, Growth off)');
select pg_temp.check(not pg_temp.tool('22222222-2222-2222-2222-222222222222', 'calendar') and pg_temp.tool('22222222-2222-2222-2222-222222222222', 'today'), 'Calendar off, Today still on');
select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":{"calendar":false}}', null);
select pg_temp.check((select count(*) = 1 from public.audit_log where action = 'Changed tools'), 'saving the same again logs nothing');
select public.pl_admin_save_person('22222222-2222-2222-2222-222222222222', '{"tools":{"calendar":null}}', 'Back to normal');
select pg_temp.check((select tools = '{"growth":false}' from public.profiles where id = '22222222-2222-2222-2222-222222222222'), 'null: back to the solar system''s setting');
select pg_temp.check((select details = 'Calendar back to the default' and reason = 'Back to normal' from public.audit_log where action = 'Changed tools' order by created_at desc, details limit 1), 'logged, with the reason');
select public.pl_admin_save_person('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', '{"tools":{"quoter":false,"clients":true}}', null);
select pg_temp.check(not pg_temp.tool('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'quoter') and pg_temp.tool('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'clients'), 'Ellis: Quoter off, Clients on');
-- the old single switch still works (an older app)
select public.pl_admin_save_person('33333333-3333-3333-3333-333333333333', '{"activity_tools":false}', null);
select pg_temp.check(not pg_temp.tool('33333333-3333-3333-3333-333333333333', 'today'), 'the old switch still turns them off');

\echo == 5 a super admin, a whole solar system
select pg_temp.expect_error($$select public.pl_set_system_tools((select id from public.solar_systems where short_name = 'BHB'), '{"quoter":true}')$$, 'tool_not_offered');
select pg_temp.expect_error($$select public.pl_set_system_tools((select id from public.solar_systems where short_name = 'BHB'), '{"today":null}')$$, 'bad_tools');
select pg_temp.expect_error($$select public.pl_set_system_tools(gen_random_uuid(), '{"today":true}')$$, 'no_system');
select pg_temp.check((public.pl_set_system_tools((select id from public.solar_systems where short_name = 'EFS'), '{"clients":true,"quoter":true}') -> 'tool_defaults' ->> 'clients') = 'true', 'EFS: Clients on for everyone');
select pg_temp.check((select details = 'Clients on' and target_name = 'Elite Financial Services' from public.audit_log where action = 'Changed tools for a solar system'), 'logged (the Quoter was already on)');
reset role;
insert into auth.users values ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'f');
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id)
  select 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'Emery Cole', 'advisor', 'UA', id from public.solar_systems where short_name = 'EFS';
set role authenticated;
select pg_temp.check(pg_temp.tool('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'clients') and pg_temp.tool('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'quoter'), 'someone new in EFS: Clients and the Quoter');
select public.pl_set_system_tools((select id from public.solar_systems where short_name = 'EFS'), '{"clients":false}');
select pg_temp.check(not pg_temp.tool('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', 'clients') and pg_temp.tool('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'clients'), 'off for EFS, but Ellis keeps his own setting');

\echo == 6 the signed-in person, and Team wins pushes
select pg_temp.as_user('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2');
select pg_temp.check(not public.pl_my_tool('quoter') and public.pl_my_tool('clients'), 'pl_my_tool: Ellis');
select pg_temp.as_user('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3');
select pg_temp.check(public.pl_my_tool('quoter'), 'pl_my_tool: Emery has the Quoter');
reset role;
select pg_temp.check(not ('44444444-4444-4444-4444-444444444444' = any(public.pl_system_people((select id from public.solar_systems where short_name = 'BIG'))))
  and '22222222-2222-2222-2222-222222222222' = any(public.pl_system_people((select id from public.solar_systems where short_name = 'BIG'))), 'Team wins pushes: Jordan (Today on), not Riley (off)');
