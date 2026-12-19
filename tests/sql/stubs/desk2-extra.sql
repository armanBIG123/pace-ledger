-- For the desk's second round: invites (new agent intake) and uploads.
create table if not exists public.recruit_invites (id uuid primary key default gen_random_uuid(), token text, upline_id uuid, created_by uuid,
  invitee_name text, appointment_id uuid, created_at timestamptz not null default now(), expires_at timestamptz default now() + interval '30 days',
  used_at timestamptz, used_by uuid, solar_system_id uuid, invite_role text);
grant insert, delete on storage.objects to authenticated;
