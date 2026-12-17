\set ON_ERROR_STOP 1
-- Group Leaders and their promotion guidelines and comp schedules.
-- People (stubs/base.sql): BIG: Morgan (super admin) → Dana (manager) → Jordan, Riley. BHB: Sam (Super Manager) → Casey.
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false); end $$;
create or replace function pg_temp.expect_error(sql text, want text) returns void language plpgsql as $$
begin execute sql; raise exception 'EXPECTED ERROR % but it worked: %', want, sql;
exception when others then if position(want in sqlerrm) = 0 then raise exception 'WRONG ERROR for %: got "%" want "%"', sql, sqlerrm, want; end if;
  raise notice 'ok (error %)', want; end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
grant execute on all functions in schema pg_temp to authenticated;
set role authenticated;

\echo == 1 nobody in a group: the solar system's default
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.check((select g ->> 'kind' = 'default' and g ->> 'group_name' = 'Big Insurance Network' and g -> 'guide' = 'null'::jsonb and not (g ->> 'can_edit')::boolean from public.pl_my_guide() g), 'Riley: BIG''s default, nothing set yet, can''t edit');
select pg_temp.expect_error($$select public.pl_set_group_leader('33333333-3333-3333-3333-333333333333', 'Brooks Group')$$, 'not_allowed');
select pg_temp.expect_error($$select public.pl_group_leaders('aaaaaaaa-0000-0000-0000-000000000001')$$, 'not_allowed');
select pg_temp.expect_error($$select * from public.group_leaders$$, 'permission denied');
select pg_temp.expect_error($$select * from public.growth_guides$$, 'permission denied');
select pg_temp.expect_error($$select public.pl_group_of('44444444-4444-4444-4444-444444444444')$$, 'permission denied');

\echo == 2 naming Group Leaders
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error($$select public.pl_set_group_leader('33333333-3333-3333-3333-333333333333', 'Brooks Group')$$, 'not_allowed');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$select public.pl_set_group_leader('33333333-3333-3333-3333-333333333333', 'B')$$, 'bad_group_name');
select pg_temp.check((select l -> 0 ->> 'group_name' = 'Brooks Group' and (l -> 0 ->> 'members')::int = 2 and not (l -> 0 ->> 'has_guide')::boolean
  from public.pl_set_group_leader('33333333-3333-3333-3333-333333333333', '  Brooks   Group ') l), 'Morgan names Dana Group Leader of Brooks Group (2 people under her)');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where action = 'Group Leader' and target_name = 'Dana Brooks' and details = 'named Group Leader of Brooks Group'), 'logged');
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select g ->> 'kind' = 'group' and g ->> 'leader_name' = 'Dana Brooks' and g ->> 'group_name' = 'Brooks Group' and not (g ->> 'can_edit')::boolean from public.pl_my_guide() g), 'Jordan is in Brooks Group');

\echo == 3 Dana builds hers
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.check((select (g ->> 'can_edit')::boolean from public.pl_my_guide() g), 'Dana can edit her own');
select pg_temp.expect_error($$select public.pl_save_guide('33333333-3333-3333-3333-333333333333', null, '{"levels":[{"name":"Agent","pct":"250"}]}')$$, 'bad_pct');
select pg_temp.expect_error($$select public.pl_save_guide('33333333-3333-3333-3333-333333333333', null, '{"levels":[{"name":" ","pct":"70"}]}')$$, 'level_name_required');
select pg_temp.expect_error($$select public.pl_save_guide('33333333-3333-3333-3333-333333333333', null, '{"link":"http://example.com/x.pdf"}')$$, 'bad_link');
select pg_temp.expect_error($$select public.pl_save_guide('33333333-3333-3333-3333-333333333333', null, jsonb_build_object('levels', (select jsonb_agg(jsonb_build_object('name', 'L' || i)) from generate_series(1, 21) i)))$$, 'too_many_levels');
select pg_temp.expect_error($$select public.pl_save_guide('33333333-3333-3333-3333-333333333333', null, '{"levels":[{"name":"A"}],"comp":[{"carrier":"AFLAC","pcts":["999"]}]}')$$, 'bad_pct');
select pg_temp.expect_error($$select public.pl_save_guide(null, 'aaaaaaaa-0000-0000-0000-000000000001', '{}')$$, 'not_allowed');
select pg_temp.expect_error($$select public.pl_save_guide('44444444-4444-4444-4444-444444444444', null, '{}')$$, 'not_a_group_leader');
select pg_temp.check((select r -> 'guide' -> 'levels' = '[{"name":"Agent","pct":70,"requirements":"Get licensed"},{"name":"Senior Agent","pct":80.5,"requirements":null}]'::jsonb
    and r -> 'guide' -> 'comp' = '[{"carrier":"AFLAC","pcts":[70,80]},{"carrier":"CICA","pcts":[null,null]}]'::jsonb
    and r -> 'guide' ->> 'link' = 'https://example.com/brooks.pdf' and r -> 'guide' ->> 'intro' = 'Welcome to Brooks Group.'
  from public.pl_save_guide('33333333-3333-3333-3333-333333333333', null,
    '{"intro":" Welcome to Brooks Group. ","link":"https://example.com/brooks.pdf","levels":[{"name":" Agent ","pct":"70%","requirements":"Get licensed"},{"name":"Senior  Agent","pct":"80.50"}],"comp":[{"carrier":"AFLAC","pcts":["70","80",""]},{"carrier":" CICA ","pcts":[]}]}') r),
  'saved and tidied: 2 levels, comp lined up with them');
