-- The Contracting desk: who hasn't signed in to PaceLedger yet. Agents the
-- desk's Import set up (supabase/functions/desk-import) have an account
-- before they've ever signed in; the desk marks them "Hasn't signed in" and
-- offers "Send sign-in link". { user_id: true } for each of them.
-- Safe to run again.
create or replace function public.pl_desk_not_signed_in(p_system uuid) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.pl_desk_ok(p_system) then
    raise exception 'not_allowed';
  end if;
  return coalesce((select jsonb_object_agg(p.id, true)
                     from public.profiles p join auth.users u on u.id = p.id
                    where p.solar_system_id = p_system and p.role <> 'super_admin' and u.last_sign_in_at is null), '{}'::jsonb);
end;
$$;
revoke all on function public.pl_desk_not_signed_in(uuid) from public, anon;
grant execute on function public.pl_desk_not_signed_in(uuid) to authenticated;
