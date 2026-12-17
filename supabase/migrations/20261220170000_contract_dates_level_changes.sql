-- The Contracting desk: contracted dates and commission level changes.
-- Some carriers only change an agent's commission level once they've been
-- contracted for a while (often 6 months). The desk keeps, per agent and
-- carrier:
--   carrier_terms.contracted_on: the day the agent was contracted with the
--     carrier (office only, like the %, level and office status).
--   carrier_rules: per solar system and carrier, how many months an agent
--     must be contracted before a level change (6 unless the desk sets
--     another number; 0 = no wait).
--   level_changes: each level change request: the day it came in, from and
--     to level (and the new %), who asked, its status (requested, submitted,
--     approved, declined, withdrawn) and a note. Approving one puts the new
--     level (and %) on the carrier's terms.
-- Agents never see any of it. Every change goes in the activity log.
-- Safe to run again.

-- 1. The contracted date.
alter table public.carrier_terms add column if not exists contracted_on date;

-- 2. Months before a level change, per carrier.
create table if not exists public.carrier_rules (
  solar_system_id uuid not null references public.solar_systems(id) on delete cascade,
  carrier text not null check (char_length(carrier) between 1 and 60),
  level_change_months integer not null check (level_change_months between 0 and 60),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (solar_system_id, carrier)
);
alter table public.carrier_rules enable row level security;
revoke all on table public.carrier_rules from anon, authenticated;

-- 3. Level change requests.
create table if not exists public.level_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  carrier text not null check (char_length(carrier) between 1 and 60),
  requested_on date not null,
  from_level text check (from_level is null or char_length(from_level) between 1 and 40),
  to_level text not null check (char_length(to_level) between 1 and 40),
  to_pct numeric(5,2) check (to_pct is null or (to_pct >= 0 and to_pct <= 200)),
  requested_by text check (requested_by is null or char_length(requested_by) between 1 and 80),
  status text not null default 'requested' check (status in ('requested', 'submitted', 'approved', 'declined', 'withdrawn')),
  note text check (note is null or char_length(note) <= 500),
  decided_on date,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists level_changes_user_idx on public.level_changes (user_id, carrier);
alter table public.level_changes enable row level security;
revoke all on table public.level_changes from anon, authenticated;

-- The months a carrier asks for (6 unless the desk set another number).
create or replace function public.pl_level_change_months(p_system uuid, p_carrier text) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((select level_change_months from public.carrier_rules where solar_system_id = p_system and carrier = p_carrier), 6);
$$;
revoke all on function public.pl_level_change_months(uuid, text) from public, anon, authenticated;

-- The first day an agent can have a level change with a carrier (null when
-- there's no contracted date).
create or replace function public.pl_level_change_from(p_user uuid, p_carrier text) returns date
language sql stable security definer set search_path = public as $$
  select (t.contracted_on + make_interval(months => public.pl_level_change_months(p.solar_system_id, p_carrier)))::date
    from public.profiles p join public.carrier_terms t on t.user_id = p.id and t.carrier = p_carrier
   where p.id = p_user and t.contracted_on is not null;
$$;
revoke all on function public.pl_level_change_from(uuid, text) from public, anon, authenticated;

-- 4. One agent, as the desk sees them (now with contracted dates and level
--    changes).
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
    'terms', coalesce((select jsonb_object_agg(t.carrier, jsonb_build_object('pct', trim_scale(t.comp_pct), 'level', t.level, 'office_status', t.office_status,
                                                                             'contracted_on', t.contracted_on, 'at', t.updated_at))
                         from public.carrier_terms t where t.user_id = p.id), '{}'::jsonb),
    'level_changes', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'carrier', l.carrier, 'requested_on', l.requested_on, 'from_level', l.from_level,
                                                                  'to_level', l.to_level, 'to_pct', trim_scale(l.to_pct), 'requested_by', l.requested_by,
                                                                  'status', l.status, 'note', l.note, 'decided_on', l.decided_on, 'at', l.updated_at)
                                                order by l.requested_on desc, l.created_at desc)
                                 from public.level_changes l where l.user_id = p.id), '[]'::jsonb),
    'surelc_link', sl.url, 'surelc', public.pl_surelc_link_for(p.id),
    'note', dn.note, 'note_at', dn.updated_at)
  from public.profiles p
  left join public.profiles m on m.id = p.manager_id
  left join public.person_contacts c on c.user_id = p.id
  left join public.licensing_progress lp on lp.user_id = p.id
  left join public.desk_notes dn on dn.user_id = p.id
  left join public.agent_business ab on ab.user_id = p.id
  left join public.surelc_links sl on sl.user_id = p.id
  where p.id = p_user;
$$;
revoke all on function public.pl_desk_row(uuid) from public, anon, authenticated;

