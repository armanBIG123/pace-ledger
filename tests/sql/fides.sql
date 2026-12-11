\set ON_ERROR_STOP 1
-- Fides Insurance Group: a fourth solar system set up like Elite Financial
-- Services (contracting on its own with its carriers, the Quoter, no
-- activity tools to start).
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
insert into auth.users values ('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1', 'f');
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id)
  select 'f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1', 'Avery Stone', 'advisor', 'UA', id from public.solar_systems where short_name = 'FIDES';

select pg_temp.check((select count(*) = 1 from public.solar_systems where short_name = 'FIDES' and name = 'Fides Insurance Group'), 'Fides Insurance Group, once');
select pg_temp.check((select not contracting and quoter and array_length(writing_carriers, 1) = 16 and writing_carriers[1] = 'AFLAC' from public.solar_systems where short_name = 'FIDES'),
  'its own contracting, the Quoter, 16 carriers');
select pg_temp.check((select public.pl_tool_on(p, s, 'quoter') and not public.pl_tool_on(p, s, 'today') and not public.pl_tool_on(p, s, 'clients')
  from public.profiles p join public.solar_systems s on s.id = p.solar_system_id where p.id = 'f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1'), 'someone in Fides: the Quoter, no activity tools');
select pg_temp.check(not public.pl_contracts_here('f1f1f1f1-f1f1-f1f1-f1f1-f1f1f1f1f1f1'), 'no BIG contracting for them');
select pg_temp.check((select count(*) = 4 from public.solar_systems), 'four solar systems');
