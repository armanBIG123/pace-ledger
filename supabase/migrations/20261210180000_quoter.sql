-- The Quoter (Elite Financial Services): final expense and term quotes with
-- underwriting, worked out in the app from carrier data kept here.
--
-- PaceLedger's code is public, so the carrier data never goes in it: the
-- rates, underwriting rules and application questions for each product,
-- and the shared list of health conditions and medications. A super admin
-- loads a data file from the Quoter's Carrier data window (pl_quoter_load),
-- and only people with the Quoter on (pl_my_tool, see tool_switches) and
-- super admins can read it.
--
--   kind 'product': one row per carrier product, data = the product (its id,
--     carrier, product, line, classes, rates, rules, application questions).
--   kind 'catalog': id 'conditions' and 'medications', data = { items: [...] },
--     each item with an id. Loading more merges by id.
-- Safe to run again.

create table if not exists public.quoter_data (
  kind text not null check (kind in ('product', 'catalog')),
  id text not null check (id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (kind, id)
);
alter table public.quoter_data enable row level security;
revoke all on table public.quoter_data from anon;
revoke insert, update, delete on table public.quoter_data from authenticated;
grant select on table public.quoter_data to authenticated;

drop policy if exists "Quoter people read the carrier data" on public.quoter_data;
create policy "Quoter people read the carrier data" on public.quoter_data
  for select to authenticated
  using (public.pl_my_tool('quoter') and (active or public.pl_is_galaxy_admin()));

-- Load a data file: { format: 'paceledger-quoter/1', products: [...],
-- conditions: [...], medications: [...] }. Products are added or replaced
-- by id (keeping whether each is turned on); conditions and medications
-- merge into the lists by id. Super admins only; in the activity log.
create or replace function public.pl_quoter_load(p_bundle jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  pr jsonb;
  names text[] := '{}';
  n_products int := 0;
  n_conditions int := 0;
  n_medications int := 0;
  part text;
  items jsonb;
  item jsonb;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.role <> 'super_admin' then
    raise exception 'not_allowed';
  end if;
  if jsonb_typeof(p_bundle) is distinct from 'object' or p_bundle->>'format' is distinct from 'paceledger-quoter/1' then
    raise exception 'bad_format';
  end if;
  if octet_length(p_bundle::text) > 8000000 then
    raise exception 'too_big';
  end if;

  -- Products.
  if p_bundle ? 'products' then
    if jsonb_typeof(p_bundle->'products') <> 'array' then
      raise exception 'bad_format';
    end if;
    for pr in select value from jsonb_array_elements(p_bundle->'products') loop
      if jsonb_typeof(pr) <> 'object'
         or coalesce(pr->>'id', '') !~ '^[a-z0-9][a-z0-9-]{0,79}$'
         or btrim(coalesce(pr->>'carrier', '')) = '' or btrim(coalesce(pr->>'product', '')) = ''
         or coalesce(pr->>'line', '') not in ('final_expense', 'term')
         or jsonb_typeof(pr->'classes') is distinct from 'array' or jsonb_array_length(pr->'classes') = 0 then
        raise exception 'bad_product: %', coalesce(pr->>'id', '(no id)');
      end if;
      insert into public.quoter_data (kind, id, data, updated_at, updated_by)
      values ('product', pr->>'id', pr, now(), me.id)
      on conflict (kind, id) do update set data = excluded.data, updated_at = now(), updated_by = me.id;
      n_products := n_products + 1;
      names := names || ((pr->>'carrier') || ' ' || (pr->>'product'));
    end loop;
  end if;

  -- The conditions and medications lists.
  foreach part in array array['conditions', 'medications'] loop
    if not (p_bundle ? part) then
      continue;
    end if;
    items := p_bundle->part;
    if jsonb_typeof(items) <> 'array' then
      raise exception 'bad_format';
    end if;
    for item in select value from jsonb_array_elements(items) loop
      if jsonb_typeof(item) <> 'object' or coalesce(item->>'id', '') !~ '^[a-z0-9][a-z0-9-]{0,79}$' or btrim(coalesce(item->>'name', '')) = '' then
        raise exception 'bad_item: %', coalesce(item->>'id', '(no id)');
      end if;
    end loop;
    insert into public.quoter_data (kind, id, data, updated_at, updated_by)
    values ('catalog', part, jsonb_build_object('items', '[]'::jsonb), now(), me.id)
    on conflict (kind, id) do nothing;
    update public.quoter_data q
       set data = jsonb_build_object('items', coalesce((
             select jsonb_agg(x.item order by lower(x.item->>'name'), x.item->>'id')
               from (select distinct on (e.item->>'id') e.item
                       from (select n.value as item, 1 as pri from jsonb_array_elements(items) n
                             union all
                             select o.value, 2 from jsonb_array_elements(coalesce(q.data->'items', '[]'::jsonb)) o) e
                      order by e.item->>'id', e.pri) x), '[]'::jsonb)),
           updated_at = now(), updated_by = me.id
     where q.kind = 'catalog' and q.id = part;
    if part = 'conditions' then n_conditions := jsonb_array_length(items); else n_medications := jsonb_array_length(items); end if;
  end loop;

  if n_products + n_conditions + n_medications = 0 then
    raise exception 'empty_bundle';
  end if;
  insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
  values (me.id, me.display_name, 'Loaded quoter data', null, null,
          concat_ws('; ',
            case when n_products > 0 then n_products || ' product' || case when n_products = 1 then '' else 's' end || ' (' || array_to_string(names, ', ') || ')' end,
            case when n_conditions > 0 then n_conditions || ' condition' || case when n_conditions = 1 then '' else 's' end end,
            case when n_medications > 0 then n_medications || ' medication' || case when n_medications = 1 then '' else 's' end end),
          null);
  return jsonb_build_object('products', n_products, 'conditions', n_conditions, 'medications', n_medications);
end;
$$;
revoke all on function public.pl_quoter_load(jsonb) from public, anon;
grant execute on function public.pl_quoter_load(jsonb) to authenticated;

-- Turn a product on or off (off: agents don't see it), or remove it.
create or replace function public.pl_quoter_product(p_id text, p_active boolean, p_remove boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  cur public.quoter_data%rowtype;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found or me.role <> 'super_admin' then
    raise exception 'not_allowed';
  end if;
  select * into cur from public.quoter_data where kind = 'product' and id = p_id for update;
  if not found then
    raise exception 'no_product';
  end if;
  if p_remove then
    delete from public.quoter_data where kind = 'product' and id = p_id;
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Removed a quoter product', (cur.data->>'carrier') || ' ' || (cur.data->>'product'), null, null, null);
    return jsonb_build_object('id', p_id, 'removed', true);
  end if;
  if p_active is null then
    raise exception 'bad_active';
  end if;
  if cur.active is distinct from p_active then
    update public.quoter_data set active = p_active, updated_at = now(), updated_by = me.id where kind = 'product' and id = p_id;
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, case when p_active then 'Turned on a quoter product' else 'Turned off a quoter product' end,
            (cur.data->>'carrier') || ' ' || (cur.data->>'product'), null, null, null);
  end if;
  return jsonb_build_object('id', p_id, 'active', p_active);
end;
$$;
revoke all on function public.pl_quoter_product(text, boolean, boolean) from public, anon;
grant execute on function public.pl_quoter_product(text, boolean, boolean) to authenticated;
