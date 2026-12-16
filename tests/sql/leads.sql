\set ON_ERROR_STOP 1
-- Leads: only where a solar system has leads on. The office (its Super
-- Managers, super admins) uploads and is the only one who sees the vendor
-- and cost; leaders hand leads to their downline; agents work their own and
-- order more, with no prices. Base people: Morgan (super admin), Dana
-- (manager) over Jordan and Riley in BIG; Sam (BHB Super Manager) over Casey.
-- Here BHB has leads on and BIG doesn't.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create or replace function pg_temp.as_(who uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, false) $$;
create or replace function pg_temp.blocked(q text) returns boolean language plpgsql as $$
declare n int;
begin execute q; get diagnostics n = row_count; return n = 0;
exception when insufficient_privilege or check_violation then return true; end $$;
grant execute on all functions in schema pg_temp to authenticated;

update public.solar_systems set leads = (short_name = 'BHB');
-- Kelly: a second agent in BHB, under Casey.
insert into auth.users values ('77777777-7777-7777-7777-777777777777', 'k');
insert into public.profiles (id, display_name, role, manager_id, hierarchy_tier, solar_system_id) values
  ('77777777-7777-7777-7777-777777777777', 'Kelly Fox', 'advisor', '66666666-6666-6666-6666-666666666666', 'UA', 'aaaaaaaa-0000-0000-0000-000000000002');

set role authenticated;
-- ---- Uploading: the office only, and only where leads are on.
select pg_temp.as_('55555555-5555-5555-5555-555555555555');
insert into public.lead_batches (id, solar_system_id, uploaded_by, name, vendor, lead_type, cost) values
  ('b0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002', '55555555-5555-5555-5555-555555555555', 'dec.csv', 'Vendor A', 'final_expense', 25);
insert into public.leads (id, uploaded_by, owner_id, batch_id, lead_type, first_name, last_name, phone, state) values
  ('d0000000-0000-0000-0000-000000000001', '55555555-5555-5555-5555-555555555555', '66666666-6666-6666-6666-666666666666', 'b0000000-0000-0000-0000-000000000001', 'final_expense', 'Ruth', 'Ames', '5125550100', 'TX'),
  ('d0000000-0000-0000-0000-000000000002', '55555555-5555-5555-5555-555555555555', '66666666-6666-6666-6666-666666666666', 'b0000000-0000-0000-0000-000000000001', 'final_expense', 'Ida', 'Park', '5125550101', 'TX'),
  ('d0000000-0000-0000-0000-000000000003', '55555555-5555-5555-5555-555555555555', null, 'b0000000-0000-0000-0000-000000000001', 'final_expense', 'Lou', 'Diaz', '5125550102', 'FL');
select pg_temp.check((select count(*) = 3 from public.leads), 'Sam (BHB Super Manager) uploads three');
select pg_temp.check((select bool_and(solar_system_id = 'aaaaaaaa-0000-0000-0000-000000000002') from public.leads), 'they''re in the upload''s solar system');
select pg_temp.check((select vendor = 'Vendor A' and cost = 25 from public.lead_batches), 'the office sees the vendor and cost');
select pg_temp.check(pg_temp.blocked($q$insert into public.leads (uploaded_by, owner_id, batch_id, first_name) values ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'b0000000-0000-0000-0000-000000000001', 'X')$q$), 'not to someone in another solar system');
select pg_temp.check(pg_temp.blocked($q$insert into public.lead_batches (solar_system_id, uploaded_by, vendor) values ('aaaaaaaa-0000-0000-0000-000000000001', '55555555-5555-5555-5555-555555555555', 'X')$q$), 'Sam can''t upload into BIG');

