-- HAVEN Real Estate V3: Complete System Upgrade Migration
-- Non-destructive & idempotent; preserves all existing records.
-- Run in Supabase SQL Editor: https://supabase.com/dashboard/project/ncthuxfzrzodbffrtwsz/sql/new

-- 1. Reservations: 48h hold expiration, agent approval metadata, and atomic availability triggers
alter table public.reservations
  add column if not exists hold_expires_at timestamptz not null default (now() + interval '48 hours'),
  add column if not exists approved_by uuid references auth.users(id) on delete set null,
  add column if not exists approved_at timestamptz;

alter table public.reservations drop constraint if exists reservations_status_check;
alter table public.reservations
  add constraint reservations_status_check
  check (status in ('pending', 'confirmed', 'expired', 'cancelled'));

alter table public.reservations alter column status set default 'pending';

create index if not exists idx_reservations_hold_expires_at
  on public.reservations(hold_expires_at)
  where status = 'pending';

-- Expire overdue pending reservations and release properties back to Available
create or replace function public.expire_overdue_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  with expired as (
    update public.reservations
    set status = 'expired'
    where status = 'pending'
      and hold_expires_at < now()
    returning property_id
  )
  update public.properties p
  set status = 'Available'
  where p.id in (select distinct property_id from expired)
    and p.status = 'Reserved'
    and not exists (
      select 1 from public.reservations r
      where r.property_id = p.id
        and r.status in ('pending', 'confirmed')
    );

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.expire_overdue_reservations() to anon, authenticated;

-- Server-side validation & atomic hold on reservation insert
create or replace function public.handle_reservation_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prop_status text;
begin
  perform public.expire_overdue_reservations();

  select status into v_prop_status
  from public.properties
  where id = new.property_id
  for update;

  if v_prop_status is null then
    raise exception 'Property does not exist.';
  end if;

  if v_prop_status <> 'Available' then
    raise exception 'Property is currently % and cannot be reserved.', v_prop_status;
  end if;

  if not public.is_agent() then
    new.status := 'pending';
    new.approved_by := null;
    new.approved_at := null;
  end if;

  if new.hold_expires_at is null then
    new.hold_expires_at := now() + interval '48 hours';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_reservation_before_insert on public.reservations;
create trigger trg_reservation_before_insert
  before insert on public.reservations
  for each row execute function public.handle_reservation_before_insert();

create or replace function public.handle_reservation_after_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.status in ('pending', 'confirmed') then
      update public.properties set status = 'Reserved' where id = new.property_id and status = 'Available';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status in ('cancelled', 'expired') and old.status in ('pending', 'confirmed') then
      if not exists (
        select 1 from public.reservations r
        where r.property_id = new.property_id and r.id <> new.id and r.status in ('pending', 'confirmed')
      ) then
        update public.properties set status = 'Available' where id = new.property_id and status = 'Reserved';
      end if;
    elsif new.status = 'confirmed' and old.status = 'pending' then
      update public.properties set status = 'Reserved' where id = new.property_id and status = 'Available';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_reservation_after_change on public.reservations;
create trigger trg_reservation_after_change
  after insert or update on public.reservations
  for each row execute function public.handle_reservation_after_change();

-- Allow customers to cancel their own pending reservation
drop policy if exists "reservations_customer_cancel" on public.reservations;
create policy "reservations_customer_cancel" on public.reservations
  for update to authenticated
  using (user_id = (select auth.uid()) and status = 'pending')
  with check (user_id = (select auth.uid()) and status = 'cancelled');

-- 2. Revenues / Payments: Server-side verification lock, duplicate ref_no & reservation guard
alter table public.revenues
  add column if not exists status text not null default 'pending',
  add column if not exists verified_by uuid references auth.users(id) on delete set null,
  add column if not exists verified_at timestamptz,
  add column if not exists rejection_reason text,
  add column if not exists dp_percent numeric(5,2),
  add column if not exists interest_rate numeric(5,2),
  add column if not exists term_years integer,
  add column if not exists monthly_amort numeric(18,2),
  add column if not exists total_interest numeric(18,2);

alter table public.revenues drop constraint if exists revenues_status_check;
alter table public.revenues
  add constraint revenues_status_check
  check (status in ('pending', 'verified', 'rejected'));

update public.revenues set status = 'verified' where verified = true and status <> 'verified';

create unique index if not exists uq_revenues_ref_no
  on public.revenues (lower(trim(ref_no)));

create unique index if not exists uq_revenues_reservation_id
  on public.revenues (reservation_id)
  where reservation_id is not null and status <> 'rejected';

