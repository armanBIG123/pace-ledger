-- Group Leaders and their promotion guidelines and comp schedules (Growth).
-- Fides' groups each set their own career path and pay:
--   group_leaders: a leader a super admin, or a Super Manager of their solar
--     system, has named a Group Leader, with their group's name. Everyone
--     under them (down the upline chain) is in their group; the nearest
--     Group Leader above someone wins.
--   growth_guides: one per Group Leader, plus one default per solar system
--     (for people in no group): an intro, an optional link to their own
--     document, the levels (name, commission %, what it takes) and a comp
--     schedule (carrier by level, a % in each cell).
--   pl_my_guide: the guide the signed-in person sees in Growth.
--   pl_guide_for / pl_save_guide: Group Leaders read and edit their own;
--     super admins and Super Managers any in their solar system.
--   pl_group_leaders / pl_set_group_leader: name or remove Group Leaders.
-- Nothing here is read straight from the tables. Every change is logged.
-- Safe to run again.

-- 1. Group Leaders.
create table if not exists public.group_leaders (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  group_name text not null check (char_length(group_name) between 2 and 60),
  appointed_by uuid,
  appointed_at timestamptz not null default now()
);
alter table public.group_leaders enable row level security;
revoke all on table public.group_leaders from anon, authenticated;

-- 2. Guides.
create table if not exists public.growth_guides (
  id uuid primary key default gen_random_uuid(),
  leader_id uuid unique references public.group_leaders(user_id) on delete cascade,
  solar_system_id uuid unique references public.solar_systems(id) on delete cascade,
  intro text check (intro is null or char_length(intro) <= 4000),
  link text check (link is null or (char_length(link) <= 500 and link ~* '^https://')),
  levels jsonb not null default '[]'::jsonb check (jsonb_typeof(levels) = 'array'),
  comp jsonb not null default '[]'::jsonb check (jsonb_typeof(comp) = 'array'),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  check (num_nonnulls(leader_id, solar_system_id) = 1)
);
alter table public.growth_guides enable row level security;
revoke all on table public.growth_guides from anon, authenticated;

-- 3. Who can name Group Leaders and edit any guide in a solar system: super
--    admins, and that solar system's Super Managers.
create or replace function public.pl_guide_admin_ok(p_system uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.role = 'super_admin' or (p.role = 'super_manager' and p.solar_system_id = p_system)
                     from public.profiles p where p.id = auth.uid()), false);
$$;
revoke all on function public.pl_guide_admin_ok(uuid) from public, anon, authenticated;

-- A guide as the app reads it.
create or replace function public.pl_guide_json(g public.growth_guides) returns jsonb
language sql stable set search_path = public as $$
  select case when g.id is null then null else jsonb_build_object('intro', g.intro, 'link', g.link, 'levels', g.levels, 'comp', g.comp, 'updated_at', g.updated_at) end;
$$;
revoke all on function public.pl_guide_json(public.growth_guides) from public, anon, authenticated;

-- The Group Leader someone is under (themselves included): the nearest one
-- up the chain, in the same solar system.
create or replace function public.pl_group_of(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  with recursive up(id, sys, depth) as (
    select p.id, p.solar_system_id, 0 from public.profiles p where p.id = p_user
    union all
    select m.id, m.solar_system_id, u.depth + 1
      from up u join public.profiles c on c.id = u.id join public.profiles m on m.id = c.manager_id
     where u.depth < 60
  )
  select u.id from up u join public.group_leaders g on g.user_id = u.id
   where u.sys is not distinct from (select solar_system_id from public.profiles where id = p_user)
   order by u.depth limit 1;
$$;
revoke all on function public.pl_group_of(uuid) from public, anon, authenticated;

-- 4. What the signed-in person sees in Growth:
--    { kind: 'group' | 'default', leader_id, leader_name, group_name, guide, can_edit }.
create or replace function public.pl_my_guide() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  lead uuid;
  g public.growth_guides%rowtype;
begin
  select * into me from public.profiles where id = auth.uid();
  if not found then
    raise exception 'no_profile';
  end if;
  lead := public.pl_group_of(me.id);
  if lead is not null then
    select * into g from public.growth_guides where leader_id = lead;
    return jsonb_build_object('kind', 'group', 'leader_id', lead,
      'leader_name', (select display_name from public.profiles where id = lead),
      'group_name', (select group_name from public.group_leaders where user_id = lead),
      'guide', public.pl_guide_json(g),
      'can_edit', lead = me.id or public.pl_guide_admin_ok(me.solar_system_id));
  end if;
  select * into g from public.growth_guides where solar_system_id = me.solar_system_id;
  return jsonb_build_object('kind', 'default', 'leader_id', null, 'leader_name', null,
    'group_name', (select name from public.solar_systems where id = me.solar_system_id),
    'guide', public.pl_guide_json(g),
    'can_edit', public.pl_guide_admin_ok(me.solar_system_id));
end;
$$;
revoke all on function public.pl_my_guide() from public, anon;
grant execute on function public.pl_my_guide() to authenticated;

-- 5. Group Leaders in a solar system (for super admins and its Super
--    Managers): [{ user_id, name, group_name, has_guide, members }].
create or replace function public.pl_group_leaders(p_system uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pl_guide_admin_ok(p_system) then
    raise exception 'not_allowed';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'name', p.display_name, 'group_name', g.group_name,
                                                        'has_guide', exists (select 1 from public.growth_guides x where x.leader_id = g.user_id),
                                                        'members', (select count(*) from public.profiles q where q.solar_system_id = p_system and q.id <> g.user_id and public.pl_group_of(q.id) = g.user_id))
                                      order by lower(g.group_name))
                     from public.group_leaders g join public.profiles p on p.id = g.user_id
                    where p.solar_system_id = p_system), '[]'::jsonb);
