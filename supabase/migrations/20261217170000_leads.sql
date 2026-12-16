-- Leads: purchased leads (final expense, mortgage protection, IUL...).
-- The office uploads a vendor's spreadsheet, leaders hand leads out to their
-- downline, and each agent works their own with one tap per call. Agents
-- can also order leads. Clients → Leads. Only where a solar system has
-- leads turned on (solar_systems.leads: Fides).
--
--   lead_batches: one upload. vendor and cost per lead live ONLY here, and
--     only the office reads them (a solar system's Super Managers and super
--     admins): agents never see who the vendor is or what a lead cost.
--   leads: one row per lead.
--     uploaded_by   who brought it in (the office)
--     owner_id      who works it: someone in the solar system, or nobody
--                   yet (null: still in the office's pool)
--     lead_type, lead_date (when the vendor made it, for lead age), batch_id
--     the person: first_name, last_name, phone, email, state, city, zip,
--                   date_of_birth, age, extra (any other columns, as text)
--     working it: status, attempts, last_attempt_at, callback_at, notes
--     prospect_id   once they're on the agent's Clients list
--   lead_orders: an agent asks the office for leads (type, states, how
--     many, a note). No prices. The office marks it filled or cancelled.
--
-- Who sees a lead: its owner, anyone above its owner, the solar system's
-- Super Managers and super admins. Who changes it: the same people. Only the
-- office uploads, and a lead is only ever handed to yourself, someone in
-- your downline, or (for the office) anyone in the solar system.
-- Safe to run again.

alter table public.solar_systems add column if not exists leads boolean not null default false;
update public.solar_systems set leads = true where short_name = 'FIDES' and leads is distinct from true;

-- The office for leads: super admins, and a solar system's Super Managers.
create or replace function public.pl_leads_office(p_system uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pl_is_galaxy_admin()
    or (p_system is not null and public.pl_is_super_manager() and p_system = public.pl_system_of(auth.uid()));
$$;
revoke all on function public.pl_leads_office(uuid) from public, anon;
grant execute on function public.pl_leads_office(uuid) to authenticated;
-- Whether a solar system has leads turned on.
create or replace function public.pl_leads_on(p_system uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select leads from public.solar_systems where id = p_system), false);
$$;
revoke all on function public.pl_leads_on(uuid) from public, anon;
grant execute on function public.pl_leads_on(uuid) to authenticated;

create table if not exists public.lead_batches (
  id uuid primary key default gen_random_uuid(),
  solar_system_id uuid not null references public.solar_systems(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  name text check (name is null or char_length(name) <= 120),
  vendor text check (vendor is null or char_length(vendor) between 1 and 80),
  lead_type text check (lead_type is null or lead_type in ('final_expense', 'mortgage_protection', 'iul', 'term', 'annuity', 'medicare', 'other')),
  cost numeric(8,2) check (cost is null or (cost >= 0 and cost <= 10000)),
  created_at timestamptz not null default now()
);
alter table public.lead_batches enable row level security;
revoke all on table public.lead_batches from anon, authenticated;
grant select, insert, update, delete on table public.lead_batches to authenticated;
drop policy if exists "lead batches: office" on public.lead_batches;
create policy "lead batches: office" on public.lead_batches for all to authenticated
  using (public.pl_leads_office(solar_system_id))
  with check (uploaded_by = auth.uid() and public.pl_leads_office(solar_system_id) and public.pl_leads_on(solar_system_id));

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid references public.profiles(id) on delete set null,
  solar_system_id uuid,
  batch_id uuid references public.lead_batches(id) on delete set null,
  lead_type text check (lead_type is null or lead_type in ('final_expense', 'mortgage_protection', 'iul', 'term', 'annuity', 'medicare', 'other')),
  lead_date date,
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text not null default '' check (char_length(last_name) <= 80),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 200),
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  city text check (city is null or char_length(city) <= 80),
  zip text check (zip is null or char_length(zip) <= 10),
  date_of_birth date,
  age integer check (age is null or (age >= 0 and age <= 120)),
  extra text check (extra is null or char_length(extra) <= 2000),
  status text not null default 'new' check (status in ('new', 'no_answer', 'callback', 'appointment', 'sold', 'not_interested', 'bad_info', 'do_not_call')),
  attempts integer not null default 0 check (attempts >= 0 and attempts <= 1000),
  last_attempt_at timestamptz,
  callback_at timestamptz,
  notes text check (notes is null or char_length(notes) <= 2000),
  prospect_id uuid references public.prospects(id) on delete set null,
  assigned_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists leads_owner_idx on public.leads (owner_id, status);
create index if not exists leads_uploaded_by_idx on public.leads (uploaded_by);
create index if not exists leads_batch_idx on public.leads (batch_id) where batch_id is not null;

-- Whether the signed-in person runs leads for someone: themselves, anyone
-- in their downline, everyone in their solar system for a Super Manager,
-- everyone for a super admin.
create or replace function public.pl_leads_for(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null and (
    p = auth.uid()
    or p in (select public.my_downline_ids())
    or public.pl_is_galaxy_admin()
    or (public.pl_is_super_manager() and public.pl_system_of(p) = public.pl_system_of(auth.uid())));
$$;
revoke all on function public.pl_leads_for(uuid) from public, anon;
grant execute on function public.pl_leads_for(uuid) to authenticated;

alter table public.leads enable row level security;
revoke all on table public.leads from anon;
grant select, insert, update, delete on table public.leads to authenticated;

drop policy if exists "leads: read" on public.leads;
create policy "leads: read" on public.leads for select to authenticated
  using (public.pl_leads_on(solar_system_id) and (public.pl_leads_office(solar_system_id) or public.pl_leads_for(owner_id)));
drop policy if exists "leads: add" on public.leads;
create policy "leads: add" on public.leads for insert to authenticated
  with check (uploaded_by = auth.uid() and public.pl_leads_on(solar_system_id) and public.pl_leads_office(solar_system_id));
drop policy if exists "leads: work" on public.leads;
create policy "leads: work" on public.leads for update to authenticated
  using (public.pl_leads_on(solar_system_id) and (public.pl_leads_office(solar_system_id) or public.pl_leads_for(owner_id)))
  with check (public.pl_leads_office(solar_system_id) or owner_id is null or public.pl_leads_for(owner_id));
drop policy if exists "leads: remove" on public.leads;
create policy "leads: remove" on public.leads for delete to authenticated
  using (public.pl_leads_office(solar_system_id));

-- The bookkeeping, and what only the office changes. A lead's solar system
-- is its upload's; it's only ever handed to someone in that solar system
-- (by the office), or to yourself or your downline (by a leader).
create or replace function public.leads_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare sys uuid;
begin
  if tg_op = 'INSERT' then
    select solar_system_id into sys from public.lead_batches where id = new.batch_id;
    if sys is null then raise exception 'no_batch' using errcode = '42501'; end if;
    new.solar_system_id := sys;
    if new.owner_id is not null and public.pl_system_of(new.owner_id) is distinct from sys then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    new.assigned_at := case when new.owner_id is null then null else now() end;
    return new;
  end if;
  if new.uploaded_by is distinct from old.uploaded_by or new.solar_system_id is distinct from old.solar_system_id or new.batch_id is distinct from old.batch_id then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if (new.lead_type is distinct from old.lead_type or new.lead_date is distinct from old.lead_date)
     and auth.uid() is not null and not public.pl_leads_office(old.solar_system_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if new.owner_id is distinct from old.owner_id then
    if new.owner_id is not null and (public.pl_system_of(new.owner_id) is distinct from old.solar_system_id
       or (auth.uid() is not null and not public.pl_leads_office(old.solar_system_id) and not public.pl_leads_for(new.owner_id))) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    new.assigned_at := case when new.owner_id is null then null else now() end;
    -- A new owner starts fresh on their own Clients list.
    new.prospect_id := null;
  end if;
  return new;
end $$;
drop trigger if exists leads_guard on public.leads;
create trigger leads_guard before insert or update on public.leads for each row execute function public.leads_guard();

-- The prospect a lead turns into must be the owner's own.
create or replace function public.leads_keep_prospect_own() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.prospect_id is not null and not exists (select 1 from public.prospects p where p.id = new.prospect_id and p.user_id = coalesce(new.owner_id, new.uploaded_by)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists leads_keep_prospect_own on public.leads;
create trigger leads_keep_prospect_own before insert or update of prospect_id, owner_id on public.leads
  for each row execute function public.leads_keep_prospect_own();

-- ---- Orders: an agent asks the office for leads -----------------------------
create table if not exists public.lead_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  solar_system_id uuid,
  lead_type text not null check (lead_type in ('final_expense', 'mortgage_protection', 'iul', 'term', 'annuity', 'medicare', 'other')),
  states text[] not null default '{}' check (cardinality(states) <= 60),
  quantity integer not null check (quantity between 1 and 1000),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'filled', 'cancelled')),
  office_note text check (office_note is null or char_length(office_note) <= 500),
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists lead_orders_system_idx on public.lead_orders (solar_system_id, status, created_at desc);
create index if not exists lead_orders_user_idx on public.lead_orders (user_id, created_at desc);
alter table public.lead_orders enable row level security;
revoke all on table public.lead_orders from anon;
grant select, insert, update on table public.lead_orders to authenticated;
drop policy if exists "lead orders: read" on public.lead_orders;
create policy "lead orders: read" on public.lead_orders for select to authenticated
  using (user_id = auth.uid() or public.pl_leads_office(solar_system_id));
drop policy if exists "lead orders: place" on public.lead_orders;
create policy "lead orders: place" on public.lead_orders for insert to authenticated
  with check (user_id = auth.uid() and public.pl_leads_on(solar_system_id));
drop policy if exists "lead orders: change" on public.lead_orders;
create policy "lead orders: change" on public.lead_orders for update to authenticated
  using (user_id = auth.uid() or public.pl_leads_office(solar_system_id))
  with check (user_id = auth.uid() or public.pl_leads_office(solar_system_id));

-- An order is in the agent's own solar system and starts open. The agent
-- can only cancel their own open order; the office fills or cancels it,
-- with a note the agent sees.
create or replace function public.lead_orders_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.solar_system_id := public.pl_system_of(new.user_id);
    new.status := 'open'; new.office_note := null; new.handled_by := null; new.handled_at := null;
    new.states := coalesce((select array_agg(distinct upper(x) order by upper(x)) from unnest(new.states) x where upper(x) ~ '^[A-Z]{2}$'), '{}');
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.solar_system_id is distinct from old.solar_system_id or new.created_at is distinct from old.created_at then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if auth.uid() is not null and not public.pl_leads_office(old.solar_system_id) then
    -- The agent: only cancel an open order, nothing else.
    if old.status <> 'open' or new.status <> 'cancelled' or new.lead_type is distinct from old.lead_type or new.states is distinct from old.states
       or new.quantity is distinct from old.quantity or new.note is distinct from old.note or new.office_note is distinct from old.office_note then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  elsif new.lead_type is distinct from old.lead_type or new.states is distinct from old.states or new.quantity is distinct from old.quantity or new.note is distinct from old.note then
    -- The office answers an order; what was asked for stays as asked.
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if new.status is distinct from old.status or new.office_note is distinct from old.office_note then
    new.handled_by := auth.uid(); new.handled_at := now();
  end if;
  return new;
end $$;
drop trigger if exists lead_orders_guard on public.lead_orders;
create trigger lead_orders_guard before insert or update on public.lead_orders for each row execute function public.lead_orders_guard();
