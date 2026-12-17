-- Each agent's own carriers. Most agents in a solar system with its own
-- carriers (Fides' 16) are contracted with only some of them, so the
-- contracting team picks which ones each agent has, the way SureLC lets
-- them deselect carriers.
--
--   profiles.carrier_list: the carriers this person has, in their solar
--     system's order. null means all of their solar system's carriers.
--     Only the Contracting desk (pl_desk_set_carriers) and super admins
--     change it; agents read their own like the rest of their profile.
--   pl_desk_set_carriers: the desk sets one agent's carriers, and if asked,
--     the same for everyone under them in the same solar system. Every
--     change goes in the activity log.
--   pl_desk_row: now with carriers and manager_id.
-- Safe to run again.

-- 1. The list.
alter table public.profiles add column if not exists carrier_list text[];
alter table public.profiles drop constraint if exists profiles_carrier_list_size;
alter table public.profiles add constraint profiles_carrier_list_size check (carrier_list is null or cardinality(carrier_list) <= 60);

-- 2. Only the desk (and super admins) change it.
create or replace function public.pl_guard_carrier_list() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.carrier_list is not distinct from old.carrier_list then
    return new;
  end if;
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return new;
  end if;
  if coalesce(current_setting('pl.trusted_profile_edit', true), '') = 'on' then
    return new;
  end if;
  if exists (select 1 from public.profiles where id = auth.uid() and role = 'super_admin') then
    return new;
  end if;
  raise exception 'Only the Contracting desk can change which carriers someone has.';
end;
$$;
drop trigger if exists pl_guard_carrier_list on public.profiles;
create trigger pl_guard_carrier_list before update of carrier_list on public.profiles
  for each row execute function public.pl_guard_carrier_list();

-- 3. One agent, as the desk sees them (now with carriers and manager_id).
create or replace function public.pl_desk_row(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.display_name, 'email', p.email, 'role', p.role, 'joined', p.created_at,
    'manager', m.display_name, 'manager_id', p.manager_id, 'phone', c.phone, 'npn', p.npn,
    'corp_name', ab.corp_name, 'ein', ab.ein,
    'carriers', to_jsonb(p.carrier_list),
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

-- 4. The desk sets an agent's carriers. p_carriers: some of their solar
--    system's carriers (null, or all of them, means all). p_downline: the
--    same for everyone under them in their solar system. Returns their
--    desk row, plus also_set: how many people under them changed.
create or replace function public.pl_desk_set_carriers(p_user uuid, p_carriers text[], p_downline boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  sys public.solar_systems%rowtype;
  all_c text[];
  v_list text[];
  v_words text;
  n integer := 0;
  r record;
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
  all_c := coalesce(sys.writing_carriers, '{}');
  if cardinality(all_c) = 0 then
    raise exception 'not_offered';
  end if;
  if p_carriers is not null then
    if exists (select 1 from unnest(p_carriers) x where x is null or not (x = any(all_c))) then
      raise exception 'bad_carrier';
    end if;
    select coalesce(array_agg(u.c order by u.i), '{}') into v_list
      from unnest(all_c) with ordinality as u(c, i) where u.c = any(p_carriers);
    if cardinality(v_list) = 0 then
      raise exception 'no_carriers';
    end if;
    if cardinality(v_list) = cardinality(all_c) then
      v_list := null;
    end if;
  end if;
  v_words := case when v_list is null then 'carriers: all ' || cardinality(all_c)
                  else 'carriers (' || cardinality(v_list) || ' of ' || cardinality(all_c) || '): ' || array_to_string(v_list, ', ') end;
  perform set_config('pl.trusted_profile_edit', 'on', true);
  for r in
    with recursive tree as (
      select p_user as id
      union
      select p.id from public.profiles p join tree t on p.manager_id = t.id
       where p_downline and p.solar_system_id = who.solar_system_id and p.role <> 'super_admin'
    )
    select p.id, p.display_name, p.carrier_list from tree t join public.profiles p on p.id = t.id
  loop
    if r.carrier_list is distinct from v_list then
      update public.profiles set carrier_list = v_list where id = r.id;
      insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
      values (me.id, me.display_name, 'Contracting desk', r.display_name, r.id,
              v_words || case when r.id <> p_user then ' (set for everyone under ' || who.display_name || ')' else '' end, null);
      if r.id <> p_user then
        n := n + 1;
      end if;
    end if;
  end loop;
  perform set_config('pl.trusted_profile_edit', '', true);
  return public.pl_desk_row(p_user) || jsonb_build_object('also_set', n);
end;
$$;
revoke all on function public.pl_desk_set_carriers(uuid, text[], boolean) from public, anon;
grant execute on function public.pl_desk_set_carriers(uuid, text[], boolean) to authenticated;