reset role;
select pg_temp.check(exists (select 1 from public.audit_log where action = 'Promotion guidelines' and target_name = 'Brooks Group' and details = '2 levels, 2 carriers in the comp schedule'), 'logged');
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select g -> 'guide' -> 'levels' -> 1 ->> 'name' = 'Senior Agent' from public.pl_my_guide() g), 'Jordan sees Brooks Group''s');
select pg_temp.expect_error($$select public.pl_guide_for('33333333-3333-3333-3333-333333333333', null)$$, 'not_allowed');
select pg_temp.expect_error($$select public.pl_save_guide('33333333-3333-3333-3333-333333333333', null, '{}')$$, 'not_allowed');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select pg_temp.check((select g ->> 'kind' = 'default' and g ->> 'group_name' = 'BHB' from public.pl_my_guide() g), 'Casey (BHB) isn''t in it');

\echo == 4 the default, nested groups, removing one
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select r -> 'guide' -> 'levels' -> 0 ->> 'name' = 'Associate' from public.pl_save_guide(null, 'aaaaaaaa-0000-0000-0000-000000000001', '{"levels":[{"name":"Associate","pct":"60"}]}') r), 'Morgan sets BIG''s default');
select pg_temp.check((select r -> 'guide' -> 'levels' -> 0 ->> 'pct' = '70' from public.pl_guide_for('33333333-3333-3333-3333-333333333333', null) r), 'and can open Dana''s');
select public.pl_set_group_leader('44444444-4444-4444-4444-444444444444', 'Park Team');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.check((select g ->> 'group_name' = 'Park Team' and (g ->> 'can_edit')::boolean and g -> 'guide' = 'null'::jsonb from public.pl_my_guide() g), 'Riley (under Dana) leads Park Team: the nearest Group Leader wins');
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select pg_temp.expect_error($$select public.pl_guide_for('33333333-3333-3333-3333-333333333333', null)$$, 'not_allowed');
select pg_temp.check((select r -> 'guide' -> 'levels' -> 0 ->> 'name' = 'Rep' from public.pl_save_guide(null, 'aaaaaaaa-0000-0000-0000-000000000002', '{"levels":[{"name":"Rep"}]}') r), 'Sam (Super Manager) sets BHB''s default');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select jsonb_array_length(l) = 1 from public.pl_set_group_leader('33333333-3333-3333-3333-333333333333', null) l), 'Dana is no longer a Group Leader');
reset role;
select pg_temp.check(not exists (select 1 from public.growth_guides where leader_id = '33333333-3333-3333-3333-333333333333'), 'her guide went with it');
select pg_temp.check(exists (select 1 from public.audit_log where details = 'no longer a Group Leader (Brooks Group)'), 'logged');
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select g ->> 'kind' = 'default' and g -> 'guide' -> 'levels' -> 0 ->> 'name' = 'Associate' from public.pl_my_guide() g), 'Jordan now sees BIG''s default');
