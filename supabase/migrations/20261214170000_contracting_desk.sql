-- The Contracting desk: one place for a solar system's contracting team to
-- see every agent's licensing and carrier appointments and move them along.
-- For solar systems that contract on their own (solar_systems.contracting =
-- false: Elite Financial Services, Fides Insurance Group).
--
--   Who: super admins (every such solar system); in a solar system, its
--     Super Managers, and anyone a super admin turns the "Contracting desk"
--     tool on for (Manage Team → Edit). It's a person-by-person tool.
--   carrier_requests: where each carrier stands for an agent before the
--     writing number arrives (requested, pending, declined). A writing number
--     (profiles.carrier_writing_numbers) means appointed. Agents read their
--     own, so their Contracting tab shows it.
--   desk_notes: the team's own note on an agent (agents don't see it).
--   pl_desk_board / pl_desk_carrier / pl_desk_update: the desk's reads and
--     changes, each change in the activity log.
-- Safe to run again.

-- 1. Who has the desk (the app works it out the same way, lib/roles.js).
create or replace function public.pl_tool_on(p public.profiles, s public.solar_systems, t text) returns boolean
language sql stable set search_path = public as $$
  select case
    when p.id is null then false
    when p.role = 'super_admin' then true
    when t = 'quoter' and not coalesce(s.quoter, false) then false
    when t = 'desk' and coalesce(s.contracting, true) then false
    when jsonb_typeof(p.tools -> t) = 'boolean' then (p.tools ->> t)::boolean
    when t = 'desk' then p.role = 'super_manager'
    when t <> 'quoter' and p.activity_tools is not null then p.activity_tools
    when jsonb_typeof(s.tool_defaults -> t) = 'boolean' then (s.tool_defaults ->> t)::boolean
    when t = 'quoter' then true
    else coalesce(s.activity_tools_default, true)
  end;
$$;

-- The signed-in person can work a solar system's desk.
create or replace function public.pl_desk_ok(p_system uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select case when p.role = 'super_admin' then not coalesce(t.contracting, true)
                              else p.solar_system_id = p_system and public.pl_tool_on(p, s, 'desk') end
                     from public.profiles p
                     left join public.solar_systems s on s.id = p.solar_system_id
                     left join public.solar_systems t on t.id = p_system
                    where p.id = auth.uid()), false);
$$;
revoke all on function public.pl_desk_ok(uuid) from public, anon;
grant execute on function public.pl_desk_ok(uuid) to authenticated;

-- 2. Where each carrier stands, and the team's notes.
create table if not exists public.carrier_requests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  carrier text not null check (char_length(carrier) between 1 and 60),
  status text not null check (status in ('requested', 'pending', 'declined')),
  note text check (note is null or char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (user_id, carrier)
);
alter table public.carrier_requests enable row level security;
revoke all on table public.carrier_requests from anon;
revoke insert, update, delete on table public.carrier_requests from authenticated;
grant select on table public.carrier_requests to authenticated;
drop policy if exists "Agents read their own carrier requests" on public.carrier_requests;
create policy "Agents read their own carrier requests" on public.carrier_requests for select to authenticated using (user_id = auth.uid());

create table if not exists public.desk_notes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  note text not null check (char_length(note) <= 2000),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.desk_notes enable row level security;
revoke all on table public.desk_notes from anon, authenticated;

-- 3. One agent, as the desk sees them.
create or replace function public.pl_desk_row(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.display_name, 'email', p.email, 'role', p.role, 'joined', p.created_at,
    'manager', m.display_name, 'phone', c.phone, 'npn', p.npn,
    'numbers', coalesce(p.carrier_writing_numbers, '{}'::jsonb),
    'progress', coalesce(to_jsonb(lp) - 'user_id', '{}'::jsonb),
    'requests', coalesce((select jsonb_object_agg(r.carrier, jsonb_build_object('status', r.status, 'note', r.note, 'at', r.updated_at))
                            from public.carrier_requests r where r.user_id = p.id), '{}'::jsonb),
    'note', dn.note, 'note_at', dn.updated_at)
  from public.profiles p
  left join public.profiles m on m.id = p.manager_id
  left join public.person_contacts c on c.user_id = p.id
  left join public.licensing_progress lp on lp.user_id = p.id
  left join public.desk_notes dn on dn.user_id = p.id
  where p.id = p_user;
