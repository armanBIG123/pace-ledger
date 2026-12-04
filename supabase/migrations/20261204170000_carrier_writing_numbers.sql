-- Carrier writing numbers, for a solar system that contracts on its own
-- (Elite Financial Services). Its people's path skips "Get your contracting
-- link from your manager": after their NPN they submit their contracting
-- profile, then get a writing number from each of the solar system's
-- carriers instead of one F&G writing number.
--
--   solar_systems.writing_carriers   the carriers, in order (null: F&G, as
--                                    for Big Insurance Network and BHB)
--   profiles.carrier_writing_numbers {"Newbridge Term": "NB12345", ...}
--
-- Someone counts as appointed (and licensed, with their NPN) once they have
-- any writing number: the F&G one, or one from any of these carriers.
-- Safe to run more than once.

-- 1. The carriers -------------------------------------------------------------
alter table public.solar_systems add column if not exists writing_carriers text[];
update public.solar_systems
   set writing_carriers = array['Newbridge Term', 'Newbridge Final Expense', 'AFLAC', 'CICA', 'AMAM']
 where short_name = 'EFS';

-- 2. The numbers ----------------------------------------------------------------
alter table public.profiles add column if not exists carrier_writing_numbers jsonb not null default '{}'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_carrier_numbers_object') then
    alter table public.profiles add constraint profiles_carrier_numbers_object check (jsonb_typeof(carrier_writing_numbers) = 'object');
  end if;
end $$;

-- Trimmed, blanks dropped, 40 characters at most (like the F&G number).
-- Runs before stamp_licensed_at_trigger (triggers run in name order).
create or replace function public.carrier_numbers_tidy() returns trigger
language plpgsql set search_path = public as $$
declare k text; v text; out jsonb := '{}'::jsonb;
begin
  if new.carrier_writing_numbers is null then
    new.carrier_writing_numbers := '{}'::jsonb;
    return new;
  end if;
  if jsonb_typeof(new.carrier_writing_numbers) <> 'object' then raise exception 'bad_carrier_numbers'; end if;
  for k, v in select key, btrim(coalesce(value #>> '{}', '')) from jsonb_each(new.carrier_writing_numbers) loop
    if btrim(k) = '' or v = '' then continue; end if;
    if char_length(btrim(k)) > 60 or char_length(v) > 40 then raise exception 'carrier_number_too_long'; end if;
    out := out || jsonb_build_object(btrim(k), v);
  end loop;
  new.carrier_writing_numbers := out;
  return new;
end;
$$;
drop trigger if exists carrier_numbers_tidy on public.profiles;
create trigger carrier_numbers_tidy before insert or update of carrier_writing_numbers on public.profiles
  for each row execute function public.carrier_numbers_tidy();

-- 3. Licensed: an NPN and any writing number -------------------------------------
create or replace function public.pl_has_writing_number(p_fg text, p_carriers jsonb) returns boolean
language sql immutable as $$
  select coalesce(btrim(p_fg), '') <> ''
      or exists (select 1 from jsonb_each_text(coalesce(p_carriers, '{}'::jsonb)) e where btrim(coalesce(e.value, '')) <> '');
$$;

create or replace function public.stamp_licensed_at() returns trigger
language plpgsql as $$
declare
  now_licensed boolean := coalesce(btrim(new.npn), '') <> '' and public.pl_has_writing_number(new.fg_writing_number, new.carrier_writing_numbers);
  was_licensed boolean := false;
begin
  if tg_op = 'UPDATE' then
    new.licensed_at := old.licensed_at;
    was_licensed := coalesce(btrim(old.npn), '') <> '' and public.pl_has_writing_number(old.fg_writing_number, old.carrier_writing_numbers);
  else
    new.licensed_at := null;
  end if;
  -- Only at the moment someone goes from not licensed to licensed (people
  -- licensed before this update keep an empty date rather than a wrong one).
  if now_licensed and not was_licensed and new.licensed_at is null then
    new.licensed_at := now();
  end if;
  return new;
end;
$$;

-- 4. Leaders and super admins fix a person's steps and numbers (Profiles):
--    the same as before, plus carrier_writing_numbers (the whole set).
create or replace function public.admin_update_licensing(p_user uuid, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $_$
declare
  me uuid := auth.uid();
  r public.licensing_progress;
  pr public.profiles;
  v_npn text := nullif(regexp_replace(coalesce(p_data->>'npn', ''), '[\s-]', '', 'g'), '');
  v_fg text := nullif(btrim(coalesce(p_data->>'fg_writing_number', '')), '');
begin
  if me is null then
    raise exception 'not_signed_in';
  end if;
  if not public.pl_admin_of(p_user) then
    raise exception 'not_allowed';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'no_profile';
  end if;
  if p_data ? 'npn' and v_npn is not null and v_npn !~ '^[0-9]{1,15}$' then
    raise exception 'npn_digits';
  end if;
  if p_data ? 'fg_writing_number' and v_fg is not null and char_length(v_fg) > 40 then
    raise exception 'fg_too_long';
  end if;
  if p_data ? 'carrier_writing_numbers' and jsonb_typeof(p_data->'carrier_writing_numbers') <> 'object' then
    raise exception 'bad_carrier_numbers';
  end if;

  insert into public.licensing_progress (user_id) values (p_user) on conflict (user_id) do nothing;
  update public.licensing_progress set
    course_started_on = case when p_data ? 'course_started_on' then nullif(p_data->>'course_started_on', '')::date else course_started_on end,
    course_completed_on = case when p_data ? 'course_completed_on' then nullif(p_data->>'course_completed_on', '')::date else course_completed_on end,
    exam_on = case when p_data ? 'exam_on' then nullif(p_data->>'exam_on', '')::date else exam_on end,
    exam_passed_on = case when p_data ? 'exam_passed_on' then nullif(p_data->>'exam_passed_on', '')::date else exam_passed_on end,
    contracting_sent_on = case when p_data ? 'contracting_sent_on' then nullif(p_data->>'contracting_sent_on', '')::date else contracting_sent_on end,
    contracting_sent_by = case
      when not (p_data ? 'contracting_sent_on') then contracting_sent_by
      when nullif(p_data->>'contracting_sent_on', '') is null then null
      else coalesce(contracting_sent_by, me) end,
    profile_submitted_on = case when p_data ? 'profile_submitted_on' then nullif(p_data->>'profile_submitted_on', '')::date else profile_submitted_on end
  where user_id = p_user
  returning * into r;

  if p_data ? 'npn' or p_data ? 'fg_writing_number' or p_data ? 'carrier_writing_numbers' then
    update public.profiles set
      npn = case when p_data ? 'npn' then v_npn else npn end,
      fg_writing_number = case when p_data ? 'fg_writing_number' then v_fg else fg_writing_number end,
      carrier_writing_numbers = case when p_data ? 'carrier_writing_numbers' then p_data->'carrier_writing_numbers' else carrier_writing_numbers end
    where id = p_user
    returning * into pr;
  else
    select * into pr from public.profiles where id = p_user;
  end if;

  return jsonb_build_object('progress', to_jsonb(r), 'npn', pr.npn, 'fg_writing_number', pr.fg_writing_number,
    'carrier_writing_numbers', pr.carrier_writing_numbers, 'licensed_at', pr.licensed_at);
end;
$_$;
revoke all on function public.admin_update_licensing(uuid, jsonb) from public, anon;
grant execute on function public.admin_update_licensing(uuid, jsonb) to authenticated;
