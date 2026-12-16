\set ON_ERROR_STOP 1
-- Website recruiting: codes for everyone, applications saved by the
-- website-application function, seen by the agent and everyone above them.
-- Base people: Morgan (super admin), Dana (manager) over Jordan and Riley;
-- Sam (BHB Super Manager) over Casey.
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create or replace function pg_temp.as_(who uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, false) $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

select pg_temp.check((select count(*) = 0 from public.profiles where ref_code is null), 'everyone has a code');
select pg_temp.check((select ref_code = 'jordanellis' from public.profiles where display_name = 'Jordan Ellis'), 'a code from the name: jordanellis');
select pg_temp.check((select ref_code = 'rileydynamitepark' from public.profiles where display_name like 'Riley%'), 'punctuation dropped');
insert into auth.users values ('77777777-7777-7777-7777-777777777777', 'j2');
insert into public.profiles (id, display_name, role, manager_id, hierarchy_tier, solar_system_id)
  values ('77777777-7777-7777-7777-777777777777', 'Jordan Ellis', 'advisor', '33333333-3333-3333-3333-333333333333', 'UA', 'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.check((select ref_code = 'jordanellis2' from public.profiles where id = '77777777-7777-7777-7777-777777777777'), 'a second Jordan Ellis gets jordanellis2');

-- Changing your own code.
set role authenticated;
select pg_temp.as_('22222222-2222-2222-2222-222222222222');
select pg_temp.check(public.pl_set_ref_code('JordanE') = 'JordanE', 'Jordan picks JordanE');
do $$ begin perform public.pl_set_ref_code('jordanellis2'); raise exception 'FAILED: took someone else''s code'; exception when others then if sqlerrm <> 'taken' then raise; end if; end $$;
select pg_temp.check(true, 'someone else''s code is taken (any capitals)');
do $$ begin perform public.pl_set_ref_code('no spaces!'); raise exception 'FAILED: bad code saved'; exception when others then if sqlerrm <> 'bad_code' then raise; end if; end $$;
select pg_temp.check(true, 'a code with spaces is refused');
do $$ begin perform public.pl_website_application('{"first_name":"X","email":"x@y.co"}', null); raise exception 'FAILED: an agent saved an application'; exception when insufficient_privilege then null; end $$;
select pg_temp.check(true, 'only the server function saves applications');
reset role;

-- The website saves three.
set role service_role;
select pg_temp.check((public.pl_website_application('{"first_name":"Avery","last_name":"Stone","email":"Avery@Example.com","phone":"(512) 555-0100","state":"tx","license_status":"Licensed","interest":"agent","message":"Hi","consent":true,"ref":"jordane","utm_source":"facebook"}', 'h1')->>'ok')::boolean, 'an application through Jordan''s code (any capitals)');
select pg_temp.check((public.pl_website_application('{"first_name":"Blake","email":"blake@example.com","consent":false}', 'h2')->>'ok')::boolean, 'one without a code');
select pg_temp.check((public.pl_website_application('{"first_name":"Cy","phone":"5125550101","ref":"nobody-has-this"}', 'h3')->>'ok')::boolean, 'one with a code that isn''t anyone''s');
select pg_temp.check(public.pl_website_application('{"first_name":"","email":"a@b.co"}', 'h4')->>'error' = 'bad_name', 'no first name: refused');
select pg_temp.check(public.pl_website_application('{"first_name":"Dee"}', 'h4')->>'error' = 'bad_contact', 'no email or phone: refused');
select pg_temp.check(public.pl_website_application('{"first_name":"Dee","email":"not-an-email"}', 'h4')->>'error' = 'bad_email', 'a bad email: refused');
select pg_temp.check((select count(*) from generate_series(1, 6) i where (public.pl_website_application('{"first_name":"Spam","email":"s@example.com"}', 'h9')->>'ok')::boolean) = 5, 'the sixth in an hour from one sender is turned away');
reset role;
select pg_temp.check((select referrer_id = '22222222-2222-2222-2222-222222222222' and email = 'avery@example.com' and state = 'TX' and consent and utm_source = 'facebook' from public.recruit_applications where first_name = 'Avery'), 'Avery: Jordan''s, tidied');
select pg_temp.check((select referrer_id is null and solar_system_id is null from public.recruit_applications where first_name = 'Cy'), 'Cy: nobody''s (no Fides here, so no solar system)');

-- Who sees them.
set role authenticated;
select pg_temp.as_('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 1 from public.recruit_applications), 'Jordan sees his one');
update public.recruit_applications set status = 'contacted', note = 'Called, interview Tue' where first_name = 'Avery';
select pg_temp.check((select status = 'contacted' and status_by = '22222222-2222-2222-2222-222222222222' and status_at is not null from public.recruit_applications where first_name = 'Avery'), 'Jordan marks Avery contacted');
do $$ begin update public.recruit_applications set referrer_id = null where first_name = 'Avery'; raise exception 'FAILED: changed who it came through'; exception when insufficient_privilege then null; end $$;
select pg_temp.check(true, 'nobody changes who it came through');
select pg_temp.as_('33333333-3333-3333-3333-333333333333');
select pg_temp.check((select count(*) = 1 from public.recruit_applications), 'Dana (above Jordan) sees it too');
select pg_temp.as_('44444444-4444-4444-4444-444444444444');
select pg_temp.check((select count(*) = 0 from public.recruit_applications), 'Riley doesn''t');
select pg_temp.as_('55555555-5555-5555-5555-555555555555');
select pg_temp.check((select count(*) = 0 from public.recruit_applications), 'BHB''s Super Manager doesn''t');
select pg_temp.as_('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) = 8 from public.recruit_applications), 'a super admin sees all');
reset role;