$$;
revoke all on function public.pl_desk_row(uuid) from public, anon, authenticated;

-- Everyone in a solar system (not super admins), for the desk.
create or replace function public.pl_desk_board(p_system uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pl_desk_ok(p_system) then
    raise exception 'not_allowed';
  end if;
  return coalesce((select jsonb_agg(public.pl_desk_row(p.id) order by lower(p.display_name))
                     from public.profiles p where p.solar_system_id = p_system and p.role <> 'super_admin'), '[]'::jsonb);
end;
$$;
revoke all on function public.pl_desk_board(uuid) from public, anon;
grant execute on function public.pl_desk_board(uuid) to authenticated;

-- 4. A carrier for an agent: 'requested', 'pending' or 'declined' (with an
--    optional note), 'appointed' (with the writing number), or 'none'.
--    Anything but appointed takes a writing number off.
create or replace function public.pl_desk_carrier(p_user uuid, p_carrier text, p_status text, p_number text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  v_number text := nullif(btrim(coalesce(p_number, '')), '');
  v_note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')), '');
  had text;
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
  if p_status is null or p_status not in ('none', 'requested', 'pending', 'declined', 'appointed') then
    raise exception 'bad_status';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'note_too_long';
  end if;
  had := who.carrier_writing_numbers ->> p_carrier;
  perform set_config('pl.trusted_profile_edit', 'on', true);
  if p_status = 'appointed' then
    if v_number is null then
      raise exception 'number_required';
    end if;
    update public.profiles set carrier_writing_numbers = coalesce(carrier_writing_numbers, '{}'::jsonb) || jsonb_build_object(p_carrier, v_number) where id = p_user;
    delete from public.carrier_requests where user_id = p_user and carrier = p_carrier;
  else
    if had is not null then
      update public.profiles set carrier_writing_numbers = carrier_writing_numbers - p_carrier where id = p_user;
    end if;
    if p_status = 'none' then
      delete from public.carrier_requests where user_id = p_user and carrier = p_carrier;
    else
      insert into public.carrier_requests (user_id, carrier, status, note, updated_at, updated_by)
      values (p_user, p_carrier, p_status, v_note, now(), me.id)
      on conflict (user_id, carrier) do update set status = excluded.status, note = excluded.note, updated_at = now(), updated_by = me.id;
    end if;
  end if;
  perform set_config('pl.trusted_profile_edit', '', true);
  insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
  values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user,
          p_carrier || ': ' || case p_status when 'appointed' then 'appointed (writing number on file)' when 'none' then 'cleared' else p_status end, v_note);
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_carrier(uuid, text, text, text, text) from public, anon;
grant execute on function public.pl_desk_carrier(uuid, text, text, text, text) to authenticated;

-- 5. The rest of an agent's contracting: { npn, profile_submitted_on, note }
--    (null clears).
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
  if array_length(words, 1) > 0 then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user, array_to_string(words, ', '), null);
  end if;
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_update(uuid, jsonb) from public, anon;
grant execute on function public.pl_desk_update(uuid, jsonb) to authenticated;

