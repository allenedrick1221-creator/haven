-- HAVEN: Admin access, protected profile roles, and complete staff permissions.
-- Prerequisite: apply 001_haven_schema_rls.sql and 003_haven_v3_upgrade.sql.
-- Run as the database owner on the intended project. No account is promoted here.
-- This migration is transactional and safe to re-run; it does not delete records.

begin;

create schema if not exists haven_private;
revoke all on schema haven_private from public, anon;
grant usage on schema haven_private to authenticated;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('customer', 'agent', 'admin'));
alter table public.profiles alter column role set default 'customer';
alter table public.profiles enable row level security;

-- The private, narrow definer lookup avoids recursive profiles RLS. Its only
-- input is the signed-in identity; JWT user_metadata is never authorization data.
create or replace function haven_private.current_profile_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p
  where (select auth.uid()) is not null
    and p.id = (select auth.uid());
$$;
revoke all on function haven_private.current_profile_role() from public, anon, authenticated;
grant execute on function haven_private.current_profile_role() to authenticated;

-- Compatibility name: existing HAVEN policies and triggers use is_agent() for
-- operational staff. Admins receive these same operations in addition to RBAC.
create or replace function public.is_agent()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(haven_private.current_profile_role() in ('agent', 'admin'), false);
$$;
revoke all on function public.is_agent() from public, anon, authenticated;
grant execute on function public.is_agent() to authenticated;

drop policy if exists "profiles_select_own_or_agent" on public.profiles;
create policy "profiles_select_own_or_agent" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_agent()));

-- Column privileges enforce which fields may change; this policy enforces whose
-- row may change. Removing the old self-query also removes its RLS recursion.
drop policy if exists "profiles_update_own_name" on public.profiles;
create policy "profiles_update_own_name" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke all privileges on table public.profiles from public, anon, authenticated;
revoke all privileges (id, email, full_name, role, created_at)
  on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;

-- Serialize every role update/deletion before row locks, including owner SQL and
-- auth.users cascades. The RPC takes this same lock before rechecking its actor.
create or replace function haven_private.lock_profile_roles()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(1724861, 1);
  return null;
end;
$$;
revoke all on function haven_private.lock_profile_roles() from public, anon, authenticated;

drop trigger if exists haven_lock_profile_roles on public.profiles;
create trigger haven_lock_profile_roles
  before update of role or delete on public.profiles
  for each statement execute function haven_private.lock_profile_roles();

create or replace function haven_private.guard_profile_changes()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Defense in depth if someone later grants table-wide UPDATE to a client role.
  if tg_op = 'UPDATE' and current_user in ('anon', 'authenticated') then
    if new.id is distinct from old.id
       or new.email is distinct from old.email
       or new.role is distinct from old.role
       or new.created_at is distinct from old.created_at then
      raise exception using errcode = '42501',
        message = 'Only your display name can be changed directly.';
    end if;
  end if;

  if old.role = 'admin' then
    if tg_op = 'DELETE' or new.role is distinct from 'admin' then
      -- Row locks additionally force a serialization failure for stale
      -- REPEATABLE READ snapshots, rather than counting an obsolete admin set.
      perform p.id from public.profiles p where p.role = 'admin' order by p.id for update;
      if (select count(*) from public.profiles where role = 'admin') <= 1 then
        raise exception using errcode = '23514',
          message = 'The last administrator cannot be removed.';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function haven_private.guard_profile_changes() from public, anon, authenticated;

drop trigger if exists haven_guard_profile_changes on public.profiles;
create trigger haven_guard_profile_changes
  before update or delete on public.profiles
  for each row execute function haven_private.guard_profile_changes();

-- Only this checked operation changes account roles for application clients.
-- The definer is private; an exposed invoker wrapper is the API entry point.
create or replace function haven_private.set_user_role(p_user_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_actor_role text;
  v_profile public.profiles%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(1724861, 1);
  v_actor := (select auth.uid());
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;

  -- Re-read after acquiring the lock: a stale token cannot retain a revoked role.
  select role into v_actor_role from public.profiles where id = v_actor for update;
  if v_actor_role is distinct from 'admin' then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;
  if p_user_id is null or p_role is null or p_role not in ('customer', 'agent', 'admin') then
    raise exception using errcode = '22023', message = 'Choose an existing account and a valid role.';
  end if;
  if p_user_id = v_actor and p_role <> 'admin' then
    raise exception using errcode = '42501', message = 'You cannot remove your own administrator access.';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'Account not found.';
  end if;
  if v_profile.role is distinct from p_role then
    update public.profiles set role = p_role where id = p_user_id returning * into v_profile;
  end if;

  return pg_catalog.jsonb_build_object(
    'id', v_profile.id, 'email', v_profile.email, 'full_name', v_profile.full_name,
    'role', v_profile.role, 'created_at', v_profile.created_at
  );
end;
$$;
revoke all on function haven_private.set_user_role(uuid, text) from public, anon, authenticated;
grant execute on function haven_private.set_user_role(uuid, text) to authenticated;

create or replace function public.haven_set_user_role(p_user_id uuid, p_role text)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select haven_private.set_user_role(p_user_id, p_role);
$$;
revoke all on function public.haven_set_user_role(uuid, text) from public, anon, authenticated;
grant execute on function public.haven_set_user_role(uuid, text) to authenticated;

-- Keep signup customer-only. Trigger execution does not require public EXECUTE.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id, coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, 'User'), '@', 1)),
    'customer'
  ) on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Preserve the real sender role and server-derived name in Admin conversations.
