-- Run only on the dedicated Emma database, after ATM signs in with Google.
-- Do not run this as a migration; it is a separate, deliberate role grant.
-- Set the approved email in the SQL editor, not in the repository.
begin;
select set_config('emma.admin_email', 'ADRECA_ADMIN_VERIFICADA', true);
do $$
declare
  admin_email constant text := lower(current_setting('emma.admin_email'));
  verified_uid uuid;
begin
  select u.id into strict verified_uid
  from auth.users u
  where lower(u.email) = admin_email and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous, false)
    and exists (
      select 1 from auth.identities i
      where i.user_id = u.id and i.provider = 'google'
        and lower(i.identity_data->>'email') = admin_email
        and i.identity_data->>'email_verified' = 'true'
    );
  insert into emma_private.admins (user_id, email) values (verified_uid, admin_email)
    on conflict (user_id) do update set email = excluded.email;
exception
  when no_data_found then raise exception 'The ATM account must first sign in with verified Google OAuth';
end;
$$;
commit;
