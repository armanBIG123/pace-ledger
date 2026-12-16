-- Website recruiting: every agent gets a recruiting code for the Fides
-- website (fidesinsurancegroup.com/?ref=CODE). Someone who applies on the
-- website lands on the Recruits board of the agent whose link they used,
-- and of everyone above them, with a push notification, instead of only an
-- email.
--
--   profiles.ref_code: the agent's code (letters, digits, - and _, up to
--     40). Made for everyone; anyone can change their own
--     (pl_set_ref_code), as long as nobody else has it.
--   recruit_applications: one row per application. The website-application
--     server function saves them (pl_website_application, service role
--     only), checks every field, and turns away more than 5 an hour from
--     one sender (the IP address, kept only as a hash) or 30 an hour for
--     one code.
--     Read and worked (status, note) by: the agent it came through, anyone
--     above them, their solar system's Super Managers and super admins.
--     Without a code (or with one that isn't anyone's) it goes to Fides
--     Insurance Group's Super Managers.
-- Safe to run again.

-- 1. Codes.
alter table public.profiles add column if not exists ref_code text;
do $$ begin
  alter table public.profiles add constraint profiles_ref_code_shape check (ref_code is null or ref_code ~ '^[A-Za-z0-9_-]{1,40}$');
exception when duplicate_object then null; end $$;
create unique index if not exists profiles_ref_code_key on public.profiles (lower(ref_code)) where ref_code is not null;

-- A code from a name: "Pat Quinn" -> patquinn, then patquinn2, patquinn3…
create or replace function public.pl_make_ref_code(p_name text, p_id uuid) returns text
language plpgsql set search_path = public as $$
declare
  base text := left(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]', '', 'g'), 30);
  cand text;
  n int := 1;
begin
  if char_length(base) < 3 then base := 'agent' || left(replace(p_id::text, '-', ''), 6); end if;
  cand := base;
  while exists (select 1 from public.profiles where lower(ref_code) = cand and id <> p_id) loop
    n := n + 1;
    cand := base || n;
  end loop;
  return cand;
end $$;

do $$
declare r record;
begin
  for r in select id, display_name from public.profiles where ref_code is null order by created_at, id loop
    update public.profiles set ref_code = public.pl_make_ref_code(r.display_name, r.id) where id = r.id;
  end loop;
end $$;

-- New people get one too.
create or replace function public.profiles_ref_code() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.ref_code is null then new.ref_code := public.pl_make_ref_code(new.display_name, new.id); end if;
  return new;
end $$;
drop trigger if exists profiles_ref_code on public.profiles;
create trigger profiles_ref_code before insert on public.profiles for each row execute function public.profiles_ref_code();

