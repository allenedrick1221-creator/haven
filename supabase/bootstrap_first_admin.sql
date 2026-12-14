-- FIRST ADMIN ONLY: run in the intended project's Supabase SQL Editor as owner.
-- Replace BOTH placeholders with one existing, confirmed Auth user's details.
-- No account is created, no password is changed, and existing admins cause a stop.

begin;
do $$
declare
  v_user_id_text text := 'REPLACE_WITH_EXISTING_AUTH_USER_UUID';
  v_email text := 'REPLACE_WITH_CONFIRMED_OWNER_EMAIL';
  v_user_id uuid;
  v_match uuid;
begin
  if v_user_id_text = 'REPLACE_WITH_EXISTING_AUTH_USER_UUID'
     or v_email = 'REPLACE_WITH_CONFIRMED_OWNER_EMAIL'
     or nullif(trim(v_email), '') is null then
    raise exception using errcode = '22023',
      message = 'Choose the first administrator: replace both UUID and email placeholders.';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'profiles'
      and (c.relowner = (select oid from pg_catalog.pg_roles where rolname = current_user)
           or (select rolsuper from pg_catalog.pg_roles where rolname = current_user))
  ) then
    raise exception using errcode = '42501', message = 'Run this bootstrap as the database owner.';
  end if;

  v_user_id := v_user_id_text::uuid;
  perform pg_catalog.pg_advisory_xact_lock(1724861, 1);
  if exists (select 1 from public.profiles where role = 'admin') then
    raise exception using errcode = '55000',
      message = 'An administrator already exists. Use that administrator account to manage roles.';
  end if;

  select p.id into v_match
  from public.profiles p join auth.users u on u.id = p.id
  where p.id = v_user_id
    and lower(trim(p.email)) = lower(trim(v_email))
    and lower(trim(u.email)) = lower(trim(v_email))
    and u.email_confirmed_at is not null
  for update of p;
  if v_match is null then
    raise exception using errcode = '22023',
      message = 'UUID and email must match one existing profile with a confirmed Auth email.';
  end if;

  update public.profiles set role = 'admin' where id = v_match;
  raise notice 'First administrator assigned to the explicitly selected account.';
end;
$$;
commit;