end;
$$;
revoke all on function public.pl_group_leaders(uuid) from public, anon;
grant execute on function public.pl_group_leaders(uuid) to authenticated;

-- Name someone a Group Leader (with their group's name), rename the group,
-- or (name null) take it away, along with their guide.
create or replace function public.pl_set_group_leader(p_user uuid, p_group_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  v_name text := nullif(btrim(regexp_replace(coalesce(p_group_name, ''), '\s+', ' ', 'g')), '');
  had text;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into who from public.profiles where id = p_user;
  if not found then
    raise exception 'no_profile';
  end if;
  if not public.pl_guide_admin_ok(who.solar_system_id) then
    raise exception 'not_allowed';
  end if;
  if v_name is not null and char_length(v_name) not between 2 and 60 then
    raise exception 'bad_group_name';
  end if;
  select group_name into had from public.group_leaders where user_id = p_user;
  if v_name is null then
    delete from public.group_leaders where user_id = p_user;
  else
    insert into public.group_leaders (user_id, group_name, appointed_by) values (p_user, v_name, me.id)
    on conflict (user_id) do update set group_name = excluded.group_name;
  end if;
  if v_name is distinct from had then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Group Leader', who.display_name, p_user,
            case when v_name is null then 'no longer a Group Leader (' || had || ')'
                 when had is null then 'named Group Leader of ' || v_name
                 else 'group renamed ' || had || ' → ' || v_name end, null);
  end if;
  return public.pl_group_leaders(who.solar_system_id);
end;
$$;
revoke all on function public.pl_set_group_leader(uuid, text) from public, anon;
grant execute on function public.pl_set_group_leader(uuid, text) to authenticated;

-- 6. One guide, for its editors: a Group Leader's (p_leader) or a solar
--    system's default (p_system). { guide, group_name }.
create or replace function public.pl_guide_for(p_leader uuid, p_system uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g public.growth_guides%rowtype;
  sys uuid;
begin
  if (p_leader is null) = (p_system is null) then
    raise exception 'bad_guide';
  end if;
  if p_leader is not null then
    select p.solar_system_id into sys from public.profiles p join public.group_leaders l on l.user_id = p.id where p.id = p_leader;
    if not found then
      raise exception 'not_a_group_leader';
    end if;
    if not (p_leader = auth.uid() or public.pl_guide_admin_ok(sys)) then
      raise exception 'not_allowed';
    end if;
    select * into g from public.growth_guides where leader_id = p_leader;
    return jsonb_build_object('guide', public.pl_guide_json(g), 'group_name', (select group_name from public.group_leaders where user_id = p_leader));
  end if;
  if not public.pl_guide_admin_ok(p_system) then
    raise exception 'not_allowed';
  end if;
  select * into g from public.growth_guides where solar_system_id = p_system;
  return jsonb_build_object('guide', public.pl_guide_json(g), 'group_name', (select name from public.solar_systems where id = p_system));
end;
$$;
revoke all on function public.pl_guide_for(uuid, uuid) from public, anon;
grant execute on function public.pl_guide_for(uuid, uuid) to authenticated;

-- 7. Save a guide: { intro, link, levels: [{ name, pct, requirements }],
--    comp: [{ carrier, pcts: [one per level, null for blank] }] }.
create or replace function public.pl_save_guide(p_leader uuid, p_system uuid, p_guide jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  sys uuid;
  ch jsonb := coalesce(p_guide, '{}'::jsonb);
  v_intro text := nullif(btrim(coalesce(ch->>'intro', '')), '');
  v_link text := nullif(btrim(coalesce(ch->>'link', '')), '');
  v_levels jsonb := '[]'::jsonb;
  v_comp jsonb := '[]'::jsonb;
  lv jsonb;
  row_ jsonb;
  cell jsonb;
  pcts jsonb;
  v_name text;
  v_req text;
  v_carrier text;
  raw text;
  n int;
  who text;
begin
  select * into me from public.profiles where id = auth.uid();
  if (p_leader is null) = (p_system is null) then
    raise exception 'bad_guide';
  end if;
  if p_leader is not null then
    select p.solar_system_id into sys from public.profiles p join public.group_leaders l on l.user_id = p.id where p.id = p_leader;
    if not found then
      raise exception 'not_a_group_leader';
    end if;
    if not (p_leader = me.id or public.pl_guide_admin_ok(sys)) then
      raise exception 'not_allowed';
    end if;
    who := (select group_name from public.group_leaders where user_id = p_leader);
  else
    if not public.pl_guide_admin_ok(p_system) then
      raise exception 'not_allowed';
    end if;
    who := (select name from public.solar_systems where id = p_system) || ' (default)';
  end if;
  if char_length(coalesce(v_intro, '')) > 4000 then
    raise exception 'intro_too_long';
  end if;
  if v_link is not null and (char_length(v_link) > 500 or v_link !~* '^https://[^\s/]+\.[^\s]+$') then
    raise exception 'bad_link';
  end if;
  -- Levels.
  if jsonb_typeof(ch->'levels') = 'array' then
    if jsonb_array_length(ch->'levels') > 20 then
      raise exception 'too_many_levels';
    end if;
    for lv in select * from jsonb_array_elements(ch->'levels') loop
      v_name := nullif(btrim(regexp_replace(coalesce(lv->>'name', ''), '\s+', ' ', 'g')), '');
      v_req := nullif(btrim(coalesce(lv->>'requirements', '')), '');
      if v_name is null then
        raise exception 'level_name_required';
      end if;
      if char_length(v_name) > 60 then
        raise exception 'bad_level_name';
      end if;
      if char_length(coalesce(v_req, '')) > 1000 then
        raise exception 'requirements_too_long';
      end if;
      raw := nullif(btrim(replace(coalesce(lv->>'pct', ''), '%', '')), '');
      if raw is not null and (raw !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or raw::numeric > 200) then
        raise exception 'bad_pct';
      end if;
      v_levels := v_levels || jsonb_build_array(jsonb_build_object('name', v_name, 'pct', case when raw is null then null else trim_scale(raw::numeric) end, 'requirements', v_req));
    end loop;
  end if;
  n := jsonb_array_length(v_levels);
  -- The comp schedule: a row per carrier, a % per level.
  if jsonb_typeof(ch->'comp') = 'array' then
    if jsonb_array_length(ch->'comp') > 40 then
      raise exception 'too_many_carriers';
    end if;
    for row_ in select * from jsonb_array_elements(ch->'comp') loop
      v_carrier := nullif(btrim(regexp_replace(coalesce(row_->>'carrier', ''), '\s+', ' ', 'g')), '');
      if v_carrier is null then
        raise exception 'carrier_required';
      end if;
      if char_length(v_carrier) > 60 then
        raise exception 'bad_carrier_name';
      end if;
      pcts := '[]'::jsonb;
      for i in 0 .. n - 1 loop
        cell := case when jsonb_typeof(row_->'pcts') = 'array' then row_->'pcts'->i else null end;
        raw := nullif(btrim(replace(coalesce(cell #>> '{}', ''), '%', '')), '');
        if raw is not null and (raw !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or raw::numeric > 200) then
          raise exception 'bad_pct';
        end if;
        pcts := pcts || jsonb_build_array(case when raw is null then null else trim_scale(raw::numeric) end);
      end loop;
      v_comp := v_comp || jsonb_build_array(jsonb_build_object('carrier', v_carrier, 'pcts', pcts));
    end loop;
  end if;
  if p_leader is not null then
    insert into public.growth_guides (leader_id, intro, link, levels, comp, updated_at, updated_by)
    values (p_leader, v_intro, v_link, v_levels, v_comp, now(), me.id)
    on conflict (leader_id) do update set intro = excluded.intro, link = excluded.link, levels = excluded.levels, comp = excluded.comp, updated_at = now(), updated_by = me.id;
  else
    insert into public.growth_guides (solar_system_id, intro, link, levels, comp, updated_at, updated_by)
    values (p_system, v_intro, v_link, v_levels, v_comp, now(), me.id)
    on conflict (solar_system_id) do update set intro = excluded.intro, link = excluded.link, levels = excluded.levels, comp = excluded.comp, updated_at = now(), updated_by = me.id;
  end if;
  insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
  values (me.id, me.display_name, 'Promotion guidelines', who, p_leader,
          n || ' level' || case when n = 1 then '' else 's' end || ', ' || jsonb_array_length(v_comp) || ' carrier' || case when jsonb_array_length(v_comp) = 1 then '' else 's' end || ' in the comp schedule', null);
  return public.pl_guide_for(p_leader, p_system);
end;
$$;
revoke all on function public.pl_save_guide(uuid, uuid, jsonb) from public, anon;
grant execute on function public.pl_save_guide(uuid, uuid, jsonb) to authenticated;
