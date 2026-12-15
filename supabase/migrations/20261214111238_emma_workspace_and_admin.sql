-- Folder ownership is part of the foreign key: a project cannot reference
-- another user's folder, even if its UUID is known.
create table public.emma_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  unique (id, user_id)
);
create unique index emma_folders_owner_name_idx on public.emma_folders (user_id, lower(btrim(name)));
alter table public.emma_folders enable row level security;
revoke all on public.emma_folders from public, anon, authenticated;
grant select, delete on public.emma_folders to authenticated;
grant insert (user_id, name) on public.emma_folders to authenticated;
grant update (name) on public.emma_folders to authenticated;
create policy "Emma owners manage their folders" on public.emma_folders
  for all to authenticated
  using (user_id = (select auth.uid()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false))
  with check (user_id = (select auth.uid()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false));

alter table public.emma_projects
  add column folder_id uuid,
  add column custom_title text check (custom_title is null or char_length(btrim(custom_title)) between 1 and 100),
  add constraint emma_projects_folder_owner_fk foreign key (folder_id, user_id)
    references public.emma_folders (id, user_id) on delete set null (folder_id);
create index emma_projects_folder_owner_idx on public.emma_projects (folder_id, user_id) where folder_id is not null;
grant insert (folder_id), update (folder_id, custom_title) on public.emma_projects to authenticated;
grant delete on public.emma_projects to authenticated;
create policy "Emma owners delete projects" on public.emma_projects for delete to authenticated
  using (user_id = (select auth.uid()) and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false));
create policy "Emma owners remove their GTFS files" on storage.objects for delete to authenticated
  using (bucket_id = 'emma-gtfs' and (storage.foldername(name))[1] = (select auth.uid()::text)
    and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false));

-- This schema is not exposed by the REST API. Only site operators can enroll
-- admins; there is deliberately no policy or RPC for granting the role.
create schema emma_private;
revoke all on schema emma_private from public, anon, authenticated;
grant usage on schema emma_private to authenticated;
create table emma_private.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null
);
create table emma_private.support_audit (
  id bigint generated always as identity primary key,
  admin_id uuid not null,
  viewed_user_id uuid not null,
  viewed_project_id uuid,
  action text not null check (action in ('workspace', 'project')),
  created_at timestamptz not null default now()
);
alter table emma_private.admins enable row level security;
alter table emma_private.support_audit enable row level security;
revoke all on emma_private.admins, emma_private.support_audit from public, anon, authenticated;

create function emma_private.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from emma_private.admins a
    join auth.users u on u.id = a.user_id
    join auth.sessions s on s.user_id = u.id
      and s.id = case when (select auth.jwt()->>'session_id') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
        then (select (auth.jwt()->>'session_id')::uuid) end
    where a.user_id = (select auth.uid()) and lower(u.email) = a.email
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous, false)
      and (u.banned_until is null or u.banned_until < now())
      and (s.not_after is null or s.not_after > now())
      and not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false)
  );
$$;

create function emma_private.admin_read(kind text, target_user uuid, target_project uuid, query text, page_offset integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  term text := left(btrim(coalesce(query, '')), 120);
  start_at integer := greatest(0, least(coalesce(page_offset, 0), 100000));
begin
  if auth.uid() is null or not emma_private.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  if kind = 'users' then
    select jsonb_build_object('users', coalesce(jsonb_agg(to_jsonb(row)), '[]'::jsonb)) into result
    from (
      select u.id, u.email, left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 120) as name,
        u.created_at, (select count(*) from public.emma_projects p where p.user_id = u.id) as project_count
      from auth.users u
      where not coalesce(u.is_anonymous, false)
        and (term = '' or strpos(lower(coalesce(u.email, '')), lower(term)) > 0
          or strpos(lower(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')), lower(term)) > 0)
      order by u.created_at desc, u.id
      limit 25 offset start_at
    ) row;
  elsif target_user is null or not exists (select 1 from auth.users u where u.id = target_user and not coalesce(u.is_anonymous, false)) then
    raise exception 'User not found' using errcode = '22023';
  elsif kind = 'workspace' then
    insert into emma_private.support_audit (admin_id, viewed_user_id, action) values (auth.uid(), target_user, 'workspace');
    select jsonb_build_object(
      'folders', coalesce((select jsonb_agg(to_jsonb(f)) from
        (select id, name from public.emma_folders where user_id = target_user order by name, id) f), '[]'::jsonb),
      'projects', coalesce((select jsonb_agg(to_jsonb(p)) from
        (select id, coalesce(custom_title, title) as title, folder_id, updated_at
         from public.emma_projects where user_id = target_user order by updated_at desc, id
         limit 50 offset start_at) p), '[]'::jsonb)
    ) into result;
  elsif kind = 'project' then
    select jsonb_build_object('title', coalesce(p.custom_title, p.title), 'snapshot', p.snapshot) into result
      from public.emma_projects p where p.user_id = target_user and p.id = target_project;
    if result is null then raise exception 'Project not found' using errcode = '22023'; end if;
    insert into emma_private.support_audit (admin_id, viewed_user_id, viewed_project_id, action)
      values (auth.uid(), target_user, target_project, 'project');
  else
    raise exception 'Unknown operation' using errcode = '22023';
  end if;
  return result;
end;
$$;

create function public.emma_admin_status() returns boolean language sql stable security invoker set search_path = '' as $$
  select emma_private.is_admin();
$$;
create function public.emma_admin_read(kind text, target_user uuid default null, target_project uuid default null,
  query text default '', page_offset integer default 0)
returns jsonb language sql security invoker set search_path = '' as $$
  select emma_private.admin_read(kind, target_user, target_project, query, page_offset);
$$;
revoke all on function emma_private.is_admin(), emma_private.admin_read(text, uuid, uuid, text, integer),
  public.emma_admin_status(), public.emma_admin_read(text, uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function emma_private.is_admin(), emma_private.admin_read(text, uuid, uuid, text, integer),
  public.emma_admin_status(), public.emma_admin_read(text, uuid, uuid, text, integer) to authenticated;
