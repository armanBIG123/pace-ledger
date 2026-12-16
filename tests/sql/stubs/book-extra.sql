-- Just enough of the prospects table for the book of business migration.
create table if not exists public.prospects (id uuid primary key default gen_random_uuid(), user_id uuid not null,
  first_name text not null default 'A', last_name text not null default 'B', age integer);
alter table public.prospects enable row level security;
drop policy if exists own on public.prospects;
create policy own on public.prospects for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update, delete on public.prospects to authenticated;
