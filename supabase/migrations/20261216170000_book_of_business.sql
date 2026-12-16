-- Book of business: what a brokerage agent needs to know about each policy
-- and each client, so Fides agents (and everyone else) can run their book
-- from Clients.
--
--   appointments (a sold appointment is a policy):
--     carrier         who it's written with (a solar system's writing carrier,
--                     or any name for BIG's F&G and others)
--     product_type    final_expense, term, iul, whole_life, annuity, other
--     face_amount     the death benefit, in dollars
--     policy_number   the carrier's policy number
--     draft_date      when the first premium drafts
--     policy_status   where it stands with the carrier. Null means "work it
--                     out as before" (issued once the effective date is here
--                     and requirements are done). declined, withdrawn,
--                     lapsed and chargeback mean the policy is off the books.
--     policy_status_at when policy_status last changed
--   prospects (a client's own details):
--     date_of_birth, state (2 letters), beneficiaries
--
-- Fides Insurance Group gets Clients and Team views on by default (anyone
-- with their own setting keeps it). Safe to run again.

-- 1. Policy details on a sold appointment.
alter table public.appointments add column if not exists carrier text;
alter table public.appointments add column if not exists product_type text;
alter table public.appointments add column if not exists face_amount numeric(12,2);
alter table public.appointments add column if not exists policy_number text;
alter table public.appointments add column if not exists draft_date date;
alter table public.appointments add column if not exists policy_status text;
alter table public.appointments add column if not exists policy_status_at timestamptz;

do $$ begin
  alter table public.appointments add constraint appointments_carrier_length
    check (carrier is null or char_length(carrier) between 1 and 60);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.appointments add constraint appointments_product_type_check
    check (product_type is null or product_type in ('final_expense', 'term', 'iul', 'whole_life', 'annuity', 'other'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.appointments add constraint appointments_face_amount_range
    check (face_amount is null or (face_amount >= 0 and face_amount <= 100000000));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.appointments add constraint appointments_policy_number_length
    check (policy_number is null or char_length(policy_number) between 1 and 40);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.appointments add constraint appointments_policy_status_check
    check (policy_status is null or policy_status in ('submitted', 'underwriting', 'approved', 'issued', 'declined', 'withdrawn', 'lapsed', 'chargeback'));
exception when duplicate_object then null; end $$;

-- When the status changes, note when (for "lapsed 3 days ago" and the
-- production reports).
create or replace function public.appointments_policy_status_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.policy_status is distinct from (case when tg_op = 'UPDATE' then old.policy_status else null end) then
    new.policy_status_at := case when new.policy_status is null then null else now() end;
  end if;
  return new;
end $$;
drop trigger if exists appointments_policy_status_at on public.appointments;
create trigger appointments_policy_status_at before insert or update of policy_status on public.appointments
  for each row execute function public.appointments_policy_status_at();

create index if not exists appointments_carrier_idx on public.appointments (carrier) where carrier is not null;

-- 2. A client's own details.
alter table public.prospects add column if not exists date_of_birth date;
alter table public.prospects add column if not exists state text;
alter table public.prospects add column if not exists beneficiaries text;

do $$ begin
  alter table public.prospects add constraint prospects_dob_range
    check (date_of_birth is null or (date_of_birth >= date '1900-01-01' and date_of_birth <= current_date));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.prospects add constraint prospects_state_code
    check (state is null or state ~ '^[A-Z]{2}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.prospects add constraint prospects_beneficiaries_length
    check (beneficiaries is null or char_length(beneficiaries) <= 500);
exception when duplicate_object then null; end $$;

-- 3. Fides: Clients and Team views on for everyone without their own setting.
update public.solar_systems
   set tool_defaults = coalesce(tool_defaults, '{}'::jsonb) || '{"clients":true,"team":true}'::jsonb
 where short_name = 'FIDES'
   and not (coalesce(tool_defaults, '{}'::jsonb) @> '{"clients":true,"team":true}'::jsonb);
