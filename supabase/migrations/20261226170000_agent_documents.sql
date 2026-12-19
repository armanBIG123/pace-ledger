-- Documents on each agent's card (Contracting desk): carrier contracts,
-- welcome kits, screenshots, E&O and AML certificates, licenses.
--
--   agent_documents: one row per file. shared: the agent can see it.
--     The contracting team (pl_desk_ok for the agent's solar system) adds,
--     renames, shares and deletes them. An agent can add their own (always
--     shared with them) and delete what they added.
--   storage bucket agent-docs (private): files at <agent's id>/<file>.
--     Read only through a row the person can see; uploaded into an agent's
--     folder only by that agent or the desk.
-- Every add and delete goes in the activity log as "Documents".
-- Safe to run again.

-- 1. The bucket. 25 MB a file: PDFs, pictures, Word, Excel and CSV.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agent-docs', 'agent-docs', false, 26214400,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'image/gif',
              'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 2. The rows.
create table if not exists public.agent_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  file_path text not null unique check (char_length(file_path) between 3 and 300),
  file_name text not null check (char_length(file_name) between 1 and 200),
  size_bytes bigint check (size_bytes is null or size_bytes between 0 and 26214400),
  content_type text check (content_type is null or char_length(content_type) <= 120),
  kind text not null default 'other' check (kind in ('contract', 'welcome', 'certificate', 'license', 'screenshot', 'other')),
  carrier text check (carrier is null or char_length(carrier) between 1 and 60),
  shared boolean not null default false,
  uploaded_by uuid,
  uploaded_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists agent_documents_user_idx on public.agent_documents (user_id, created_at desc);
alter table public.agent_documents enable row level security;
revoke all on table public.agent_documents from anon;
grant select, insert, update, delete on table public.agent_documents to authenticated;

-- The desk for this agent's solar system.
create or replace function public.pl_doc_desk(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.pl_desk_ok((select solar_system_id from public.profiles where id = p_user)), false);
$$;
revoke all on function public.pl_doc_desk(uuid) from public, anon;
grant execute on function public.pl_doc_desk(uuid) to authenticated;

-- A folder name as an agent's id (null if it isn't one).
create or replace function public.pl_try_uuid(p text) returns uuid
language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

drop policy if exists "agent_documents: read" on public.agent_documents;
create policy "agent_documents: read" on public.agent_documents for select to authenticated
  using (public.pl_doc_desk(user_id) or (user_id = auth.uid() and shared));
drop policy if exists "agent_documents: add" on public.agent_documents;
create policy "agent_documents: add" on public.agent_documents for insert to authenticated
  with check ((user_id = auth.uid() or public.pl_doc_desk(user_id)) and file_path like user_id::text || '/%');
drop policy if exists "agent_documents: change" on public.agent_documents;
create policy "agent_documents: change" on public.agent_documents for update to authenticated
  using (public.pl_doc_desk(user_id)) with check (public.pl_doc_desk(user_id));
drop policy if exists "agent_documents: delete" on public.agent_documents;
create policy "agent_documents: delete" on public.agent_documents for delete to authenticated
  using (public.pl_doc_desk(user_id) or (user_id = auth.uid() and uploaded_by = auth.uid()));

-- Who added it; an agent's own are always shared with them; the agent and
-- the file never change.
create or replace function public.pl_agent_document_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.uploaded_by := auth.uid();
      new.uploaded_by_name := (select display_name from public.profiles where id = auth.uid());
      if not public.pl_doc_desk(new.user_id) then
        new.shared := true;
      end if;
    end if;
    new.created_at := now();
    new.file_name := btrim(new.file_name);
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.file_path is distinct from old.file_path
     or new.uploaded_by is distinct from old.uploaded_by or new.created_at is distinct from old.created_at then
    raise exception 'Only the name, kind, carrier and who can see a document can change.';
  end if;
  new.file_name := btrim(new.file_name);
  return new;
end;
$$;
drop trigger if exists agent_documents_stamp on public.agent_documents;
create trigger agent_documents_stamp before insert or update on public.agent_documents
  for each row execute function public.pl_agent_document_stamp();

create or replace function public.pl_agent_document_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r public.agent_documents%rowtype;
  who text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  if tg_op = 'UPDATE' and new.shared is not distinct from old.shared and new.file_name is not distinct from old.file_name
     and new.kind is not distinct from old.kind and new.carrier is not distinct from old.carrier then
    return null;
  end if;
  select display_name into who from public.profiles where id = r.user_id;
  insert into public.audit_log (actor_id, actor_name, action, target_name, target_id, details, reason)
  values (auth.uid(), (select display_name from public.profiles where id = auth.uid()), 'Documents', who, r.user_id,
          case tg_op when 'INSERT' then 'added ' when 'DELETE' then 'deleted ' else 'changed ' end || r.file_name
            || case when tg_op <> 'DELETE' then case when r.shared then ' (agent can see it)' else ' (office only)' end else '' end,
          null);
  return null;
end;
$$;
drop trigger if exists agent_documents_log on public.agent_documents;
create trigger agent_documents_log after insert or update or delete on public.agent_documents
  for each row execute function public.pl_agent_document_log();

-- 3. The files.
drop policy if exists "agent-docs: read" on storage.objects;
create policy "agent-docs: read" on storage.objects for select to authenticated
  using (bucket_id = 'agent-docs' and exists (
    select 1 from public.agent_documents d where d.file_path = storage.objects.name
       and (public.pl_doc_desk(d.user_id) or (d.user_id = auth.uid() and d.shared))));
drop policy if exists "agent-docs: upload" on storage.objects;
create policy "agent-docs: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'agent-docs' and exists (
    select 1 from public.agent_documents d where d.file_path = storage.objects.name
       and (public.pl_doc_desk(d.user_id) or (d.user_id = auth.uid() and d.uploaded_by = auth.uid()))));
drop policy if exists "agent-docs: delete" on storage.objects;
create policy "agent-docs: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'agent-docs' and (
    public.pl_doc_desk(public.pl_try_uuid((storage.foldername(storage.objects.name))[1]))
    or exists (select 1 from public.agent_documents d where d.file_path = storage.objects.name
                  and d.user_id = auth.uid() and d.uploaded_by = auth.uid())));
