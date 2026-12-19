-- New agent intake and My team's contracting (Fides).
--
-- New agent intake: when a leader invites someone, they can pick the
-- carriers to request and leave a note for the contracting team (coming
-- from another IMO, a release needed, direct to a group). When the person
-- signs up, that lands on the Contracting desk as "New from a leader",
-- and the carriers become their carriers (profiles.carrier_list), so it
-- replaces the "new agent coming" emails.
--   recruit_invites.intake_carriers / intake_note: what the leader picked.
--   agent_intake: one per new agent; seen_at once the desk taps "Got it".
--   pl_desk_row: now with intake.
--   pl_desk_intake_seen: the desk marks it seen.
--
-- My team's contracting: pl_team_contracting gives a leader everyone under
-- them (a Super Manager or super admin: their whole solar system), carrier
-- by carrier, without the desk's %, levels, office status or notes.
-- Safe to run again.

-- 1. What the leader picks on the invite.
alter table public.recruit_invites add column if not exists intake_carriers text[];
alter table public.recruit_invites add column if not exists intake_note text;
alter table public.recruit_invites drop constraint if exists recruit_invites_intake_size;
alter table public.recruit_invites add constraint recruit_invites_intake_size
  check ((intake_carriers is null or cardinality(intake_carriers) <= 60) and (intake_note is null or char_length(intake_note) <= 500));

-- 2. On the desk.
create table if not exists public.agent_intake (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  carriers text[],
  note text check (note is null or char_length(note) <= 500),
  requested_by uuid,
  requested_by_name text,
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  seen_by uuid,
  seen_by_name text
);
alter table public.agent_intake enable row level security;
revoke all on table public.agent_intake from anon, authenticated;
grant select on table public.agent_intake to authenticated;
drop policy if exists "agent_intake: desk and the leader" on public.agent_intake;
create policy "agent_intake: desk and the leader" on public.agent_intake for select to authenticated
  using (requested_by = auth.uid() or public.pl_desk_ok((select solar_system_id from public.profiles where id = user_id)));

-- When the invite is used: the intake goes to the desk, and the carriers
-- (only their solar system's; all of them means all) become theirs.
create or replace function public.pl_invite_intake() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  who public.profiles%rowtype;
  all_c text[];
  v_list text[];
  v_note text;
begin
  if new.used_by is null or old.used_by is not null then
    return null;
  end if;
  v_note := nullif(btrim(coalesce(new.intake_note, '')), '');
  if coalesce(cardinality(new.intake_carriers), 0) = 0 and v_note is null then
    return null;
  end if;
  select * into who from public.profiles where id = new.used_by;
  if not found then
    return null;
  end if;
  select coalesce(writing_carriers, '{}') into all_c from public.solar_systems where id = who.solar_system_id;
  if coalesce(cardinality(new.intake_carriers), 0) > 0 and cardinality(all_c) > 0 then
    select coalesce(array_agg(u.c order by u.i), '{}') into v_list
      from unnest(all_c) with ordinality as u(c, i) where u.c = any(new.intake_carriers);
    if cardinality(v_list) = 0 then
      v_list := null;
    end if;
  end if;
  insert into public.agent_intake (user_id, carriers, note, requested_by, requested_by_name)
  values (who.id, v_list, v_note, new.created_by, (select display_name from public.profiles where id = new.created_by))
  on conflict (user_id) do update set carriers = excluded.carriers, note = excluded.note, requested_by = excluded.requested_by,
    requested_by_name = excluded.requested_by_name, created_at = now(), seen_at = null, seen_by = null, seen_by_name = null;
  if v_list is not null and cardinality(v_list) < cardinality(all_c) then
    perform set_config('pl.trusted_profile_edit', 'on', true);
    update public.profiles set carrier_list = v_list where id = who.id;
    perform set_config('pl.trusted_profile_edit', '', true);
  end if;
  return null;
end;
$$;
drop trigger if exists recruit_invites_intake on public.recruit_invites;
create trigger recruit_invites_intake after update of used_by on public.recruit_invites
  for each row execute function public.pl_invite_intake();

-- 3. The desk's row for an agent, now with the intake.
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
    'note', dn.note, 'note_at', dn.updated_at,
    'intake', (select jsonb_build_object('carriers', to_jsonb(i.carriers), 'note', i.note, 'by', i.requested_by_name,
                                         'at', i.created_at, 'seen_at', i.seen_at, 'seen_by', i.seen_by_name)
                 from public.agent_intake i where i.user_id = p.id))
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

-- The desk marks a new agent's intake seen.
create or replace function public.pl_desk_intake_seen(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
begin
  select * into me from public.profiles where id = auth.uid();
  if not public.pl_desk_ok((select solar_system_id from public.profiles where id = p_user)) then
    raise exception 'not_allowed';
  end if;
  update public.agent_intake set seen_at = now(), seen_by = me.id, seen_by_name = me.display_name
   where user_id = p_user and seen_at is null;
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_intake_seen(uuid) from public, anon;
grant execute on function public.pl_desk_intake_seen(uuid) to authenticated;

-- 4. My team's contracting: everyone under me (a Super Manager or super
--    admin: everyone in the solar system they're viewing), carrier by
--    carrier. Agents only (no super admins or Contracting role).
create or replace function public.pl_team_contracting() returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select * from public.profiles where id = auth.uid()),
  team as (
    select p.* from public.profiles p, me
     where p.id <> me.id and p.role not in ('super_admin', 'contracting')
       and (p.id in (select public.my_downline_ids())
            or (me.role = 'super_admin' and p.solar_system_id = coalesce(me.viewing_system_id, me.solar_system_id))
            or (me.role = 'super_manager' and p.solar_system_id = me.solar_system_id))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.display_name, 'role', t.role, 'joined', t.created_at,
    'manager', m.display_name, 'manager_id', t.manager_id, 'npn', t.npn,
    'solar_system_id', t.solar_system_id,
    'carriers', to_jsonb(t.carrier_list),
    'numbers', coalesce(t.carrier_writing_numbers, '{}'::jsonb),
    'progress', coalesce(to_jsonb(lp) - 'user_id', '{}'::jsonb),
    'requests', coalesce((select jsonb_object_agg(r.carrier, jsonb_build_object('status', r.status, 'note', r.note, 'at', r.updated_at))
                            from public.carrier_requests r where r.user_id = t.id), '{}'::jsonb),
    'terms', coalesce((select jsonb_object_agg(ct.carrier, jsonb_build_object('contracted_on', ct.contracted_on))
                         from public.carrier_terms ct where ct.user_id = t.id and ct.contracted_on is not null), '{}'::jsonb)
  ) order by lower(t.display_name)), '[]'::jsonb)
  from team t
  left join public.profiles m on m.id = t.manager_id
  left join public.licensing_progress lp on lp.user_id = t.id;
$$;
revoke all on function public.pl_team_contracting() from public, anon;
grant execute on function public.pl_team_contracting() to authenticated;