-- 6. Manage Team saves the Contracting desk switch with the other tools
--    (person by person; not for a whole solar system).
CREATE OR REPLACE FUNCTION "public"."pl_admin_save_person"("p_user" "uuid", "p_changes" "jsonb", "p_reason" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  me uuid := auth.uid();
  acting public.profiles%rowtype;
  cur public.profiles%rowtype;
  saved public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  ch jsonb := coalesce(p_changes, '{}'::jsonb);
  v_reason text := nullif(btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g')), '');
  v_name text;
  v_role text;
  v_mgr uuid;
  v_tier text;
  v_phone text;
  v_old_phone text;
  v_tools boolean;
  v_toolset jsonb;
  tool_words text[] := '{}';
  k text;
  val jsonb;
  ch_tools boolean := false;
  ch_toolset boolean := false;
  ch_role boolean := false;
  ch_mgr boolean := false;
  ch_tier boolean := false;
  ch_phone boolean := false;
  mgr_name text;
  role_label constant jsonb := '{"advisor":"Advisor","manager":"Manager","super_manager":"Super Manager","super_admin":"Super Admin"}';
  tool_label constant jsonb := '{"today":"Today","clients":"Clients","calendar":"Calendar","growth":"Growth","team":"Team views","quoter":"Quoter","desk":"Contracting desk"}';
begin
  if me is null then
    raise exception 'not_signed_in';
  end if;
  select * into acting from public.profiles where id = me;
  if not found or acting.role not in ('super_admin', 'super_manager') or not public.pl_admin_of(p_user) then
    raise exception 'not_allowed';
  end if;
  select * into cur from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no_profile';
  end if;
  select * into sys from public.solar_systems where id = cur.solar_system_id;

  if ch ? 'display_name' then
    v_name := btrim(regexp_replace(coalesce(ch->>'display_name', ''), '\s+', ' ', 'g'));
    if char_length(v_name) < 2 then
      raise exception 'name_required';
    end if;
    if char_length(v_name) > 80 then
      raise exception 'name_too_long';
    end if;
  end if;

  if ch ? 'role' then
    v_role := ch->>'role';
    if v_role is null or v_role not in ('advisor', 'manager', 'super_manager', 'super_admin') then
      raise exception 'bad_role';
    end if;
    ch_role := v_role is distinct from cur.role;
  end if;
  if ch ? 'manager_id' then
    v_mgr := nullif(ch->>'manager_id', '')::uuid;
    ch_mgr := v_mgr is distinct from cur.manager_id;
  end if;
  if ch ? 'hierarchy_tier' then
    v_tier := nullif(ch->>'hierarchy_tier', '');
    if v_tier is not null and v_tier not in ('UA', 'FA', 'SA', 'AD', 'FD', 'SFD', 'DFD', 'EFD', 'FVC', 'EVC') then
      raise exception 'bad_level';
    end if;
    ch_tier := v_tier is distinct from cur.hierarchy_tier;
  end if;
  -- The old single switch: true / false, or null for the solar system's default.
  if ch ? 'activity_tools' then
    if jsonb_typeof(ch->'activity_tools') not in ('boolean', 'null') then
      raise exception 'bad_activity_tools';
    end if;
    v_tools := (ch->>'activity_tools')::boolean;
    ch_tools := v_tools is distinct from cur.activity_tools;
    if ch_tools and acting.role <> 'super_admin' then
      raise exception 'not_allowed_tools';
    end if;
  end if;
  -- One switch per tool.
  if ch ? 'tools' then
    if jsonb_typeof(ch->'tools') <> 'object' then
      raise exception 'bad_tools';
    end if;
    v_toolset := coalesce(cur.tools, '{}'::jsonb);
    if exists (select 1 from jsonb_each(ch->'tools') e where not (tool_label ? e.key) or jsonb_typeof(e.value) not in ('boolean', 'null')) then
      raise exception 'bad_tools';
    end if;
    -- In the app's order, for the activity log.
    for k, val in select t, ch->'tools'->t from unnest(array['today', 'clients', 'calendar', 'growth', 'team', 'quoter', 'desk']) t where ch->'tools' ? t loop
      if k = 'quoter' and jsonb_typeof(val) = 'boolean' and not coalesce(sys.quoter, false) then
        raise exception 'tool_not_offered';
      end if;
      if k = 'desk' and jsonb_typeof(val) = 'boolean' and coalesce(sys.contracting, true) then
        raise exception 'tool_not_offered';
      end if;
      if (v_toolset -> k) is not distinct from (case when jsonb_typeof(val) = 'null' then null else val end) then
        continue;
      end if;
      tool_words := tool_words || ((tool_label ->> k) || case when jsonb_typeof(val) = 'null' then ' back to the default'
                                                               when val = 'true'::jsonb then ' on' else ' off' end);
      v_toolset := case when jsonb_typeof(val) = 'null' then v_toolset - k else v_toolset || jsonb_build_object(k, val) end;
    end loop;
    ch_toolset := v_toolset is distinct from coalesce(cur.tools, '{}'::jsonb);
    if ch_toolset and acting.role <> 'super_admin' then
      raise exception 'not_allowed_tools';
    end if;
  end if;
  if ch ? 'phone' then
    v_phone := public.pl_clean_phone(ch->>'phone');
    select phone into v_old_phone from public.person_contacts where user_id = p_user;
    ch_phone := v_phone is distinct from v_old_phone;
  end if;

  -- Super Managers: not their own role, upline or level, and only between
  -- Advisor and Manager.
  if acting.role = 'super_manager' then
    if p_user = me and (ch_role or ch_mgr or ch_tier) then
      raise exception 'not_allowed';
    end if;
    if ch_role and not (cur.role in ('advisor', 'manager') and v_role in ('advisor', 'manager')) then
      raise exception 'not_allowed_role';
    end if;
  end if;
  if ch_role and cur.role = 'super_admin'
     and (select count(*) from public.profiles where role = 'super_admin') <= 1 then
    raise exception 'last_admin';
  end if;
  if ch_mgr and v_mgr is not null then
    if v_mgr = p_user
       or not exists (select 1 from public.profiles m where m.id = v_mgr
                      and m.solar_system_id is not distinct from cur.solar_system_id) then
      raise exception 'bad_upline';
    end if;
    if exists (
      with recursive below(id, depth) as (
        select p.id, 1 from public.profiles p where p.manager_id = p_user
        union all
        select p.id, b.depth + 1 from public.profiles p join below b on p.manager_id = b.id where b.depth < 60
      )
      select 1 from below where id = v_mgr
    ) then
      raise exception 'upline_loop';
    end if;
  end if;

  if (ch_role or ch_mgr or ch_tier) and v_reason is null then
    raise exception 'reason_required';
  end if;
  if char_length(coalesce(v_reason, '')) > 500 then
    raise exception 'reason_too_long';
  end if;

  -- Checked above, so the guard on profiles lets this one update through
  -- (as it does for Your account).
  perform set_config('pl.trusted_profile_edit', 'on', true);
  update public.profiles set
    display_name = coalesce(v_name, display_name),
    role = case when ch_role then v_role else role end,
    manager_id = case when ch_mgr then v_mgr else manager_id end,
    hierarchy_tier = case when ch_tier then v_tier else hierarchy_tier end,
    activity_tools = case when ch_tools then v_tools else activity_tools end,
    tools = case when ch_toolset then v_toolset else tools end
  where id = p_user
  returning * into saved;
  perform set_config('pl.trusted_profile_edit', '', true);

  if ch_phone then
    insert into public.person_contacts (user_id, phone, updated_at, updated_by)
    values (p_user, v_phone, now(), me)
    on conflict (user_id) do update set phone = excluded.phone, updated_at = now(), updated_by = me;
  end if;

  -- A new name shows on the appointments they present or train on, too.
  if saved.display_name is distinct from cur.display_name then
    update public.appointments set presenter = saved.display_name where presenter_id = p_user and presenter is distinct from saved.display_name;
    update public.appointments set trainee = saved.display_name where trainee_id = p_user and trainee is distinct from saved.display_name;
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me, acting.display_name, 'Changed name', saved.display_name, p_user, cur.display_name || ' → ' || saved.display_name, v_reason);
  end if;
  if ch_phone then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me, acting.display_name, 'Changed phone', saved.display_name, p_user,
            case when v_old_phone is null then 'added' when v_phone is null then 'removed' else 'changed' end, v_reason);
  end if;
  if ch_role then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me, acting.display_name, 'Changed role', saved.display_name, p_user,
            coalesce(role_label->>cur.role, cur.role) || ' → ' || coalesce(role_label->>v_role, v_role), v_reason);
  end if;
  if ch_mgr then
    select display_name into mgr_name from public.profiles where id = v_mgr;
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me, acting.display_name, 'Changed reports-to', saved.display_name, p_user,
            'now reports to ' || coalesce(mgr_name, 'nobody'), v_reason);
  end if;
  if ch_tier then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me, acting.display_name, 'Changed comp level', saved.display_name, p_user,
            coalesce(cur.hierarchy_tier, 'none') || ' → ' || coalesce(v_tier, 'none'), v_reason);
  end if;
  if ch_tools then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me, acting.display_name,
            case when v_tools then 'Turned on activity tools' when v_tools = false then 'Turned off activity tools' else 'Reset activity tools' end,
            saved.display_name, p_user, null, v_reason);
  end if;
  if ch_toolset then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me, acting.display_name, 'Changed tools', saved.display_name, p_user, array_to_string(tool_words, ', '), v_reason);
  end if;

  return to_jsonb(saved) || jsonb_build_object(
    'phone', (select phone from public.person_contacts where user_id = p_user));