select pg_temp.as_('33333333-3333-3333-3333-333333333333');
select pg_temp.check(pg_temp.blocked($q$insert into public.lead_batches (solar_system_id, uploaded_by, vendor) values ('aaaaaaaa-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'X')$q$), 'Dana (a manager, not the office) can''t upload');
select pg_temp.check(pg_temp.blocked($q$insert into public.leads (uploaded_by, batch_id, first_name) values ('33333333-3333-3333-3333-333333333333', 'b0000000-0000-0000-0000-000000000001', 'X')$q$), 'or add leads to the office''s upload');
select pg_temp.as_('11111111-1111-1111-1111-111111111111');
select pg_temp.check(pg_temp.blocked($q$insert into public.lead_batches (solar_system_id, uploaded_by, vendor) values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'X')$q$), 'nobody uploads where leads are off, not even a super admin');

-- ---- Casey (an agent who leads Kelly) works his own and hands one down.
select pg_temp.as_('66666666-6666-6666-6666-666666666666');
select pg_temp.check((select count(*) = 2 from public.leads), 'Casey sees his two leads, not the pool');
select pg_temp.check((select count(*) = 0 from public.lead_batches), 'he can''t see the vendor or cost');
update public.leads set status = 'no_answer', attempts = attempts + 1, last_attempt_at = now() where first_name = 'Ruth';
select pg_temp.check((select status = 'no_answer' and attempts = 1 from public.leads where first_name = 'Ruth'), 'Casey logs a call');
update public.leads set owner_id = '77777777-7777-7777-7777-777777777777' where first_name = 'Ida';
select pg_temp.check((select count(*) = 2 from public.leads), 'he hands Ida to Kelly (his downline) and still sees her');
select pg_temp.check(pg_temp.blocked($q$update public.leads set owner_id = '55555555-5555-5555-5555-555555555555' where first_name = 'Ruth'$q$), 'not up to someone above him');
select pg_temp.check(pg_temp.blocked($q$update public.leads set lead_type = 'iul' where first_name = 'Ruth'$q$), 'he can''t change the lead type');
select pg_temp.check(pg_temp.blocked($q$delete from public.leads where first_name = 'Ruth'$q$), 'or delete a lead');
select pg_temp.check(pg_temp.blocked($q$update public.leads set status = 'bad' where first_name = 'Ruth'$q$), 'an unknown status is refused');

select pg_temp.as_('77777777-7777-7777-7777-777777777777');
select pg_temp.check((select count(*) = 1 from public.leads), 'Kelly sees just Ida');

-- Turning into a client: only his own prospect.
reset role;
insert into public.prospects (id, user_id, first_name, last_name) values
  ('e0000000-0000-0000-0000-000000000001', '66666666-6666-6666-6666-666666666666', 'Ruth', 'Ames'),
  ('e0000000-0000-0000-0000-000000000002', '77777777-7777-7777-7777-777777777777', 'Ida', 'Park');
set role authenticated;
select pg_temp.as_('66666666-6666-6666-6666-666666666666');
update public.leads set prospect_id = 'e0000000-0000-0000-0000-000000000001', status = 'appointment' where first_name = 'Ruth';
select pg_temp.check((select prospect_id is not null from public.leads where first_name = 'Ruth'), 'Ruth is on Casey''s Clients list');
select pg_temp.check(pg_temp.blocked($q$update public.leads set prospect_id = 'e0000000-0000-0000-0000-000000000002' where first_name = 'Ruth'$q$), 'not linked to someone else''s client');

-- ---- Outside: BIG people see none; a super admin sees all.
select pg_temp.as_('33333333-3333-3333-3333-333333333333');
select pg_temp.check((select count(*) = 0 from public.leads) and (select count(*) = 0 from public.lead_batches), 'Dana (BIG) sees no leads and no uploads');
select pg_temp.as_('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) = 3 from public.leads) and (select count(*) = 1 from public.lead_batches), 'a super admin sees all three and the upload');

-- ---- The office takes Lou... hands him to Kelly, then back to the pool.
select pg_temp.as_('55555555-5555-5555-5555-555555555555');
update public.leads set owner_id = '77777777-7777-7777-7777-777777777777' where first_name = 'Lou';
select pg_temp.check((select owner_id = '77777777-7777-7777-7777-777777777777' and assigned_at is not null from public.leads where first_name = 'Lou'), 'the office hands Lou to anyone in BHB');
update public.leads set owner_id = null where first_name = 'Lou';
select pg_temp.check((select owner_id is null and assigned_at is null from public.leads where first_name = 'Lou'), 'and takes him back');
delete from public.leads where first_name = 'Lou';
select pg_temp.check((select count(*) = 2 from public.leads), 'the office can delete');

-- ---- Orders: agents ask, the office answers. No prices anywhere.
select pg_temp.as_('77777777-7777-7777-7777-777777777777');
insert into public.lead_orders (user_id, lead_type, states, quantity, note) values
  ('77777777-7777-7777-7777-777777777777', 'final_expense', array['tx', 'fl', 'TX', 'nope'], 25, 'Weekday leads please');
select pg_temp.check((select solar_system_id = 'aaaaaaaa-0000-0000-0000-000000000002' and status = 'open' and states = array['FL', 'TX'] from public.lead_orders), 'Kelly orders 25 (states tidied, open, in BHB)');
select pg_temp.check(pg_temp.blocked($q$insert into public.lead_orders (user_id, lead_type, quantity) values ('66666666-6666-6666-6666-666666666666', 'term', 5)$q$), 'not in someone else''s name');
select pg_temp.check(pg_temp.blocked($q$update public.lead_orders set quantity = 500$q$), 'she can''t change it after sending');
select pg_temp.check(pg_temp.blocked($q$update public.lead_orders set status = 'filled'$q$), 'or mark it filled');
select pg_temp.as_('66666666-6666-6666-6666-666666666666');
select pg_temp.check((select count(*) = 0 from public.lead_orders), 'Casey doesn''t see Kelly''s order');
select pg_temp.as_('33333333-3333-3333-3333-333333333333');
select pg_temp.check(pg_temp.blocked($q$insert into public.lead_orders (user_id, lead_type, quantity) values ('33333333-3333-3333-3333-333333333333', 'term', 5)$q$), 'Dana can''t order: BIG has no leads');
select pg_temp.as_('55555555-5555-5555-5555-555555555555');
select pg_temp.check((select count(*) = 1 from public.lead_orders), 'the office sees the order');
update public.lead_orders set status = 'filled', office_note = 'Sent 25, check your Leads';
select pg_temp.check((select status = 'filled' and handled_by = '55555555-5555-5555-5555-555555555555' and handled_at is not null from public.lead_orders), 'and fills it');
select pg_temp.check(pg_temp.blocked($q$update public.lead_orders set quantity = 1$q$), 'without changing what was asked for');
select pg_temp.as_('77777777-7777-7777-7777-777777777777');
select pg_temp.check((select office_note = 'Sent 25, check your Leads' from public.lead_orders), 'Kelly sees the office''s note');
select pg_temp.check(pg_temp.blocked($q$update public.lead_orders set status = 'cancelled'$q$), 'and can''t cancel a filled order');
insert into public.lead_orders (user_id, lead_type, quantity) values ('77777777-7777-7777-7777-777777777777', 'iul', 10);
update public.lead_orders set status = 'cancelled' where lead_type = 'iul';
select pg_temp.check((select status = 'cancelled' from public.lead_orders where lead_type = 'iul'), 'but can cancel an open one');
reset role;