-- Change your own code. Returns the code, or raises bad_code / taken.
create or replace function public.pl_set_ref_code(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare c text := btrim(coalesce(p_code, ''));
begin
  if auth.uid() is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if c !~ '^[A-Za-z0-9_-]{3,40}$' then raise exception 'bad_code'; end if;
  if exists (select 1 from public.profiles where lower(ref_code) = lower(c) and id <> auth.uid()) then raise exception 'taken'; end if;
  perform set_config('pl.trusted_profile_edit', 'on', true);
  update public.profiles set ref_code = c where id = auth.uid();
  perform set_config('pl.trusted_profile_edit', 'off', true);
  return c;
end $$;
revoke all on function public.pl_set_ref_code(text) from public, anon;
grant execute on function public.pl_set_ref_code(text) to authenticated;

-- 2. Applications.
create table if not exists public.recruit_applications (
  id uuid primary key default gen_random_uuid(),
  ref_code text,
  referrer_id uuid references public.profiles(id) on delete set null,
  solar_system_id uuid,
  first_name text not null check (char_length(first_name) between 1 and 80),
  last_name text not null default '' check (char_length(last_name) <= 80),
  email text check (email is null or char_length(email) <= 200),
  phone text check (phone is null or char_length(phone) <= 40),
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  license_status text check (license_status is null or char_length(license_status) <= 60),
  interest text check (interest is null or char_length(interest) <= 40),
  message text check (message is null or char_length(message) <= 2000),
  consent boolean not null default false,
  utm_source text check (utm_source is null or char_length(utm_source) <= 100),
  utm_medium text check (utm_medium is null or char_length(utm_medium) <= 100),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 100),
  landing_page text check (landing_page is null or char_length(landing_page) <= 300),
  page text check (page is null or char_length(page) <= 300),
  sender_hash text,
  status text not null default 'new' check (status in ('new', 'contacted', 'invited', 'joined', 'not_a_fit')),
  note text check (note is null or char_length(note) <= 1000),
  status_by uuid,
  status_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists recruit_applications_referrer_idx on public.recruit_applications (referrer_id, created_at desc);
create index if not exists recruit_applications_sender_idx on public.recruit_applications (sender_hash, created_at desc);
alter table public.recruit_applications enable row level security;
revoke all on table public.recruit_applications from anon, authenticated;
grant select on table public.recruit_applications to authenticated;
grant update (status, note) on table public.recruit_applications to authenticated;

-- Who sees an application: the agent it came through, their uplines, their
-- solar system's Super Managers, super admins. One with no agent: the
-- solar system's Super Managers and super admins.
create or replace function public.pl_sees_application(p_referrer uuid, p_system uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.pl_is_galaxy_admin()
      or (p_referrer is not null and (p_referrer = auth.uid() or p_referrer in (select public.my_downline_ids())))
      or (public.pl_is_super_manager() and p_system = public.pl_system_of(auth.uid()));
$$;
revoke all on function public.pl_sees_application(uuid, uuid) from public, anon;
grant execute on function public.pl_sees_application(uuid, uuid) to authenticated;

drop policy if exists "applications: read" on public.recruit_applications;
create policy "applications: read" on public.recruit_applications for select to authenticated
  using (public.pl_sees_application(referrer_id, solar_system_id));
drop policy if exists "applications: work" on public.recruit_applications;
create policy "applications: work" on public.recruit_applications for update to authenticated
  using (public.pl_sees_application(referrer_id, solar_system_id))
  with check (public.pl_sees_application(referrer_id, solar_system_id));

create or replace function public.recruit_applications_status() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status is distinct from old.status then new.status_by := auth.uid(); new.status_at := now(); end if;
  return new;
end $$;
drop trigger if exists recruit_applications_status on public.recruit_applications;
create trigger recruit_applications_status before update on public.recruit_applications
  for each row execute function public.recruit_applications_status();

-- 3. Saving one from the website (the website-application function, with
--    the service role). p: the website's fields. Returns { ok, id } or
--    { ok: false, error: 'bad_*' | 'too_many' }.
create or replace function public.pl_website_application(p jsonb, p_sender text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  first text := btrim(coalesce(p->>'first_name', ''));
  last text := btrim(coalesce(p->>'last_name', ''));
  mail text := lower(btrim(coalesce(p->>'email', '')));
  tel text := btrim(coalesce(p->>'phone', ''));
  st text := upper(btrim(coalesce(p->>'state', '')));
  code text := btrim(coalesce(p->>'ref', ''));
  who public.profiles%rowtype;
  sys uuid;
  rid uuid;
  t text;
begin
  if char_length(first) < 1 or char_length(first) > 80 or char_length(last) > 80 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if mail = '' and tel = '' then return jsonb_build_object('ok', false, 'error', 'bad_contact'); end if;
  if mail <> '' and (char_length(mail) > 200 or mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$') then return jsonb_build_object('ok', false, 'error', 'bad_email'); end if;
  if tel <> '' and (char_length(tel) > 40 or char_length(regexp_replace(tel, '\D', '', 'g')) not between 7 and 15) then return jsonb_build_object('ok', false, 'error', 'bad_phone'); end if;
  if st <> '' and st !~ '^[A-Z]{2}$' then st := ''; end if;
  if code <> '' and code !~ '^[A-Za-z0-9_-]{1,40}$' then code := ''; end if;
  if char_length(coalesce(p->>'message', '')) > 2000 then return jsonb_build_object('ok', false, 'error', 'bad_message'); end if;
  if coalesce(p->>'consent', 'false') not in ('true', 'false') then return jsonb_build_object('ok', false, 'error', 'bad_consent'); end if;
  -- Too many from one sender, or for one code, in the last hour.
  if p_sender is not null and (select count(*) from public.recruit_applications where sender_hash = p_sender and created_at > now() - interval '1 hour') >= 5 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  if code <> '' and (select count(*) from public.recruit_applications where lower(ref_code) = lower(code) and created_at > now() - interval '1 hour') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  if code <> '' then select * into who from public.profiles where lower(ref_code) = lower(code); end if;
  sys := coalesce(who.solar_system_id, (select id from public.solar_systems where short_name = 'FIDES'));
  insert into public.recruit_applications (ref_code, referrer_id, solar_system_id, first_name, last_name, email, phone, state, license_status, interest,
      message, consent, utm_source, utm_medium, utm_campaign, landing_page, page, sender_hash)
  values (nullif(code, ''), who.id, sys, first, last, nullif(mail, ''), nullif(tel, ''), nullif(st, ''),
      nullif(left(btrim(coalesce(p->>'license_status', '')), 60), ''), nullif(left(btrim(coalesce(p->>'interest', '')), 40), ''),
      nullif(btrim(coalesce(p->>'message', '')), ''), coalesce((p->>'consent')::boolean, false),
      nullif(left(btrim(coalesce(p->>'utm_source', '')), 100), ''), nullif(left(btrim(coalesce(p->>'utm_medium', '')), 100), ''),
      nullif(left(btrim(coalesce(p->>'utm_campaign', '')), 100), ''), nullif(left(btrim(coalesce(p->>'landing_page', '')), 300), ''),
      nullif(left(btrim(coalesce(p->>'page', '')), 300), ''), p_sender)
  returning id into rid;
  -- Tell the agent and everyone above them (or the solar system's Super
  -- Managers when it came through no one), where push is set up.
  if to_regprocedure('public.pl_notify_many(uuid[],text,text,text,text,text)') is not null then
    t := 'New applicant: ' || first || case when last <> '' then ' ' || left(last, 1) || '.' else '' end;
    execute 'select public.pl_notify_many($1, ''wins'', $2, $3, ''/team/pace'', $4)'
      using (with recursive up(id, mid, depth) as (
               select p2.id, p2.manager_id, 0 from public.profiles p2 where p2.id = who.id
               union all select p3.id, p3.manager_id, up.depth + 1 from public.profiles p3 join up on p3.id = up.mid where up.depth < 20)
             select coalesce(array_agg(id), array[]::uuid[]) from (
               select id from up
               union select id from public.profiles where role = 'super_manager' and solar_system_id = sys and who.id is null) x),
            t, case when who.id is null then 'Applied on the Fides website.' else 'Applied on the website through ' || coalesce(who.display_name, 'your team') || '''s link.' end,
            'application:' || rid::text;
  end if;
  return jsonb_build_object('ok', true, 'id', rid);
end $$;
revoke all on function public.pl_website_application(jsonb, text) from public, anon, authenticated;
grant execute on function public.pl_website_application(jsonb, text) to service_role;
