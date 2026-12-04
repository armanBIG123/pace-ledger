\set ON_ERROR_STOP 1
-- Carrier writing numbers: Elite Financial Services' carriers, a person's
-- numbers (tidied), licensed with any one, and super admins fixing them.
-- People (stubs/base.sql): BIG: Morgan (super admin), Dana, Jordan, Riley. BHB: Sam (Super Manager), Casey.
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false); end $$;
create or replace function pg_temp.expect_error(sql text, want text) returns void language plpgsql as $$
begin execute sql; raise exception 'EXPECTED ERROR % but it worked: %', want, sql;
exception when others then if position(want in sqlerrm) = 0 then raise exception 'WRONG ERROR for %: got "%" want "%"', sql, sqlerrm, want; end if;
  raise notice 'ok (error %)', want; end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
grant execute on all functions in schema pg_temp to authenticated;

\echo == 1 the carriers (once, though the migration ran twice)
select pg_temp.check((select writing_carriers = array['Newbridge Term', 'Newbridge Final Expense', 'AFLAC', 'CICA', 'AMAM'] from public.solar_systems where short_name = 'EFS'),
  'EFS: Newbridge Term, Newbridge Final Expense, AFLAC, CICA, AMAM');
select pg_temp.check((select bool_and(writing_carriers is null) from public.solar_systems where short_name in ('BIG', 'BHB')), 'BIG and BHB: none (F&G, as before)');
select pg_temp.check((select bool_and(carrier_writing_numbers = '{}'::jsonb) from public.profiles), 'everyone starts with no carrier numbers');

\echo == 2 someone in EFS adds their own numbers
insert into auth.users (id) values ('77777777-7777-7777-7777-777777777777'), ('88888888-8888-8888-8888-888888888888');
insert into public.profiles (id, display_name, role, solar_system_id, npn) values
  ('77777777-7777-7777-7777-777777777777', 'Ellis Vaughn', 'advisor', (select id from public.solar_systems where short_name = 'EFS'), '87654321'),
  ('88888888-8888-8888-8888-888888888888', 'Emery Cole', 'advisor', (select id from public.solar_systems where short_name = 'EFS'), null);
set role authenticated;
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
update public.profiles set carrier_writing_numbers = '{"Newbridge Term": " NB-1001 ", "AFLAC": "", "CICA": null, " ": "x"}' where id = '77777777-7777-7777-7777-777777777777';
reset role;
select pg_temp.check((select carrier_writing_numbers = '{"Newbridge Term": "NB-1001"}'::jsonb from public.profiles where id = '77777777-7777-7777-7777-777777777777'),
  'trimmed, blanks dropped: ' || (select carrier_writing_numbers::text from public.profiles where id = '77777777-7777-7777-7777-777777777777'));
select pg_temp.check((select licensed_at > now() - interval '1 minute' from public.profiles where id = '77777777-7777-7777-7777-777777777777'),
  'their NPN and one carrier number: licensed (the date is set)');
set role authenticated;
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
select pg_temp.expect_error($$update public.profiles set carrier_writing_numbers = jsonb_build_object('AMAM', repeat('9', 41)) where id = '77777777-7777-7777-7777-777777777777'$$, 'carrier_number_too_long');
select pg_temp.expect_error($$update public.profiles set carrier_writing_numbers = '["NB-1"]' where id = '77777777-7777-7777-7777-777777777777'$$, 'bad_carrier_numbers');
-- someone else can't change them
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
update public.profiles set carrier_writing_numbers = '{"AMAM": "HACK"}' where id = '77777777-7777-7777-7777-777777777777';
reset role;
select pg_temp.check((select not (carrier_writing_numbers ? 'AMAM') from public.profiles where id = '77777777-7777-7777-7777-777777777777'), 'someone else can''t change them');
-- clearing them keeps the licensed date (as with the F&G number)
update public.profiles set carrier_writing_numbers = '{}' where id = '77777777-7777-7777-7777-777777777777';
select pg_temp.check((select licensed_at is not null from public.profiles where id = '77777777-7777-7777-7777-777777777777'), 'cleared later: the licensed date stays');

\echo == 3 the F&G number still works the same
update public.profiles set npn = '111', fg_writing_number = 'FG1' where id = '22222222-2222-2222-2222-222222222222';
select pg_temp.check((select licensed_at is not null from public.profiles where id = '22222222-2222-2222-2222-222222222222'), 'BIG: NPN and F&G: licensed');
select pg_temp.check(public.pl_has_writing_number(null, '{"CICA": "C1"}') and public.pl_has_writing_number('FG', '{}') and not public.pl_has_writing_number(' ', '{"CICA": " "}'),
  'any writing number counts, blanks don''t');

\echo == 4 fixing them from Profiles (super admins; a Super Manager for their own solar system)
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select (r->'carrier_writing_numbers') = '{"AFLAC": "AF-7", "CICA": "CI-42"}'::jsonb and r->>'licensed_at' is null
  from public.admin_update_licensing('88888888-8888-8888-8888-888888888888', '{"carrier_writing_numbers": {"AFLAC": "AF-7", "CICA": " CI-42 ", "AMAM": ""}}') r),
  'a super admin sets the whole set; no NPN yet, so not licensed');
select pg_temp.check((select r->>'licensed_at' is not null and (r->'progress'->>'profile_submitted_on') = '2026-12-01'
  from public.admin_update_licensing('88888888-8888-8888-8888-888888888888', '{"npn": "5555", "profile_submitted_on": "2026-12-01"}') r),
  'then the NPN and the profile date: licensed, numbers kept');
select pg_temp.check((select carrier_writing_numbers = '{"AFLAC": "AF-7", "CICA": "CI-42"}'::jsonb from public.profiles where id = '88888888-8888-8888-8888-888888888888'), 'the numbers weren''t touched');
select pg_temp.expect_error($$select public.admin_update_licensing('88888888-8888-8888-8888-888888888888', '{"carrier_writing_numbers": ["x"]}')$$, 'bad_carrier_numbers');
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error($$select public.admin_update_licensing('88888888-8888-8888-8888-888888888888', '{"carrier_writing_numbers": {"AMAM": "1"}}')$$, 'not_allowed');
reset role;
