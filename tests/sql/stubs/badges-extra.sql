-- What the badges migration needs beyond the push notifications suite's
-- setup, as it is live (supabase/migrations/20261110180404_baseline.sql,
-- migration-wins.sql, migration-wins-more.sql), and what people had done
-- before it ran (so the quiet catch-up has something to find).
alter table public.profiles add column if not exists licensed_at timestamptz;
alter table public.appointments add column if not exists officially_sold boolean not null default false,
  add column if not exists split_user_id uuid;
create unique index if not exists wins_ref_key on public.wins (ref);
create or replace function public.tier_rank(t text) returns integer language sql immutable as $$
  select coalesce(array_position(array['UA','FA','SA','AD','FD','SFD','DFD','EFD','FVC','EVC'], t), 0);
$$;
create or replace function public.pl_today() returns date language sql stable as $$
  select (now() at time zone 'America/Chicago')::date;
$$;
create or replace function public.pl_week_start(d date) returns date language sql immutable as $$
  select d - ((extract(dow from d)::int + 1) % 7);
$$;

-- Before: Riley (FA, joined Oct 10, licensed Oct 20) set 33 a week for the
-- four weeks from Oct 17 (so 10 in her first 30 days too), and won the
-- October Sprint. Casey (BHB) set one appointment.
alter table public.appointments disable trigger user;
delete from public.appointments;  -- start clean (stubs/base.sql has one of Jordan's)
update public.profiles set created_at = '2026-10-10 15:00+00', licensed_at = '2026-10-20 15:00+00' where id = '44444444-4444-4444-4444-444444444444';
insert into public.appointments (user_id, client_name, week_of, created_at)
select '44444444-4444-4444-4444-444444444444', 'Client ' || w || '-' || k, w::date, w::date + interval '18 hours' + (k || ' minutes')::interval
  from unnest(array['2026-10-17', '2026-10-24', '2026-10-31', '2026-11-07']) w, generate_series(1, 33) k;
insert into public.appointments (user_id, client_name, week_of, created_at)
  values ('66666666-6666-6666-6666-666666666666', 'Client C', '2026-11-07', '2026-11-08 18:00+00');
alter table public.appointments enable trigger user;
insert into public.challenges (title, metrics, theme, starts_at, ends_at, show_until, solar_system_id)
  values ('October Sprint', array['appointments'], 'classic', '2026-10-17 05:00+00', '2026-11-01 05:00+00', '2026-11-08 06:00+00', 'aaaaaaaa-0000-0000-0000-000000000001');
-- The seeded BIG Bird Blitz really ended Nov 30; here it's still running
-- when the migration's catch-up runs (the test ends it itself later).
update public.challenges set starts_at = now() - interval '3 days', ends_at = now() + interval '3 days', show_until = now() + interval '10 days'
 where title = 'BIG Bird Blitz';