create or replace function public.handle_revenue_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if length(trim(coalesce(new.ref_no, ''))) < 3 then
    raise exception 'A valid payment reference number is required.';
  end if;
  new.ref_no := trim(new.ref_no);
  new.verified := false;
  new.status := 'pending';
  new.verified_by := null;
  new.verified_at := null;
  new.rejection_reason := null;
  return new;
end;
$$;

drop trigger if exists trg_revenue_before_insert on public.revenues;
create trigger trg_revenue_before_insert
  before insert on public.revenues
  for each row execute function public.handle_revenue_before_insert();

create or replace function public.handle_revenue_before_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'verified' or new.verified = true then
    new.status := 'verified';
    new.verified := true;
    new.verified_by := coalesce(new.verified_by, (select auth.uid()));
    new.verified_at := coalesce(new.verified_at, now());
  elsif new.status = 'rejected' then
    new.verified := false;
    new.verified_by := coalesce(new.verified_by, (select auth.uid()));
    new.verified_at := coalesce(new.verified_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_revenue_before_update on public.revenues;
create trigger trg_revenue_before_update
  before update on public.revenues
  for each row execute function public.handle_revenue_before_update();

-- 3. Real-Time Inquiry Messaging
create table if not exists public.inquiry_messages (
  id bigint generated by default as identity primary key,
  inquiry_id bigint not null references public.inquiries(id) on delete cascade,
  sender_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sender_role text not null default 'customer' check (sender_role in ('customer', 'agent')),
  sender_name text not null,
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_inquiry_messages_inquiry_id on public.inquiry_messages(inquiry_id, created_at);

alter table public.inquiry_messages enable row level security;

create or replace function public.handle_inquiry_message_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.sender_id := coalesce((select auth.uid()), new.sender_id);
  new.sender_role := case when public.is_agent() then 'agent' else 'customer' end;
  return new;
end;
$$;

drop trigger if exists trg_inquiry_message_before_insert on public.inquiry_messages;
create trigger trg_inquiry_message_before_insert
  before insert on public.inquiry_messages
  for each row execute function public.handle_inquiry_message_insert();

create or replace function public.handle_inquiry_message_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.sender_role = 'agent' then
    update public.inquiries set status = 'responded' where id = new.inquiry_id and status = 'pending';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_inquiry_message_after_insert on public.inquiry_messages;
create trigger trg_inquiry_message_after_insert
  after insert on public.inquiry_messages
  for each row execute function public.handle_inquiry_message_after_insert();

drop policy if exists "inquiry_messages_select_own_or_agent" on public.inquiry_messages;
create policy "inquiry_messages_select_own_or_agent" on public.inquiry_messages
  for select to authenticated
  using (
    public.is_agent() or exists (
      select 1 from public.inquiries i
      where i.id = inquiry_id and i.user_id = (select auth.uid())
    )
  );

drop policy if exists "inquiry_messages_insert_own_or_agent" on public.inquiry_messages;
create policy "inquiry_messages_insert_own_or_agent" on public.inquiry_messages
  for insert to authenticated
  with check (
    public.is_agent() or exists (
      select 1 from public.inquiries i
      where i.id = inquiry_id and i.user_id = (select auth.uid())
    )
  );

-- 4. Viewing Appointments
create table if not exists public.viewing_appointments (
  id bigint generated by default as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  property_id bigint not null references public.properties(id) on delete cascade,
  property_title text not null,
  agent_name text not null,
  client_name text not null,
  client_email text not null,
  client_phone text not null,
  scheduled_at timestamptz not null,
  notes text default '',
  status text not null default 'scheduled' check (status in ('scheduled', 'confirmed', 'completed', 'cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists idx_viewing_appointments_user_id on public.viewing_appointments(user_id);
create index if not exists idx_viewing_appointments_property_id on public.viewing_appointments(property_id);

alter table public.viewing_appointments enable row level security;

drop policy if exists "viewings_select_own_or_agent" on public.viewing_appointments;
create policy "viewings_select_own_or_agent" on public.viewing_appointments
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_agent());

drop policy if exists "viewings_insert_own" on public.viewing_appointments;
create policy "viewings_insert_own" on public.viewing_appointments
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "viewings_update_own_or_agent" on public.viewing_appointments;
create policy "viewings_update_own_or_agent" on public.viewing_appointments
  for update to authenticated
  using (user_id = (select auth.uid()) or public.is_agent())
  with check (
    public.is_agent() or (user_id = (select auth.uid()) and status = 'cancelled')
  );

-- 5. Enable Realtime for live messaging, properties, reservations, and revenues
do $$
begin
  alter publication supabase_realtime add table public.inquiry_messages;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.properties;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.reservations;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.revenues;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.viewing_appointments;
exception when others then null;
end $$;
