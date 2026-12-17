-- The Contracting desk fixes an agent's licensing dates (what super admins
-- did on Profiles, which Fides no longer uses): course started and
-- finished, exam date and exam passed. { course_started_on,
-- course_completed_on, exam_on, exam_passed_on } (any of them; null or ""
-- clears). Logged. Safe to run again.
create or replace function public.pl_desk_licensing(p_user uuid, p_dates jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.profiles%rowtype;
  who public.profiles%rowtype;
  cur public.licensing_progress%rowtype;
  ch jsonb := coalesce(p_dates, '{}'::jsonb);
  k text;
  raw text;
  v date;
  words text[] := '{}';
  labels constant jsonb := '{"course_started_on":"course started","course_completed_on":"course finished","exam_on":"exam date","exam_passed_on":"exam passed"}';
begin
  select * into me from public.profiles where id = auth.uid();
  select * into who from public.profiles where id = p_user for update;
  if not found then
    raise exception 'no_profile';
  end if;
  if not public.pl_desk_ok(who.solar_system_id) then
    raise exception 'not_allowed';
  end if;
  insert into public.licensing_progress (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into cur from public.licensing_progress where user_id = p_user for update;
  foreach k in array array['course_started_on', 'course_completed_on', 'exam_on', 'exam_passed_on'] loop
    continue when not ch ? k;
    raw := nullif(btrim(coalesce(ch->>k, '')), '');
    if raw is not null and raw !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'bad_licensing_date';
    end if;
    v := raw::date;
    -- Only the exam date can be ahead (a booked exam).
    if v is not null and (v < date '2000-01-01' or (k <> 'exam_on' and v > current_date + 1) or v > current_date + 366) then
      raise exception 'bad_licensing_date';
    end if;
    if v is distinct from (to_jsonb(cur) ->> k)::date then
      execute format('update public.licensing_progress set %I = $1 where user_id = $2', k) using v, p_user;
      words := words || ((labels ->> k) || case when v is null then ': cleared' else ' ' || to_char(v, 'Mon FMDD, YYYY') end);
    end if;
  end loop;
  if array_length(words, 1) > 0 then
    insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
    values (me.id, me.display_name, 'Contracting desk', who.display_name, p_user, array_to_string(words, ', '), null);
  end if;
  return public.pl_desk_row(p_user);
end;
$$;
revoke all on function public.pl_desk_licensing(uuid, jsonb) from public, anon;
grant execute on function public.pl_desk_licensing(uuid, jsonb) to authenticated;
