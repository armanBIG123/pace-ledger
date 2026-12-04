-- What the carrier writing numbers migration needs beyond the EFS suite's
-- setup, as it is live (supabase/migrations/20261110180404_baseline.sql):
-- the license columns, licensing_progress, the licensed-date trigger, and
-- people updating their own profile.
alter table public.profiles add column npn text, add column fg_writing_number text, add column licensed_at timestamptz;
create policy "users can update their own profile" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create table public.licensing_progress (user_id uuid primary key, course_started_on date, course_completed_on date, exam_on date,
  exam_passed_on date, contracting_sent_on date, contracting_sent_by uuid, profile_submitted_on date);
create or replace function public.stamp_licensed_at() returns trigger language plpgsql as $$
declare
  now_licensed boolean := coalesce(btrim(new.npn), '') <> '' and coalesce(btrim(new.fg_writing_number), '') <> '';
  was_licensed boolean := false;
begin
  if tg_op = 'UPDATE' then
    new.licensed_at := old.licensed_at;
    was_licensed := coalesce(btrim(old.npn), '') <> '' and coalesce(btrim(old.fg_writing_number), '') <> '';
  else
    new.licensed_at := null;
  end if;
  if now_licensed and not was_licensed and new.licensed_at is null then new.licensed_at := now(); end if;
  return new;
end;
$$;
create trigger stamp_licensed_at_trigger before insert or update on public.profiles for each row execute function public.stamp_licensed_at();
