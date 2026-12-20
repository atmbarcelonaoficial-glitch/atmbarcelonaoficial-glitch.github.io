alter table public.emma_folders
  add column parent_id uuid,
  add constraint emma_folders_parent_owner_fk foreign key (parent_id, user_id)
    references public.emma_folders (id, user_id) on delete set null (parent_id);
create index emma_folders_parent_owner_idx on public.emma_folders (parent_id, user_id) where parent_id is not null;
grant insert (parent_id), update (parent_id) on public.emma_folders to authenticated;

create function emma_private.validate_folder_parent() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  ancestor_id uuid := new.parent_id;
  visited uuid[] := array[new.id];
begin
  while ancestor_id is not null loop
    if ancestor_id = any(visited) then
      raise exception 'A folder cannot contain itself' using errcode = '23514';
    end if;
    visited := array_append(visited, ancestor_id);
    -- Prevent concurrent changes to the ancestor chain until this move commits.
    select f.parent_id into ancestor_id from public.emma_folders f
      where f.id = ancestor_id and f.user_id = new.user_id for share;
    if not found then
      raise exception 'Destination folder is not available' using errcode = '23503';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function emma_private.validate_folder_parent() from public, anon, authenticated;
create trigger emma_folders_validate_parent
  before insert or update of parent_id on public.emma_folders
  for each row when (new.parent_id is not null) execute function emma_private.validate_folder_parent();
