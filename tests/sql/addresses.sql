\set ON_ERROR_STOP 1
-- Each solar system's own web address: Fides has its portal, the others
-- stay on big-pace-ledger.com; only a bare https:// address is allowed.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create or replace function pg_temp.rejects(addr text) returns boolean language plpgsql as $$
begin
  update public.solar_systems set app_url = addr where short_name = 'EFS';
  update public.solar_systems set app_url = null where short_name = 'EFS';
  return false;
exception when check_violation then return true;
end $$;

select pg_temp.check((select app_url = 'https://portal.fidesinsurancegroup.com' from public.solar_systems where short_name = 'FIDES'), 'Fides: https://portal.fidesinsurancegroup.com');
select pg_temp.check((select count(*) = 0 from public.solar_systems where short_name <> 'FIDES' and app_url is not null), 'everyone else: none (big-pace-ledger.com)');
select pg_temp.check(pg_temp.rejects('http://portal.example.com'), 'not http://');
select pg_temp.check(pg_temp.rejects('https://portal.example.com/path'), 'no path');
select pg_temp.check(pg_temp.rejects('https://portal.example.com/'), 'no trailing slash');
select pg_temp.check(pg_temp.rejects('https://evil.com?x=https://portal.example.com'), 'no query');
select pg_temp.check(pg_temp.rejects('javascript:alert(1)'), 'nothing else');
select pg_temp.check(pg_temp.rejects('https://localhost'), 'a real domain');
update public.solar_systems set app_url = 'https://efs.example.com' where short_name = 'EFS';
select pg_temp.check((select app_url = 'https://efs.example.com' from public.solar_systems where short_name = 'EFS'), 'a good address saves');
update public.solar_systems set app_url = null where short_name = 'EFS';
