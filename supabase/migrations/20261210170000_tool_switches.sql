-- Tool switches: Manage Team's single "Activity tools" switch becomes a
-- switch for each tool, for each person and for each solar system.
--
--   Tools:  today     Today (pace, Team wins, challenges, badges)
--           clients   Clients (prospects, appointments, follow-ups)
--           calendar  Calendar (Google Calendar and Zoom, presenting hours)
--           growth    Growth (milestones, Business Plan, paycheck, licensing)
--           team      Team views (Overview, Prospecting, Pace, Production, Org Chart)
--           quoter    The Quoter, offered only where solar_systems.quoter
--                     (Elite Financial Services)
--
--   solar_systems.tool_defaults: each solar system's on / off for each tool.
--   profiles.tools: a person's own on / off for a tool. A tool that isn't in
--     it follows their solar system.
--   Super admins always have everything. Only super admins change either.
--
-- The old switches carry over: each solar system's activity_tools_default
-- and each person's activity_tools become the same value for all five
-- activity tools. (Those two columns stay, unused, so an older copy of the
-- app still opens.) Safe to run again.

-- 1. The columns.
alter table public.profiles add column if not exists tools jsonb not null default '{}'::jsonb;
alter table public.solar_systems add column if not exists tool_defaults jsonb not null default '{}'::jsonb;
alter table public.solar_systems add column if not exists quoter boolean not null default false;
do $$ begin
  alter table public.profiles add constraint profiles_tools_object check (jsonb_typeof(tools) = 'object');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.solar_systems add constraint solar_systems_tool_defaults_object check (jsonb_typeof(tool_defaults) = 'object');
exception when duplicate_object then null; end $$;

-- 2. The Quoter is Elite Financial Services' (on for its people unless a
--    super admin turns it off).
update public.solar_systems set quoter = true where short_name = 'EFS' and not quoter;

-- 3. Carry the old switches over (once: only where nothing's set per tool yet).
update public.solar_systems s
   set tool_defaults = (select jsonb_object_agg(k, s.activity_tools_default)
                          from unnest(array['today', 'clients', 'calendar', 'growth', 'team']) k) || s.tool_defaults
 where not (s.tool_defaults ?| array['today', 'clients', 'calendar', 'growth', 'team']);
update public.profiles p
   set tools = (select jsonb_object_agg(k, p.activity_tools)
                  from unnest(array['today', 'clients', 'calendar', 'growth', 'team']) k) || p.tools
 where p.activity_tools is not null
   and not (p.tools ?| array['today', 'clients', 'calendar', 'growth', 'team']);

-- 4. Whether a tool is on for someone (the app works it out the same way,
--    lib/roles.js toolOn): super admins always; the Quoter only where it's
--    offered; then their own setting; then their solar system's; then the
--    old switches; the Quoter on, the rest on.
create or replace function public.pl_tool_on(p public.profiles, s public.solar_systems, t text) returns boolean
language sql stable set search_path = public as $$
  select case
    when p.id is null then false
    when p.role = 'super_admin' then true
    when t = 'quoter' and not coalesce(s.quoter, false) then false
    when jsonb_typeof(p.tools -> t) = 'boolean' then (p.tools ->> t)::boolean
    when t <> 'quoter' and p.activity_tools is not null then p.activity_tools
    when jsonb_typeof(s.tool_defaults -> t) = 'boolean' then (s.tool_defaults ->> t)::boolean
    when t = 'quoter' then true
    else coalesce(s.activity_tools_default, true)
  end;
$$;

-- The signed-in person.
create or replace function public.pl_my_tool(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.pl_tool_on(p, s, t)
                     from public.profiles p left join public.solar_systems s on s.id = p.solar_system_id
                    where p.id = auth.uid()), false);
$$;
revoke all on function public.pl_my_tool(text) from public, anon;
grant execute on function public.pl_my_tool(text) to authenticated;

-- 5. Only super admins change anyone's tools (not Super Managers, not yourself).
CREATE OR REPLACE FUNCTION "public"."protect_profile_fields"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
declare
  acting public.profiles%rowtype;
begin
  -- Server-side work (sign-up, account deletion, service role), and the
  -- app's own trusted functions (your name, the header switch).
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;
  if coalesce(current_setting('pl.trusted_profile_edit', true), '') = 'on' then
    return new;
  end if;
  select * into acting from public.profiles where id = auth.uid();

  if acting.role = 'super_admin' then
    return new;
  end if;

  if acting.role = 'super_manager' and old.id <> acting.id then
    if new.solar_system_id is distinct from old.solar_system_id
       or new.viewing_system_id is distinct from old.viewing_system_id then
      raise exception 'Only super admins can move people between solar systems.';
    end if;
    if new.role is distinct from old.role
       and not (old.role in ('advisor', 'manager') and new.role in ('advisor', 'manager')) then
      raise exception 'Only super admins can make someone a Super Manager or super admin.';
    end if;
    if new.activity_tools is distinct from old.activity_tools or new.tools is distinct from old.tools then
      raise exception 'Only super admins can turn tools on or off.';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role
     or new.manager_id is distinct from old.manager_id
     or new.display_name is distinct from old.display_name
     or new.email is distinct from old.email
     or new.hierarchy_tier is distinct from old.hierarchy_tier
     or new.solar_system_id is distinct from old.solar_system_id
     or new.viewing_system_id is distinct from old.viewing_system_id
     or new.activity_tools is distinct from old.activity_tools
     or new.tools is distinct from old.tools then
    raise exception 'Not authorized to change this field';
  end if;
  return new;
end;
$$;

-- 6. Manage Team → Edit saves someone's tools with everything else, in the
--    activity log. changes.tools: { tool: true | false | null }, null for
--    back to their solar system's setting. (activity_tools still works, for
--    an older copy of the app.)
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
  tool_label constant jsonb := '{"today":"Today","clients":"Clients","calendar":"Calendar","growth":"Growth","team":"Team views","quoter":"Quoter"}';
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
    for k, val in select t, ch->'tools'->t from unnest(array['today', 'clients', 'calendar', 'growth', 'team', 'quoter']) t where ch->'tools' ? t loop
      if k = 'quoter' and jsonb_typeof(val) = 'boolean' and not coalesce(sys.quoter, false) then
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

-- 7. A solar system's tools, for everyone in it without their own setting
--    (super admins only, from Manage Team). p_tools: { tool: true | false }.
create or replace function public.pl_set_system_tools(p_system uuid, p_tools jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  acting public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  v_new jsonb;
  words text[] := '{}';
  k text;
  val jsonb;
  tool_label constant jsonb := '{"today":"Today","clients":"Clients","calendar":"Calendar","growth":"Growth","team":"Team views","quoter":"Quoter"}';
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
  if exists (select 1 from jsonb_each(p_tools) e where not (tool_label ? e.key) or jsonb_typeof(e.value) <> 'boolean') then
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
revoke all on function public.pl_set_system_tools(uuid, jsonb) from public, anon;
grant execute on function public.pl_set_system_tools(uuid, jsonb) to authenticated;

-- 8. Push notifications for Team wins, high-fives, challenges and badges go
--    to the people with Today on (where those show).
create or replace function public.pl_system_people(p_system uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.id), '{}')
    from public.profiles p left join public.solar_systems s on s.id = p.solar_system_id
   where coalesce(p.solar_system_id, public.pl_big_system()) = coalesce(p_system, public.pl_big_system())
     and public.pl_tool_on(p, s, 'today');
$$;