-- 5. One carrier's %, level, office status and contracted date for an agent:
--    { pct, level, office_status, contracted_on } (any of them; null or ""
--    clears).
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
  v_on date;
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
  v_pct := cur.comp_pct; v_level := cur.level; v_office := cur.office_status; v_on := cur.contracted_on;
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
  if ch ? 'contracted_on' then
    raw := nullif(btrim(coalesce(ch->>'contracted_on', '')), '');
    if raw is null then
      v_on := null;
    elsif raw !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'bad_contracted_on';
    else
      v_on := raw::date;
      if v_on > current_date or v_on < date '1980-01-01' then
        raise exception 'bad_contracted_on';
      end if;
    end if;
    if v_on is distinct from cur.contracted_on then
      words := words || coalesce('contracted ' || to_char(v_on, 'Mon FMDD, YYYY'), 'contracted date cleared');
    end if;
  end if;
  if array_length(words, 1) > 0 then
    if v_pct is null and v_level is null and v_office is null and v_on is null then
      delete from public.carrier_terms where user_id = p_user and carrier = p_carrier;
    else
      insert into public.carrier_terms (user_id, carrier, comp_pct, level, office_status, contracted_on, updated_at, updated_by)
      values (p_user, p_carrier, v_pct, v_level, v_office, v_on, now(), me.id)
      on conflict (user_id, carrier) do update set comp_pct = excluded.comp_pct, level = excluded.level,
        office_status = excluded.office_status, contracted_on = excluded.contracted_on, updated_at = now(), updated_by = me.id;
    end if;
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user, p_carrier || ': ' || array_to_string(words, ', '), null);
  end if;
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_terms(uuid, text, jsonb) from public, anon;
grant execute on function public.pl_desk_terms(uuid, text, jsonb) to authenticated;

