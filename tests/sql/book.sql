\set ON_ERROR_STOP 1
-- Book of business: policy details on sold appointments, a client's own
-- details on prospects, and Clients and Team views on for Fides.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create or replace function pg_temp.refused(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when check_violation then return true; end $$;
insert into auth.users values ('b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1', 'f'), ('b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2', 'k');
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id)
  select 'b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1', 'Avery Stone', 'advisor', 'UA', id from public.solar_systems where short_name = 'FIDES';
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id, tools)
  select 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2', 'Kai Moss', 'advisor', 'UA', id, '{"clients":false}'::jsonb from public.solar_systems where short_name = 'FIDES';

-- Fides: Clients and Team views on, the rest as they were.
select pg_temp.check((select public.pl_tool_on(p, s, 'clients') and public.pl_tool_on(p, s, 'team') and not public.pl_tool_on(p, s, 'today') and public.pl_tool_on(p, s, 'quoter')
  from public.profiles p join public.solar_systems s on s.id = p.solar_system_id where p.id = 'b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1'), 'someone in Fides: Clients and Team views on, Today still off, the Quoter still on');
select pg_temp.check((select not public.pl_tool_on(p, s, 'clients')
  from public.profiles p join public.solar_systems s on s.id = p.solar_system_id where p.id = 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2'), 'someone with their own setting keeps it');
select pg_temp.check((select not (tool_defaults ? 'clients') or (tool_defaults->>'clients')::boolean = false from public.solar_systems where short_name = 'EFS'), 'Elite Financial Services is unchanged');

-- Policy details, signed in as the advisor.
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1","role":"authenticated"}', false);
insert into public.appointments (id, user_id, client_name, carrier, product_type, face_amount, policy_number, draft_date)
  values ('a1a1a1a1-0000-0000-0000-000000000001', 'b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1', 'Ruth Ames', 'AFLAC', 'final_expense', 15000, 'FE-1001', current_date + 5);
select pg_temp.check((select carrier = 'AFLAC' and face_amount = 15000 and policy_status is null and policy_status_at is null from public.appointments where policy_number = 'FE-1001'), 'an advisor saves the carrier, product, face amount, policy number and draft date');
update public.appointments set policy_status = 'underwriting' where policy_number = 'FE-1001';
select pg_temp.check((select policy_status = 'underwriting' and policy_status_at is not null from public.appointments where policy_number = 'FE-1001'), 'a status notes when it changed');
update public.appointments set policy_status = null where policy_number = 'FE-1001';
select pg_temp.check((select policy_status_at is null from public.appointments where policy_number = 'FE-1001'), 'clearing the status clears when');
select pg_temp.check(pg_temp.refused($q$update public.appointments set policy_status = 'sold' where policy_number = 'FE-1001'$q$), 'an unknown status is refused');
select pg_temp.check(pg_temp.refused($q$update public.appointments set product_type = 'car' where policy_number = 'FE-1001'$q$), 'an unknown product is refused');
select pg_temp.check(pg_temp.refused($q$update public.appointments set face_amount = -1 where policy_number = 'FE-1001'$q$), 'a negative face amount is refused');
select pg_temp.check(pg_temp.refused($q$update public.appointments set policy_number = repeat('9', 41) where policy_number = 'FE-1001'$q$), 'a policy number over 40 is refused');

-- A client's own details.
insert into public.prospects (id, user_id, first_name, last_name, date_of_birth, state, beneficiaries)
  values ('c1c1c1c1-0000-0000-0000-000000000001', 'b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1', 'Ruth', 'Ames', '1954-03-02', 'TX', 'Maria Ames (daughter) 100%');
select pg_temp.check((select state = 'TX' and date_of_birth = '1954-03-02' from public.prospects where last_name = 'Ames'), 'date of birth, state and beneficiaries save');
select pg_temp.check(pg_temp.refused($q$update public.prospects set state = 'Texas' where last_name = 'Ames'$q$), 'a state must be two capital letters');
select pg_temp.check(pg_temp.refused($q$update public.prospects set date_of_birth = current_date + 1 where last_name = 'Ames'$q$), 'a date of birth in the future is refused');
select pg_temp.check(pg_temp.refused($q$update public.prospects set beneficiaries = repeat('x', 501) where last_name = 'Ames'$q$), 'beneficiaries over 500 letters are refused');

-- Someone else's.
select set_config('request.jwt.claims', '{"sub":"b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2","role":"authenticated"}', false);
update public.appointments set carrier = 'CICA' where policy_number = 'FE-1001';
reset role;
select pg_temp.check((select carrier = 'AFLAC' from public.appointments where policy_number = 'FE-1001'), 'nobody else changes your policy');
