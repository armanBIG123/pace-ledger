-- SureLC affiliate links and the AML course, for solar systems that contract
-- on their own (Fides Insurance Group, Elite Financial Services).
--
--   surelc_links: a leader's SureLC (SuranceBay) affiliate link, set by the
--     contracting team on the Contracting desk. Everyone under that leader
--     opens SureLC with the nearest upline's link (or their own), so they're
--     coded to the right hierarchy. Agents never read the table; they get
--     their own link from pl_my_surelc_link().
--   licensing_progress.aml_completed_on: the day they passed the AML course
--     (SuranceBay's free course). Agents set it themselves on their
--     licensing path; the desk can fix it.
--   pl_desk_row / pl_desk_update: the desk sees and sets both.
-- Safe to run again.

-- 1. The links.
create table if not exists public.surelc_links (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  url text not null check (char_length(url) <= 500 and url ~* '^https://([a-z0-9-]+\.)*surancebay\.com(/|$)'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.surelc_links enable row level security;
revoke all on table public.surelc_links from anon, authenticated;

-- 2. The AML course.
alter table public.licensing_progress add column if not exists aml_completed_on date;

-- 3. The link someone opens SureLC with: their own, or the nearest upline's
--    (in the same solar system). { url, from_id, from_name } or null.
create or replace function public.pl_surelc_link_for(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with recursive up(id, sys, depth) as (
    select p.id, p.solar_system_id, 0 from public.profiles p where p.id = p_user
    union all
    select m.id, m.solar_system_id, u.depth + 1
      from up u join public.profiles c on c.id = u.id join public.profiles m on m.id = c.manager_id
     where u.depth < 60
  )
  select jsonb_build_object('url', l.url, 'from_id', u.id, 'from_name', p.display_name)
    from up u
    join public.surelc_links l on l.user_id = u.id
    join public.profiles p on p.id = u.id
   where u.sys is not distinct from (select solar_system_id from public.profiles where id = p_user)
   order by u.depth
   limit 1;
$$;
revoke all on function public.pl_surelc_link_for(uuid) from public, anon, authenticated;

create or replace function public.pl_my_surelc_link() returns jsonb
language sql stable security definer set search_path = public as $$
  select public.pl_surelc_link_for(auth.uid());
$$;
revoke all on function public.pl_my_surelc_link() from public, anon;
grant execute on function public.pl_my_surelc_link() to authenticated;

-- 4. One agent, as the desk sees them (now with their own SureLC link and
--    the one they get).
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

-- 5. The desk's changes to an agent: { npn, profile_submitted_on, note,
--    corp_name, ein, aml_completed_on, surelc_link } (null or "" clears).
create or replace function public.pl_desk_update(p_user uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  ch jsonb := coalesce(p_changes, '{}'::jsonb);
  v_npn text;
  v_note text;
  v_on date;
  v_url text;
  v_had text;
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
  if ch ? 'aml_completed_on' then
    v_on := nullif(ch->>'aml_completed_on', '')::date;
    if v_on is not null and (v_on > current_date + 1 or v_on < date '2000-01-01') then
      raise exception 'bad_aml_date';
    end if;
    insert into public.licensing_progress (user_id, aml_completed_on) values (p_user, v_on)
    on conflict (user_id) do update set aml_completed_on = excluded.aml_completed_on;
    words := words || case when v_on is null then 'AML course: cleared' else 'AML course passed ' || to_char(v_on, 'Mon FMDD, YYYY') end;
  end if;
  if ch ? 'surelc_link' then
    v_url := nullif(btrim(coalesce(ch->>'surelc_link', '')), '');
    if v_url is not null and (char_length(v_url) > 500 or v_url !~* '^https://([a-z0-9-]+\.)*surancebay\.com(/|$)' or v_url ~ '\s') then
      raise exception 'bad_surelc_link';
    end if;
    select url into v_had from public.surelc_links where user_id = p_user;
    if v_url is distinct from v_had then
      if v_url is null then
        delete from public.surelc_links where user_id = p_user;
      else
        insert into public.surelc_links (user_id, url, updated_at, updated_by) values (p_user, v_url, now(), me.id)
        on conflict (user_id) do update set url = excluded.url, updated_at = now(), updated_by = me.id;
      end if;
      words := words || case when v_url is null then 'SureLC link removed' else 'SureLC link set: ' || v_url end;
    end if;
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
