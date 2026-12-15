create table emma_private.account_closures (
  user_id uuid primary key references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now()
);
alter table emma_private.account_closures enable row level security;
revoke all on emma_private.account_closures from public, anon, authenticated;

create function emma_private.workspace_active() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = (select auth.uid()))
    and not exists (select 1 from emma_private.account_closures c where c.user_id = (select auth.uid()));
$$;
revoke all on function emma_private.workspace_active() from public, anon, authenticated;
grant execute on function emma_private.workspace_active() to authenticated;

create policy "Emma projects require an active account" on public.emma_projects as restrictive for all to authenticated
  using ((select emma_private.workspace_active())) with check ((select emma_private.workspace_active()));
create policy "Emma folders require an active account" on public.emma_folders as restrictive for all to authenticated
  using ((select emma_private.workspace_active())) with check ((select emma_private.workspace_active()));
create policy "Emma GTFS requires an active account" on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'emma-gtfs' or (select emma_private.workspace_active()))
  with check (bucket_id <> 'emma-gtfs' or (select emma_private.workspace_active()));

create function emma_private.begin_closure() returns text language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  sid text := auth.jwt()->>'session_id';
begin
  if member is null or sid is null or sid !~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then return 'reauthenticate'; end if;
  if exists (select 1 from emma_private.admins where user_id = member) then return 'protected'; end if;
  if not exists (
    select 1 from auth.sessions s join auth.users u on u.id = s.user_id
    where s.id = sid::uuid and s.user_id = member
      and s.created_at > now() - interval '10 minutes' and (s.not_after is null or s.not_after > now())
      and not coalesce(u.is_anonymous, false) and u.email_confirmed_at is not null
      and (u.banned_until is null or u.banned_until < now())
  ) then return 'reauthenticate'; end if;
  insert into emma_private.account_closures (user_id) values (member) on conflict do nothing;
  return 'ready';
end;
$$;
create function public.emma_begin_closure() returns text language sql security invoker set search_path = '' as $$
  select emma_private.begin_closure();
$$;
revoke all on function emma_private.begin_closure(), public.emma_begin_closure() from public, anon, authenticated;
grant execute on function emma_private.begin_closure(), public.emma_begin_closure() to authenticated;

create function emma_private.closure_paths(target_user uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o
  where o.bucket_id = 'emma-gtfs' and o.name like target_user::text || '/%'
    and exists (select 1 from emma_private.account_closures c where c.user_id = target_user)
  order by o.name limit 100;
$$;
create function public.emma_closure_paths(target_user uuid) returns setof text
language sql stable security invoker set search_path = '' as $$
  select emma_private.closure_paths(target_user);
$$;
revoke all on function emma_private.closure_paths(uuid), public.emma_closure_paths(uuid) from public, anon, authenticated;
grant usage on schema emma_private to service_role;
grant execute on function emma_private.closure_paths(uuid), public.emma_closure_paths(uuid) to service_role;