end;
$$;

create or replace function public.pl_set_system_tools(p_system uuid, p_tools jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  acting public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  v_new jsonb;
  words text[] := '{}';
  k text;
  val jsonb;
  tool_label constant jsonb := '{"today":"Today","clients":"Clients","calendar":"Calendar","growth":"Growth","team":"Team views","quoter":"Quoter","desk":"Contracting desk"}';
begin
  select * into acting from public.profiles where id = auth.uid();
  if not found or acting.role <> 'super_admin' then
    raise exception 'not_allowed';
  end if;
  select * into sys from public.solar_systems where id = p_system for update;
  if not found then
    raise exception 'no_system';
  end if;
  if jsonb_typeof(p_tools) is distinct from 'object' then
    raise exception 'bad_tools';
  end if;
  v_new := coalesce(sys.tool_defaults, '{}'::jsonb);
  -- The Contracting desk is set person by person, not for a whole solar system.
  if exists (select 1 from jsonb_each(p_tools) e where not (tool_label ? e.key) or e.key = 'desk' or jsonb_typeof(e.value) <> 'boolean') then
    raise exception 'bad_tools';
  end if;
  for k, val in select t, p_tools->t from unnest(array['today', 'clients', 'calendar', 'growth', 'team', 'quoter']) t where p_tools ? t loop
    if k = 'quoter' and not sys.quoter then
      raise exception 'tool_not_offered';
    end if;
    -- Compared with what everyone has now (a tool not set yet: the Quoter
    -- on, the rest the old default).
    if coalesce(v_new -> k, case when k = 'quoter' then 'true'::jsonb else to_jsonb(coalesce(sys.activity_tools_default, true)) end) is distinct from val then
      words := words || ((tool_label ->> k) || case when val = 'true'::jsonb then ' on' else ' off' end);
      v_new := v_new || jsonb_build_object(k, val);
    end if;
  end loop;
  if v_new is distinct from sys.tool_defaults then
    update public.solar_systems set tool_defaults = v_new where id = p_system;
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (acting.id, acting.display_name, 'Changed tools for a solar system', sys.name, null, array_to_string(words, ', '), null);
  end if;
  return jsonb_build_object('id', sys.id, 'tool_defaults', v_new, 'quoter', sys.quoter);
end;
$$;