alter table public.inquiry_messages drop constraint if exists inquiry_messages_sender_role_check;
alter table public.inquiry_messages add constraint inquiry_messages_sender_role_check
  check (sender_role in ('customer', 'agent', 'admin'));

create or replace function public.handle_inquiry_message_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.sender_id := (select auth.uid());
  new.sender_role := haven_private.current_profile_role();
  if new.sender_id is null or new.sender_role is null then
    raise exception using errcode = '42501', message = 'An authenticated account profile is required.';
  end if;
  select p.full_name into new.sender_name from public.profiles p where p.id = new.sender_id;
  return new;
end;
$$;
revoke all on function public.handle_inquiry_message_insert() from public, anon, authenticated;

create or replace function public.handle_inquiry_message_after_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.sender_role in ('agent', 'admin') then
    update public.inquiries set status = 'responded' where id = new.inquiry_id and status = 'pending';
  end if;
  return new;
end;
$$;
revoke all on function public.handle_inquiry_message_after_insert() from public, anon, authenticated;

-- Explicit Data API grants also support projects without permissive defaults.
alter table public.properties enable row level security;
alter table public.inquiries enable row level security;
alter table public.reservations enable row level security;
alter table public.revenues enable row level security;
alter table public.inquiry_messages enable row level security;
alter table public.viewing_appointments enable row level security;

grant select on public.properties to anon, authenticated;
grant insert, update, delete on public.properties to authenticated;
grant select, insert, update on public.inquiries, public.reservations,
  public.revenues, public.viewing_appointments to authenticated;
grant select, insert on public.inquiry_messages to authenticated;

do $$
declare v_table text; v_sequence text;
begin
  foreach v_table in array array['properties', 'inquiries', 'reservations', 'revenues', 'inquiry_messages', 'viewing_appointments'] loop
    v_sequence := pg_catalog.pg_get_serial_sequence('public.' || v_table, 'id');
    if v_sequence is not null then
      execute pg_catalog.format('grant usage, select on sequence %s to authenticated', v_sequence);
    end if;
  end loop;
end;
$$;

-- Counts and sums run in the database across the complete visible dataset.
-- SECURITY INVOKER keeps all ordinary table grants and RLS checks in force.
create or replace function public.haven_admin_overview()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or haven_private.current_profile_role() is distinct from 'admin' then
    raise exception using errcode = '42501', message = 'Administrator access is required.';
  end if;
  return pg_catalog.jsonb_build_object(
    'profiles', (select pg_catalog.jsonb_build_object(
      'total', count(*), 'customer', count(*) filter (where role = 'customer'),
      'agent', count(*) filter (where role = 'agent'), 'admin', count(*) filter (where role = 'admin')
    ) from public.profiles),
    'properties', (select pg_catalog.jsonb_build_object(
      'total', count(*), 'available', count(*) filter (where status = 'Available'),
      'reserved', count(*) filter (where status = 'Reserved'), 'sold', count(*) filter (where status = 'Sold'),
      'listed_value', coalesce(sum(price_raw) filter (where status in ('Available', 'Reserved')), 0)
    ) from public.properties),
    'inquiries', (select pg_catalog.jsonb_build_object(
      'total', count(*), 'pending', count(*) filter (where status = 'pending')
    ) from public.inquiries),
    'reservations', (select pg_catalog.jsonb_build_object(
      'pending', count(*) filter (where status = 'pending'), 'confirmed', count(*) filter (where status = 'confirmed')
    ) from public.reservations),
    'payments', (select pg_catalog.jsonb_build_object(
      'pending', count(*) filter (where status = 'pending'),
      'verified', count(*) filter (where status = 'verified' and verified = true),
      'rejected', count(*) filter (where status = 'rejected'),
      'verified_down_payment', coalesce(sum(down_payment) filter (where status = 'verified' and verified = true), 0),
      'pending_down_payment', coalesce(sum(down_payment) filter (where status = 'pending'), 0)
    ) from public.revenues),
    'viewings', (select pg_catalog.jsonb_build_object(
      'requested', count(*) filter (where status = 'scheduled'), 'confirmed', count(*) filter (where status = 'confirmed')
    ) from public.viewing_appointments),
    'generated_at', pg_catalog.statement_timestamp()
  );
end;
$$;
revoke all on function public.haven_admin_overview() from public, anon, authenticated;
grant execute on function public.haven_admin_overview() to authenticated;

notify pgrst, 'reload schema';
commit;
