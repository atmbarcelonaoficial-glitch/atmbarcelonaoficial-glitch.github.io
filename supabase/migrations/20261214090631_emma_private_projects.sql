-- Authenticated users can only read and modify their own editor snapshots.
create table public.emma_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 8388608),
  source jsonb check (source is null or (jsonb_typeof(source) = 'object' and octet_length(source::text) <= 1024)),
  updated_at timestamptz not null default now()
);

create index emma_projects_owner_updated_idx on public.emma_projects (user_id, updated_at desc);
alter table public.emma_projects enable row level security;
revoke all on table public.emma_projects from public, anon, authenticated;
grant select on table public.emma_projects to authenticated;
grant insert (id, user_id, title, snapshot, source) on public.emma_projects to authenticated;
grant update (title, snapshot, source) on public.emma_projects to authenticated;

create policy "Emma owners can read projects" on public.emma_projects
  for select to authenticated using (user_id = (select auth.uid()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false));
create policy "Emma owners can create projects" on public.emma_projects
  for insert to authenticated with check (user_id = (select auth.uid()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false));
create policy "Emma owners can update projects" on public.emma_projects
  for update to authenticated
  using (user_id = (select auth.uid()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false))
  with check (user_id = (select auth.uid()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false));

create function public.emma_set_updated_at() returns trigger
  language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;
revoke all on function public.emma_set_updated_at() from public, anon, authenticated;
create trigger emma_projects_set_updated_at before update on public.emma_projects
  for each row execute function public.emma_set_updated_at();

-- Each original ZIP is split into private 5 MiB objects so it can exceed the
-- Free per-object limit. Paths start with the owner's Auth UID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('emma-gtfs', 'emma-gtfs', false, 5242880, array['application/octet-stream']);

create policy "Emma owners can download GTFS" on storage.objects
  for select to authenticated using (
    bucket_id = 'emma-gtfs' and (storage.foldername(name))[1] = (select auth.uid()::text)
    and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false)
  );
create policy "Emma owners can upload GTFS" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'emma-gtfs' and (storage.foldername(name))[1] = (select auth.uid()::text)
    and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false)
  );
create policy "Emma owners can retry GTFS uploads" on storage.objects
  for update to authenticated using (
    bucket_id = 'emma-gtfs' and (storage.foldername(name))[1] = (select auth.uid()::text)
    and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false)
  ) with check (
    bucket_id = 'emma-gtfs' and (storage.foldername(name))[1] = (select auth.uid()::text)
    and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false)
  );
