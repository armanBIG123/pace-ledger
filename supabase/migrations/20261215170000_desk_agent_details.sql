-- The Contracting desk gets the rest of a contracting sheet:
--   Agent's name, corporation name, phone, email, NPN, EIN, carrier, upline,
--   %, level, and a status for office use only.
--
--   agent_business: an agent's corporation name and EIN, for agents who
--     contract through a corporation. The agent adds them on their
--     Contracting tab (pl_my_business); the desk adds or fixes them
--     (pl_desk_update). Agents read only their own row; the desk reads it
--     through pl_desk_row. The EIN itself never goes in the activity log.
--   carrier_terms: per agent and carrier, the commission % and contract
--     level, and the office's own status. Agents never see this table (the
--     carrier status agents see is still carrier_requests).
--   pl_desk_terms: the desk sets one carrier's %, level and office status.
-- Safe to run again.

-- 1. Corporation name and EIN.
create table if not exists public.agent_business (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  corp_name text check (corp_name is null or char_length(corp_name) between 2 and 120),
  ein text check (ein is null or ein ~ '^[0-9]{2}-[0-9]{7}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.agent_business enable row level security;
revoke all on table public.agent_business from anon;
revoke insert, update, delete on table public.agent_business from authenticated;
grant select on table public.agent_business to authenticated;
drop policy if exists "Agents read their own business details" on public.agent_business;
create policy "Agents read their own business details" on public.agent_business for select to authenticated using (user_id = auth.uid());

-- 2. %, level and the office's status, per carrier.
create table if not exists public.carrier_terms (
  user_id uuid not null references public.profiles(id) on delete cascade,
  carrier text not null check (char_length(carrier) between 1 and 60),
  comp_pct numeric(5,2) check (comp_pct is null or (comp_pct >= 0 and comp_pct <= 200)),
  level text check (level is null or char_length(level) between 1 and 40),
  office_status text check (office_status is null or char_length(office_status) between 1 and 80),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (user_id, carrier)
);
alter table public.carrier_terms enable row level security;
revoke all on table public.carrier_terms from anon, authenticated;

-- 3. Tidying: "12 3456789", "123456789" → "12-3456789"; blank → null.
create or replace function public.pl_clean_ein(p text) returns text
language plpgsql immutable set search_path = public as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if d = '' then return null; end if;
  if char_length(d) <> 9 then raise exception 'bad_ein'; end if;
  return substr(d, 1, 2) || '-' || substr(d, 3);
end;
$$;
create or replace function public.pl_clean_corp(p text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := nullif(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), '');
begin
  if v is not null and char_length(v) not between 2 and 120 then raise exception 'bad_corp'; end if;
  return v;
end;
$$;

-- Saves (or clears) a corporation name and EIN; returns the words for the log.
create or replace function public.pl_put_business(p_user uuid, p_corp text, p_ein text, p_by uuid, set_corp boolean, set_ein boolean) returns text[]
language plpgsql security definer set search_path = public as $$
declare
  cur public.agent_business%rowtype;
  v_corp text;
  v_ein text;
  words text[] := '{}';
begin
  select * into cur from public.agent_business where user_id = p_user for update;
  v_corp := case when set_corp then public.pl_clean_corp(p_corp) else cur.corp_name end;
  v_ein := case when set_ein then public.pl_clean_ein(p_ein) else cur.ein end;
  if set_corp and v_corp is distinct from cur.corp_name then
    words := words || case when v_corp is null then 'corporation name cleared' else 'corporation name updated' end;
  end if;
  if set_ein and v_ein is distinct from cur.ein then
    words := words || case when v_ein is null then 'EIN cleared' else 'EIN updated' end;
  end if;
  if array_length(words, 1) is null then
    return words;
  end if;
  if v_corp is null and v_ein is null then
    delete from public.agent_business where user_id = p_user;
  else
    insert into public.agent_business (user_id, corp_name, ein, updated_at, updated_by) values (p_user, v_corp, v_ein, now(), p_by)
    on conflict (user_id) do update set corp_name = excluded.corp_name, ein = excluded.ein, updated_at = now(), updated_by = p_by;
  end if;
  return words;
end;
$$;
revoke all on function public.pl_put_business(uuid, text, text, uuid, boolean, boolean) from public, anon, authenticated;

-- 4. The agent's own: { corp_name, ein } (either key; null or "" clears).
--    For solar systems with their own carriers (EFS, Fides).
create or replace function public.pl_my_business(p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  ch jsonb := coalesce(p_changes, '{}'::jsonb);
  words text[];
  b public.agent_business%rowtype;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found then
    raise exception 'not_signed_in';
  end if;
  select * into sys from public.solar_systems where id = me.solar_system_id;
  if coalesce(array_length(sys.writing_carriers, 1), 0) = 0 then
    raise exception 'not_offered';
  end if;
  words := public.pl_put_business(me.id, ch->>'corp_name', ch->>'ein', me.id, ch ? 'corp_name', ch ? 'ein');
  if array_length(words, 1) > 0 then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Business details', me.display_name, me.id, array_to_string(words, ', '), null);
  end if;
  select * into b from public.agent_business where user_id = me.id;
  return jsonb_build_object('corp_name', b.corp_name, 'ein', b.ein);
end;
$$;
revoke all on function public.pl_my_business(jsonb) from public, anon;
grant execute on function public.pl_my_business(jsonb) to authenticated;

-- 5. One agent, as the desk sees them (now with corporation, EIN and each
--    carrier's %, level and office status).
create or replace function public.pl_desk_row(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.display_name, 'email', p.email, 'role', p.role, 'joined', p.created_at,
    'manager', m.display_name, 'phone', c.phone, 'npn', p.npn,
    'corp_name', ab.corp_name, 'ein', ab.ein,
    'numbers', coalesce(p.carrier_writing_numbers, '{}'::jsonb),
    'progress', coalesce(to_jsonb(lp) - 'user_id', '{}'::jsonb),
    'requests', coalesce((select jsonb_object_agg(r.carrier, jsonb_build_object('status', r.status, 'note', r.note, 'at', r.updated_at))
                            from public.carrier_requests r where r.user_id = p.id), '{}'::jsonb),
    'terms', coalesce((select jsonb_object_agg(t.carrier, jsonb_build_object('pct', trim_scale(t.comp_pct), 'level', t.level, 'office_status', t.office_status, 'at', t.updated_at))
                         from public.carrier_terms t where t.user_id = p.id), '{}'::jsonb),
    'note', dn.note, 'note_at', dn.updated_at)
  from public.profiles p
  left join public.profiles m on m.id = p.manager_id
  left join public.person_contacts c on c.user_id = p.id
  left join public.licensing_progress lp on lp.user_id = p.id
  left join public.desk_notes dn on dn.user_id = p.id
  left join public.agent_business ab on ab.user_id = p.id
  where p.id = p_user;
$$;
revoke all on function public.pl_desk_row(uuid) from public, anon, authenticated;

-- 6. The desk's changes to an agent: { npn, profile_submitted_on, note,
--    corp_name, ein } (null clears).
create or replace function public.pl_desk_update(p_user uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  ch jsonb := coalesce(p_changes, '{}'::jsonb);
  v_npn text;
  v_note text;
  v_on date;
  words text[] := '{}';
begin
  select * into me from public.profiles where id = auth.uid();
  select * into who from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no_profile';
  end if;
  if not public.pl_desk_ok(who.solar_system_id) then
    raise exception 'not_allowed';
  end if;
  if ch ? 'npn' then
    v_npn := nullif(regexp_replace(coalesce(ch->>'npn', ''), '\D', '', 'g'), '');
    if v_npn is not null and char_length(v_npn) not between 4 and 10 then
      raise exception 'bad_npn';
    end if;
    if v_npn is distinct from nullif(btrim(coalesce(who.npn, '')), '') then
      perform set_config('pl.trusted_profile_edit', 'on', true);
      update public.profiles set npn = v_npn where id = p_user;
      perform set_config('pl.trusted_profile_edit', '', true);
      words := words || case when v_npn is null then 'NPN cleared' else 'NPN updated' end;
    end if;
  end if;
  if ch ? 'profile_submitted_on' then
    v_on := nullif(ch->>'profile_submitted_on', '')::date;
    insert into public.licensing_progress (user_id, profile_submitted_on) values (p_user, v_on)
    on conflict (user_id) do update set profile_submitted_on = excluded.profile_submitted_on;
    words := words || case when v_on is null then 'profile submitted: cleared' else 'profile submitted ' || to_char(v_on, 'Mon FMDD') end;
  end if;
  if ch ? 'note' then
    v_note := nullif(btrim(coalesce(ch->>'note', '')), '');
    if char_length(coalesce(v_note, '')) > 2000 then
      raise exception 'note_too_long';
    end if;
    if v_note is null then
      delete from public.desk_notes where user_id = p_user;
    else
      insert into public.desk_notes (user_id, note, updated_at, updated_by) values (p_user, v_note, now(), me.id)
      on conflict (user_id) do update set note = excluded.note, updated_at = now(), updated_by = me.id;
    end if;
    words := words || 'note'::text;
  end if;
  if ch ? 'corp_name' or ch ? 'ein' then
    words := words || public.pl_put_business(p_user, ch->>'corp_name', ch->>'ein', me.id, ch ? 'corp_name', ch ? 'ein');
  end if;
  if array_length(words, 1) > 0 then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user, array_to_string(words, ', '), null);
  end if;
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_update(uuid, jsonb) from public, anon;
grant execute on function public.pl_desk_update(uuid, jsonb) to authenticated;

-- 7. One carrier's %, level and office status for an agent:
--    { pct, level, office_status } (any of them; null or "" clears).
create or replace function public.pl_desk_terms(p_user uuid, p_carrier text, p_terms jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  cur public.carrier_terms%rowtype;
  ch jsonb := coalesce(p_terms, '{}'::jsonb);
  v_pct numeric(5,2);
  v_level text;
  v_office text;
  raw text;
  words text[] := '{}';
begin
  select * into me from public.profiles where id = auth.uid();
  select * into who from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no_profile';
  end if;
  if not public.pl_desk_ok(who.solar_system_id) then
    raise exception 'not_allowed';
  end if;
  select * into sys from public.solar_systems where id = who.solar_system_id;
  if not (p_carrier = any(coalesce(sys.writing_carriers, '{}'))) then
    raise exception 'bad_carrier';
  end if;
  select * into cur from public.carrier_terms where user_id = p_user and carrier = p_carrier for update;
  v_pct := cur.comp_pct; v_level := cur.level; v_office := cur.office_status;
  if ch ? 'pct' then
    raw := nullif(btrim(replace(coalesce(ch->>'pct', ''), '%', '')), '');
    if raw is null then
      v_pct := null;
    elsif raw !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or raw::numeric > 200 then
      raise exception 'bad_pct';
    else
      v_pct := raw::numeric;
    end if;
    if v_pct is distinct from cur.comp_pct then
      words := words || coalesce(trim_scale(v_pct)::text || '%', '% cleared');
    end if;
  end if;
  if ch ? 'level' then
    v_level := nullif(btrim(regexp_replace(coalesce(ch->>'level', ''), '\s+', ' ', 'g')), '');
    if char_length(coalesce(v_level, '')) > 40 then
      raise exception 'bad_level';
    end if;
    if v_level is distinct from cur.level then
      words := words || coalesce('level ' || v_level, 'level cleared');
    end if;
  end if;
  if ch ? 'office_status' then
    v_office := nullif(btrim(regexp_replace(coalesce(ch->>'office_status', ''), '\s+', ' ', 'g')), '');
    if char_length(coalesce(v_office, '')) > 80 then
      raise exception 'bad_office_status';
    end if;
    if v_office is distinct from cur.office_status then
      words := words || coalesce('office status: ' || v_office, 'office status cleared');
    end if;
  end if;
  if array_length(words, 1) > 0 then
    if v_pct is null and v_level is null and v_office is null then
      delete from public.carrier_terms where user_id = p_user and carrier = p_carrier;
    else
      insert into public.carrier_terms (user_id, carrier, comp_pct, level, office_status, updated_at, updated_by)
      values (p_user, p_carrier, v_pct, v_level, v_office, now(), me.id)
      on conflict (user_id, carrier) do update set comp_pct = excluded.comp_pct, level = excluded.level,
        office_status = excluded.office_status, updated_at = now(), updated_by = me.id;
    end if;
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user, p_carrier || ': ' || array_to_string(words, ', '), null);
  end if;
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_terms(uuid, text, jsonb) from public, anon;
grant execute on function public.pl_desk_terms(uuid, text, jsonb) to authenticated;
