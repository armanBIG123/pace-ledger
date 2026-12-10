\set ON_ERROR_STOP 1
-- The Quoter's carrier data: only people with the Quoter on (EFS) and super
-- admins read it; only super admins load it, turn products off or remove them.
-- People (stubs/base.sql): BIG: Morgan (super admin), Jordan (advisor). EFS: Ellis, added below.
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, false); end $$;
create or replace function pg_temp.expect_error(sql text, want text) returns void language plpgsql as $$
begin execute sql; raise exception 'EXPECTED ERROR % but it worked: %', want, sql;
exception when others then if position(want in sqlerrm) = 0 then raise exception 'WRONG ERROR for %: got "%" want "%"', sql, sqlerrm, want; end if;
  raise notice 'ok (error %)', want; end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
grant execute on all functions in schema pg_temp to authenticated;
insert into auth.users values ('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'e');
insert into public.profiles (id, display_name, role, hierarchy_tier, solar_system_id)
  select 'e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', 'Ellis Vaughn', 'advisor', 'UA', id from public.solar_systems where short_name = 'EFS';
\set bundle '{"format":"paceledger-quoter/1","products":[{"id":"sample-fe","carrier":"Sample Life","product":"Example Final Expense","line":"final_expense","classes":[{"id":"level","name":"Level","kind":"level"}],"rates":{"level":{"M":{"NT":{"60":3.1}}}}},{"id":"sample-gi","carrier":"Example Mutual","product":"Sample GI","line":"final_expense","classes":[{"id":"gi","name":"GI","kind":"guaranteed"}]}],"conditions":[{"id":"diabetes","name":"Diabetes"},{"id":"copd","name":"COPD"}],"medications":[{"id":"metformin","name":"Metformin"}]}'

set role authenticated;
\echo == 1 only super admins load
select pg_temp.as_user('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2');
select pg_temp.expect_error($$select public.pl_quoter_load('{"format":"paceledger-quoter/1","products":[]}')$$, 'not_allowed');
select pg_temp.expect_error($$insert into public.quoter_data (kind, id, data) values ('product', 'x', '{}')$$, 'permission denied');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$select public.pl_quoter_load('{"format":"something-else"}')$$, 'bad_format');
select pg_temp.expect_error($$select public.pl_quoter_load('{"format":"paceledger-quoter/1","products":[{"id":"Bad Id","carrier":"A","product":"B","line":"final_expense","classes":[{"id":"x"}]}]}')$$, 'bad_product: Bad Id');
select pg_temp.expect_error($$select public.pl_quoter_load('{"format":"paceledger-quoter/1","products":[{"id":"ok","carrier":"A","product":"B","line":"whole_life","classes":[{"id":"x"}]}]}')$$, 'bad_product: ok');
select pg_temp.expect_error($$select public.pl_quoter_load('{"format":"paceledger-quoter/1","conditions":[{"id":"no-name"}]}')$$, 'bad_item: no-name');
select pg_temp.expect_error($$select public.pl_quoter_load('{"format":"paceledger-quoter/1"}')$$, 'empty_bundle');

\echo == 2 a super admin loads a file
select pg_temp.check(public.pl_quoter_load(:'bundle') = '{"products":2,"conditions":2,"medications":1}', 'loaded: 2 products, 2 conditions, 1 medication');
select pg_temp.check((select count(*) = 2 from public.quoter_data where kind = 'product' and active), 'both products on');
select pg_temp.check((select details like '2 products (Sample Life Example Final Expense, Example Mutual Sample GI); 2 conditions; 1 medication' from public.audit_log where action = 'Loaded quoter data'), 'in the activity log: ' || (select details from public.audit_log where action = 'Loaded quoter data'));
-- conditions merge by id: a new one is added, one loaded again is replaced, the rest stay
select public.pl_quoter_load('{"format":"paceledger-quoter/1","conditions":[{"id":"copd","name":"COPD (emphysema)"},{"id":"heart-attack","name":"Heart attack"}]}');
select pg_temp.check((select jsonb_array_length(data->'items') = 3 from public.quoter_data where kind = 'catalog' and id = 'conditions'), 'conditions merged: 3');
select pg_temp.check((select bool_or(i->>'name' = 'COPD (emphysema)') and bool_or(i->>'id' = 'diabetes') from public.quoter_data q, jsonb_array_elements(q.data->'items') i where q.kind = 'catalog' and q.id = 'conditions'), 'COPD replaced, Diabetes kept');
select pg_temp.check((select jsonb_array_length(data->'items') = 1 from public.quoter_data where kind = 'catalog' and id = 'medications'), 'medications untouched');
-- turned off, then loaded again: stays off
select public.pl_quoter_product('sample-gi', false);
select public.pl_quoter_load(:'bundle');
select pg_temp.check((select not active from public.quoter_data where id = 'sample-gi'), 'loading a product again keeps it off');
select pg_temp.check((select count(*) = 1 from public.audit_log where action = 'Turned off a quoter product' and target_name = 'Example Mutual Sample GI'), 'turning it off is logged');

\echo == 3 who reads it
select pg_temp.as_user('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2');
select pg_temp.check((select count(*) = 1 from public.quoter_data where kind = 'product'), 'Ellis (EFS) reads the products that are on');
select pg_temp.check((select count(*) = 2 from public.quoter_data where kind = 'catalog'), 'and the conditions and medications');
select pg_temp.expect_error($$select public.pl_quoter_product('sample-fe', false)$$, 'not_allowed');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 0 from public.quoter_data), 'Jordan (BIG, no Quoter) reads nothing');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) = 2 from public.quoter_data where kind = 'product'), 'a super admin reads them all, off ones too');
select public.pl_admin_save_person('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2', '{"tools":{"quoter":false}}', null);
select pg_temp.as_user('e2e2e2e2-e2e2-e2e2-e2e2-e2e2e2e2e2e2');
select pg_temp.check((select count(*) = 0 from public.quoter_data), 'with the Quoter turned off for him, Ellis reads nothing');
set role anon;
select pg_temp.expect_error($$select count(*) from public.quoter_data$$, 'permission denied');
set role authenticated;

\echo == 4 removing
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.expect_error($$select public.pl_quoter_product('nope', true)$$, 'no_product');
select pg_temp.check((public.pl_quoter_product('sample-gi', null, true) ->> 'removed') = 'true', 'removed');
select pg_temp.check((select count(*) = 1 from public.quoter_data where kind = 'product'), 'one product left');
select pg_temp.check((select count(*) = 1 from public.audit_log where action = 'Removed a quoter product'), 'removing is logged');