-- 6. The months each of a solar system's carriers asks for: { carrier: months }.
create or replace function public.pl_desk_rules(p_system uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pl_desk_ok(p_system) then
    raise exception 'not_allowed';
  end if;
  return coalesce((select jsonb_object_agg(c, public.pl_level_change_months(p_system, c))
                     from unnest((select writing_carriers from public.solar_systems where id = p_system)) c), '{}'::jsonb);
end;
$$;
revoke all on function public.pl_desk_rules(uuid) from public, anon;
grant execute on function public.pl_desk_rules(uuid) to authenticated;

-- Set one carrier's months (null goes back to 6). Returns every carrier's.
create or replace function public.pl_desk_set_rule(p_system uuid, p_carrier text, p_months integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  had integer;
begin
  select * into me from public.profiles where id = auth.uid();
  if not public.pl_desk_ok(p_system) then
    raise exception 'not_allowed';
  end if;
  select * into sys from public.solar_systems where id = p_system;
  if not (p_carrier = any(coalesce(sys.writing_carriers, '{}'))) then
    raise exception 'bad_carrier';
  end if;
  if p_months is not null and p_months not between 0 and 60 then
    raise exception 'bad_months';
  end if;
  had := public.pl_level_change_months(p_system, p_carrier);
  if p_months is null or p_months = 6 then
    delete from public.carrier_rules where solar_system_id = p_system and carrier = p_carrier;
  else
    insert into public.carrier_rules (solar_system_id, carrier, level_change_months, updated_at, updated_by)
    values (p_system, p_carrier, p_months, now(), me.id)
    on conflict (solar_system_id, carrier) do update set level_change_months = excluded.level_change_months, updated_at = now(), updated_by = me.id;
  end if;
  if had <> coalesce(p_months, 6) then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Contracting desk', sys.name, null,
            p_carrier || ': level changes after ' || coalesce(p_months, 6) || ' months contracted (was ' || had || ')', null);
  end if;
  return public.pl_desk_rules(p_system);
end;
$$;
revoke all on function public.pl_desk_set_rule(uuid, text, integer) from public, anon;
grant execute on function public.pl_desk_set_rule(uuid, text, integer) to authenticated;

-- 7. A level change request for an agent and carrier. Without "id": a new
--    one { requested_on, from_level, to_level, to_pct, requested_by, status,
--    note }. With "id": changes to that one (any of those, plus decided_on),
--    or { id, delete: true }. Approving puts the new level (and %) on the
--    carrier's terms.
create or replace function public.pl_desk_level_change(p_user uuid, p_carrier text, p_change jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  cur public.level_changes%rowtype;
  ch jsonb := coalesce(p_change, '{}'::jsonb);
  v_id uuid;
  v_req date;
  v_from text;
  v_to text;
  v_pct numeric(5,2);
  v_by text;
  v_status text;
  v_note text;
  v_decided date;
  v_ok_from date;
  raw text;
  words text;
  tidy constant text := '\s+';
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
  if ch ? 'id' then
    v_id := (ch->>'id')::uuid;
    select * into cur from public.level_changes where id = v_id and user_id = p_user and carrier = p_carrier for update;
    if not found then
      raise exception 'no_level_change';
    end if;
    if coalesce((ch->>'delete')::boolean, false) then
      delete from public.level_changes where id = v_id;
      insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
      values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user,
              p_carrier || ': level change request removed (' || coalesce(cur.from_level || ' → ', '') || cur.to_level || ')', null);
      return public.pl_desk_row(p_user);
    end if;
  end if;
  v_req := cur.requested_on; v_from := cur.from_level; v_to := cur.to_level; v_pct := cur.to_pct;
  v_by := cur.requested_by; v_status := coalesce(cur.status, 'requested'); v_note := cur.note; v_decided := cur.decided_on;
  if ch ? 'requested_on' or v_id is null then
    raw := nullif(btrim(coalesce(ch->>'requested_on', '')), '');
    if raw is null then
      v_req := current_date;
    elsif raw !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'bad_requested_on';
    else
      v_req := raw::date;
    end if;
    if v_req > current_date or v_req < date '1980-01-01' then
      raise exception 'bad_requested_on';
    end if;
  end if;
  if ch ? 'from_level' then
    v_from := nullif(btrim(regexp_replace(coalesce(ch->>'from_level', ''), tidy, ' ', 'g')), '');
  end if;
  if ch ? 'to_level' then
    v_to := nullif(btrim(regexp_replace(coalesce(ch->>'to_level', ''), tidy, ' ', 'g')), '');
  end if;
  if v_to is null then
    raise exception 'to_level_required';
  end if;
  if char_length(coalesce(v_from, '')) > 40 or char_length(v_to) > 40 then
    raise exception 'bad_level';
  end if;
  if ch ? 'to_pct' then
    raw := nullif(btrim(replace(coalesce(ch->>'to_pct', ''), '%', '')), '');
    if raw is null then
      v_pct := null;
    elsif raw !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or raw::numeric > 200 then
      raise exception 'bad_pct';
    else
      v_pct := raw::numeric;
    end if;
  end if;
  if ch ? 'requested_by' then
    v_by := nullif(btrim(regexp_replace(coalesce(ch->>'requested_by', ''), tidy, ' ', 'g')), '');
    if char_length(coalesce(v_by, '')) > 80 then
      raise exception 'bad_requested_by';
    end if;
  end if;
  if ch ? 'note' then
    v_note := nullif(btrim(regexp_replace(coalesce(ch->>'note', ''), tidy, ' ', 'g')), '');
    if char_length(coalesce(v_note, '')) > 500 then
      raise exception 'note_too_long';
    end if;
  end if;
  if ch ? 'status' then
    v_status := ch->>'status';
    if v_status is null or v_status not in ('requested', 'submitted', 'approved', 'declined', 'withdrawn') then
      raise exception 'bad_status';
    end if;
  end if;
  if ch ? 'decided_on' then
    raw := nullif(btrim(coalesce(ch->>'decided_on', '')), '');
    if raw is not null and raw !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'bad_decided_on';
    end if;
    v_decided := raw::date;
  end if;
  if v_status in ('approved', 'declined') then
    v_decided := coalesce(v_decided, current_date);
  else
    v_decided := null;
  end if;
  if v_decided is not null and (v_decided > current_date or v_decided < v_req) then
    raise exception 'bad_decided_on';
  end if;
  if v_id is null then
    insert into public.level_changes (user_id, carrier, requested_on, from_level, to_level, to_pct, requested_by, status, note, decided_on, created_by, updated_by)
    values (p_user, p_carrier, v_req, v_from, v_to, v_pct, v_by, v_status, v_note, v_decided, me.id, me.id);
  else
    update public.level_changes set requested_on = v_req, from_level = v_from, to_level = v_to, to_pct = v_pct, requested_by = v_by,
      status = v_status, note = v_note, decided_on = v_decided, updated_at = now(), updated_by = me.id
     where id = v_id;
  end if;
  -- Approved: the carrier's level (and %) is now the new one.
  if v_status = 'approved' and (v_id is null or cur.status is distinct from 'approved') then
    insert into public.carrier_terms (user_id, carrier, comp_pct, level, updated_at, updated_by)
    values (p_user, p_carrier, v_pct, v_to, now(), me.id)
    on conflict (user_id, carrier) do update set level = excluded.level, comp_pct = coalesce(excluded.comp_pct, public.carrier_terms.comp_pct),
      updated_at = now(), updated_by = me.id;
  end if;
  v_ok_from := public.pl_level_change_from(p_user, p_carrier);
  words := p_carrier || ': level change ' || coalesce(v_from || ' → ', 'to ') || v_to || coalesce(' (' || trim_scale(v_pct)::text || '%)', '');
  if v_id is null then
    words := words || ' requested ' || to_char(v_req, 'Mon FMDD, YYYY') || coalesce(' by ' || v_by, '')
      || case when v_ok_from is null then ', no contracted date on file'
              when v_req < v_ok_from then ', before they can have one (' || to_char(v_ok_from, 'Mon FMDD, YYYY') || ')'
              else '' end
      || case when v_status <> 'requested' then ', ' || v_status else '' end;
  elsif v_status is distinct from cur.status then
    words := words || ': ' || v_status;
  else
    words := words || ': updated';
  end if;
  insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
  values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user, words, v_note);
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_level_change(uuid, text, jsonb) from public, anon;
grant execute on function public.pl_desk_level_change(uuid, text, jsonb) to authenticated;
