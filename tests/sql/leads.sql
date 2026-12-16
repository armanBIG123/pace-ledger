\set ON_ERROR_STOP 1
-- Leads: a leader uploads, hands out to their downline; agents work their
-- own; nobody outside sees or takes them. Base people: Morgan (super admin),
-- Dana (manager) over Jordan and Riley; Sam (BHB Super Manager) over Casey.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create or replace function pg_temp.as_(who uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, false) $$;
create or replace function pg_temp.blocked(q text) returns boolean language plpgsql as $$
declare n int;
begin execute q; get diagnostics n = row_count; return n = 0;
exception when insufficient_privilege or check_violation then return true; end $$;
grant execute on all functions in schema pg_temp to authenticated;

set role authenticated;
-- Dana uploads three: one for herself, one for Jordan, one unassigned.
select pg_temp.as_('33333333-3333-3333-3333-333333333333');
insert into public.leads (id, uploaded_by, owner_id, vendor, lead_type, cost, first_name, last_name, phone, state, batch_name) values
  ('d0000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', '33333333-3333-3333-3333-333333333333', 'Vendor A', 'final_expense', 25, 'Ruth', 'Ames', '5125550100', 'TX', 'Dec FE'),
  ('d0000000-0000-0000-0000-000000000002', '33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'Vendor A', 'final_expense', 25, 'Ida', 'Park', '5125550101', 'TX', 'Dec FE'),
  ('d0000000-0000-0000-0000-000000000003', '33333333-3333-3333-3333-333333333333', null, 'Vendor A', 'final_expense', 25, 'Lou', 'Diaz', '5125550102', 'FL', 'Dec FE');
select pg_temp.check((select count(*) = 3 from public.leads), 'Dana uploads three leads');
select pg_temp.check((select solar_system_id = 'aaaaaaaa-0000-0000-0000-000000000001' and assigned_at is not null from public.leads where first_name = 'Ida'), 'they go in her solar system; Ida''s is assigned now');
select pg_temp.check(pg_temp.blocked($q$insert into public.leads (uploaded_by, owner_id, first_name) values ('33333333-3333-3333-3333-333333333333', '66666666-6666-6666-6666-666666666666', 'X')$q$), 'Dana can''t give a lead to Casey (not hers)');
select pg_temp.check(pg_temp.blocked($q$insert into public.leads (uploaded_by, first_name) values ('22222222-2222-2222-2222-222222222222', 'X')$q$), 'nobody uploads in someone else''s name');
-- Dana hands Lou to Riley.
update public.leads set owner_id = '44444444-4444-4444-4444-444444444444' where first_name = 'Lou';
select pg_temp.check((select owner_id = '44444444-4444-4444-4444-444444444444' from public.leads where first_name = 'Lou'), 'Dana hands Lou to Riley');
select pg_temp.check(pg_temp.blocked($q$update public.leads set owner_id = '66666666-6666-6666-6666-666666666666' where first_name = 'Lou'$q$), 'not to someone outside her downline');

-- Jordan sees and works only his own.
select pg_temp.as_('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 1 from public.leads), 'Jordan sees just his lead');
update public.leads set status = 'no_answer', attempts = attempts + 1, last_attempt_at = now() where first_name = 'Ida';
select pg_temp.check((select status = 'no_answer' and attempts = 1 from public.leads where first_name = 'Ida'), 'Jordan logs a call');
select pg_temp.check(pg_temp.blocked($q$update public.leads set cost = 0 where first_name = 'Ida'$q$), 'Jordan can''t change what was paid');
select pg_temp.check(pg_temp.blocked($q$update public.leads set status = 'sold' where first_name = 'Lou'$q$), 'or touch Riley''s lead');
select pg_temp.check(pg_temp.blocked($q$delete from public.leads where first_name = 'Ida'$q$), 'or delete a lead he didn''t upload');
select pg_temp.check(pg_temp.blocked($q$update public.leads set status = 'bad' where first_name = 'Ida'$q$), 'an unknown status is refused');

-- Turning into a client: only his own prospect.
reset role;
insert into public.prospects (id, user_id, first_name, last_name) values
  ('e0000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ida', 'Park'),
  ('e0000000-0000-0000-0000-000000000002', '44444444-4444-4444-4444-444444444444', 'Lou', 'Diaz');
set role authenticated;
select pg_temp.as_('22222222-2222-2222-2222-222222222222');
update public.leads set prospect_id = 'e0000000-0000-0000-0000-000000000001', status = 'appointment' where first_name = 'Ida';
select pg_temp.check((select prospect_id is not null from public.leads where first_name = 'Ida'), 'Ida is on Jordan''s Clients list');
select pg_temp.check(pg_temp.blocked($q$update public.leads set prospect_id = 'e0000000-0000-0000-0000-000000000002' where first_name = 'Ida'$q$), 'not linked to someone else''s client');

-- Casey (BHB) sees none; Sam (BHB Super Manager) sees none; Morgan sees all.
select pg_temp.as_('66666666-6666-6666-6666-666666666666');
select pg_temp.check((select count(*) = 0 from public.leads), 'Casey sees none');
select pg_temp.as_('55555555-5555-5555-5555-555555555555');
select pg_temp.check((select count(*) = 0 from public.leads), 'BHB''s Super Manager sees none of BIG''s');
select pg_temp.as_('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) = 3 from public.leads), 'a super admin sees all three');

-- Dana takes Ida back: Ida's client link stays with Jordan.
select pg_temp.as_('33333333-3333-3333-3333-333333333333');
update public.leads set owner_id = null where first_name = 'Ida';
select pg_temp.check((select owner_id is null and prospect_id is null and assigned_at is null from public.leads where first_name = 'Ida'), 'taking a lead back clears its owner and client link');
select pg_temp.check((select count(*) = 3 from public.leads), 'Dana still sees all three (she uploaded them)');
delete from public.leads where first_name = 'Ruth';
select pg_temp.check((select count(*) = 2 from public.leads), 'the uploader can delete');
reset role;
