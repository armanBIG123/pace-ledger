-- Leads: purchased leads (final expense, mortgage protection, IUL...) that a
-- leader uploads from a vendor's spreadsheet, hands out to their downline,
-- and each agent works with one tap per call. Clients → Leads.
--
--   leads: one row per lead.
--     uploaded_by   who brought it in (and paid for it)
--     owner_id      who works it: the uploader, someone in their downline,
--                   or nobody yet (null: still in the uploader's pool)
--     vendor, lead_type, cost, lead_date (when the vendor made it, for
--                   lead age), batch_id / batch_name (one upload)
--     the person: first_name, last_name, phone, email, state, city, zip,
--                   date_of_birth, age, extra (any other columns, as text)
--     working it: status, attempts, last_attempt_at, callback_at, notes
--     prospect_id   once they're on the agent's Clients list
--
-- Who sees a lead: its owner, its uploader, anyone above its owner, their
-- solar system's Super Managers and super admins. Who changes it: the same
-- people. Only the uploader (or a super admin) changes what was paid, and
-- a lead is only ever handed to yourself or someone in your downline.
-- Safe to run again.

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  owner_id uuid references public.profiles(id) on delete set null,
  solar_system_id uuid,
  batch_id uuid,
  batch_name text check (batch_name is null or char_length(batch_name) <= 120),
  vendor text check (vendor is null or char_length(vendor) between 1 and 80),
  lead_type text check (lead_type is null or lead_type in ('final_expense', 'mortgage_protection', 'iul', 'term', 'annuity', 'medicare', 'other')),
  cost numeric(8,2) check (cost is null or (cost >= 0 and cost <= 10000)),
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
  using (uploaded_by = auth.uid() or public.pl_leads_for(owner_id));
drop policy if exists "leads: add" on public.leads;
create policy "leads: add" on public.leads for insert to authenticated
  with check (uploaded_by = auth.uid() and (owner_id is null or public.pl_leads_for(owner_id)));
drop policy if exists "leads: work" on public.leads;
create policy "leads: work" on public.leads for update to authenticated
  using (uploaded_by = auth.uid() or public.pl_leads_for(owner_id))
  with check (uploaded_by = auth.uid() or owner_id is null or public.pl_leads_for(owner_id));
drop policy if exists "leads: remove" on public.leads;
create policy "leads: remove" on public.leads for delete to authenticated
  using (uploaded_by = auth.uid() or public.pl_is_galaxy_admin());

-- What never changes after upload (who brought it in, their solar system),
-- what only the uploader changes (what was paid), and the bookkeeping:
-- assigned_at follows the owner, the solar system is the uploader's.
create or replace function public.leads_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.solar_system_id := public.pl_system_of(new.uploaded_by);
    new.assigned_at := case when new.owner_id is null then null else now() end;
    return new;
  end if;
  if new.uploaded_by is distinct from old.uploaded_by or new.solar_system_id is distinct from old.solar_system_id or new.batch_id is distinct from old.batch_id then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if (new.cost is distinct from old.cost or new.vendor is distinct from old.vendor or new.lead_type is distinct from old.lead_type or new.lead_date is distinct from old.lead_date)
     and auth.uid() is not null and auth.uid() <> old.uploaded_by and not public.pl_is_galaxy_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if new.owner_id is distinct from old.owner_id then
    if new.owner_id is not null and auth.uid() is not null and not public.pl_leads_for(new.owner_id) then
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
