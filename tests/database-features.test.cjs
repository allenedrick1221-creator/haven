'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const repoRoot = path.resolve(__dirname, '..');

async function createHavenDb() {
  const db = new PGlite();
  await db.exec(`
    create schema if not exists auth;
    create table auth.users (
      id uuid primary key,
      email text unique,
      raw_user_meta_data jsonb default '{}'::jsonb,
      email_confirmed_at timestamptz default now(),
      created_at timestamptz default now()
    );
    create or replace function auth.uid() returns uuid
    language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create or replace function auth.role() returns text
    language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon');
    $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
    end $$;
    create schema if not exists storage;
    create table if not exists storage.buckets (
      id text primary key,
      name text not null,
      public boolean not null default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    create table if not exists storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text not null references storage.buckets(id),
      name text not null,
      owner uuid
    );
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select on storage.objects to anon, authenticated;
    grant insert, update, delete on storage.objects to authenticated;
    grant usage on schema public to anon, authenticated;
  `);

  const migrations = [
    'supabase/migrations/001_haven_schema_rls.sql',
    'supabase/migrations/002_seed_properties.sql',
    'supabase/migrations/003_haven_v3_upgrade.sql',
    'supabase/migrations/20261214030919_haven_admin_access.sql',
    'supabase/migrations/20261214120000_haven_full_features.sql',
  ];
  for (const rel of migrations) {
    const sql = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    await db.exec(sql);
  }
  return db;
}

async function asRole(db, role, userId, fn) {
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role};`);
    if (userId) {
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
    } else {
      await db.exec("select set_config('request.jwt.claim.sub', '', true)");
    }
    const res = await fn();
    await db.exec('commit');
    return res;
  } catch (err) {
    await db.exec('rollback');
    throw err;
  }
}

test('full migration chain applies cleanly and supports 0, 1, and multiple agents in haven_list_agents()', async () => {
  const db = await createHavenDb();
  try {
    // 0 agents
    const r0 = await asRole(db, 'anon', null, () => db.query('select public.haven_list_agents() as agents'));
    assert.deepEqual(r0.rows[0].agents, []);

    // Add 2 agents + 1 customer + 1 admin
    const custId = '11111111-1111-4111-8111-111111111111';
    const ag1Id = '22222222-2222-4222-8222-222222222222';
    const ag2Id = '22222222-2222-4222-8222-222222222223';
    const admId = '33333333-3333-4333-8333-333333333333';

    await db.query(`
      insert into auth.users (id, email, raw_user_meta_data) values
      ($1, 'cust@example.invalid', '{"full_name":"Cust One"}'::jsonb),
      ($2, 'ag1@example.invalid', '{"full_name":"Agent Alpha"}'::jsonb),
      ($3, 'ag2@example.invalid', '{"full_name":"Agent Beta"}'::jsonb),
      ($4, 'adm@example.invalid', '{"full_name":"Admin Root"}'::jsonb)
    `, [custId, ag1Id, ag2Id, admId]);

    await db.query("update public.profiles set role = 'agent' where id = $1", [ag1Id]);
    const r1 = await asRole(db, 'anon', null, () => db.query('select public.haven_list_agents() as agents'));
    assert.equal(r1.rows[0].agents.length, 1);
    assert.equal(r1.rows[0].agents[0].full_name, 'Agent Alpha');
    assert.equal(r1.rows[0].agents[0].email, undefined);

    await db.query("update public.profiles set role = 'agent' where id = $1", [ag2Id]);
    const r2 = await asRole(db, 'anon', null, () => db.query('select public.haven_list_agents() as agents'));
    assert.equal(r2.rows[0].agents.length, 2);

    // Anon and authenticated reads on availability with is_available = false must not fail with haven_private permission error
    await db.query(`
      insert into public.agent_availability (agent_id, slot_start, slot_end, is_available)
      values ($1, now() + interval '2 days', now() + interval '2 days 4 hours', false)
    `, [ag1Id]);
    const availAnon = await asRole(db, 'anon', null, () => db.query('select * from public.agent_availability'));
    assert.equal(availAnon.rows.length, 0);
  } finally {
    await db.close();
  }
});

test('appointment authorization, scheduling validation, rating eligibility, and blueprint RLS', async () => {
  const db = await createHavenDb();
  try {
    const custId = '11111111-1111-4111-8111-111111111111';
    const ag1Id = '22222222-2222-4222-8222-222222222222';
    const ag2Id = '22222222-2222-4222-8222-222222222223';
    const admId = '33333333-3333-4333-8333-333333333333';

    await db.query(`
      insert into auth.users (id, email, raw_user_meta_data) values
      ($1, 'cust@example.invalid', '{"full_name":"Cust One"}'::jsonb),
      ($2, 'ag1@example.invalid', '{"full_name":"Agent Alpha"}'::jsonb),
      ($3, 'ag2@example.invalid', '{"full_name":"Agent Beta"}'::jsonb),
      ($4, 'adm@example.invalid', '{"full_name":"Admin Root"}'::jsonb)
    `, [custId, ag1Id, ag2Id, admId]);
    await db.query("update public.profiles set role = 'agent' where id in ($1, $2)", [ag1Id, ag2Id]);
    await db.query("update public.profiles set role = 'admin' where id = $1", [admId]);

    // Blueprint RLS: customer cannot insert, agent can
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query(
        "insert into public.property_blueprints (property_id, title, file_path, file_url, mime_type, file_size) values (1, 'Hack', 'p', 'u', 'application/pdf', 100)"
      ))
    );
    await asRole(db, 'authenticated', ag1Id, () => db.query(
      "insert into public.property_blueprints (property_id, title, file_path, file_url, mime_type, file_size) values (1, 'Floor 1', 'p1', 'https://example.invalid/p1.pdf', 'application/pdf', 1024)"
    ));

    // Agent 1 sets availability window
    await asRole(db, 'authenticated', ag1Id, () => db.query(`
      insert into public.agent_availability (agent_id, slot_start, slot_end, is_available)
      values ($1, now() + interval '1 day', now() + interval '1 day 4 hours', true)
    `, [ag1Id]));

    // Customer cannot insert status='completed'
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query(`
        insert into public.viewing_appointments (user_id, property_id, property_title, agent_id, agent_name, client_name, client_email, client_phone, scheduled_at, status)
        values ($1, 1, 'The Meridian Penthouse', $2, 'Agent Alpha', 'Cust One', 'cust@example.invalid', '0917', now() + interval '1 day 1 hour', 'completed')
      `, [custId, ag1Id]))
    );

    // Past booking rejected
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query(`
        insert into public.viewing_appointments (user_id, property_id, property_title, agent_id, agent_name, client_name, client_email, client_phone, scheduled_at)
        values ($1, 1, 'The Meridian Penthouse', $2, 'Agent Alpha', 'Cust One', 'cust@example.invalid', '0917', now() - interval '1 hour')
      `, [custId, ag1Id]))
    );

    // Outside availability window rejected
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query(`
        insert into public.viewing_appointments (user_id, property_id, property_title, agent_id, agent_name, client_name, client_email, client_phone, scheduled_at)
        values ($1, 1, 'The Meridian Penthouse', $2, 'Agent Alpha', 'Cust One', 'cust@example.invalid', '0917', now() + interval '3 days')
      `, [custId, ag1Id]))
    );

    // Valid booking succeeds
    const ins = await asRole(db, 'authenticated', custId, () => db.query(`
      insert into public.viewing_appointments (user_id, property_id, property_title, agent_id, agent_name, client_name, client_email, client_phone, scheduled_at)
      values ($1, 1, 'The Meridian Penthouse', $2, 'Agent Alpha', 'Cust One', 'cust@example.invalid', '0917', now() + interval '1 day 1 hour')
      returning id
    `, [custId, ag1Id]));
    const apptId = ins.rows[0].id;

    // Overlapping booking rejected
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query(`
        insert into public.viewing_appointments (user_id, property_id, property_title, agent_id, agent_name, client_name, client_email, client_phone, scheduled_at)
        values ($1, 1, 'The Meridian Penthouse', $2, 'Agent Alpha', 'Cust One', 'cust@example.invalid', '0917', now() + interval '1 day 1 hour 30 minutes')
      `, [custId, ag1Id]))
    );

    // Customer cannot self-complete or confirm
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query("update public.viewing_appointments set status = 'completed' where id = $1", [apptId]))
    );

    // Unassigned Agent 2 cannot see or update Agent 1's appointment
    const ag2View = await asRole(db, 'authenticated', ag2Id, () => db.query('select * from public.viewing_appointments where id = $1', [apptId]));
    assert.equal(ag2View.rows.length, 0);

    // Rating before completion rejected
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query('insert into public.agent_reviews (agent_id, customer_id, appointment_id, rating) values ($1, $2, $3, 5)', [ag1Id, custId, apptId]))
    );

    // Assigned Agent 1 confirms and completes appointment
    await asRole(db, 'authenticated', ag1Id, () => db.query("update public.viewing_appointments set status = 'confirmed' where id = $1", [apptId]));
    await asRole(db, 'authenticated', ag1Id, () => db.query("update public.viewing_appointments set status = 'completed' where id = $1", [apptId]));

    // Customer can rate once, duplicate blocked
    await asRole(db, 'authenticated', custId, () => db.query("insert into public.agent_reviews (agent_id, customer_id, appointment_id, rating, review_text) values ($1, $2, $3, 5, 'Great tour')", [ag1Id, custId, apptId]));
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query('insert into public.agent_reviews (agent_id, customer_id, appointment_id, rating) values ($1, $2, $3, 4)', [ag1Id, custId, apptId]))
    );

    // Admin can oversee all appointments and haven_list_agents reflects 5.0 rating
    const admView = await asRole(db, 'authenticated', admId, () => db.query('select * from public.viewing_appointments where id = $1', [apptId]));
    assert.equal(admView.rows.length, 1);
    const agList = await asRole(db, 'anon', null, () => db.query('select public.haven_list_agents() as agents'));
    const ag1Summary = agList.rows[0].agents.find(a => a.id === ag1Id);
    assert.equal(Number(ag1Summary.avg_rating), 5);
    assert.equal(Number(ag1Summary.review_count), 1);

    // Confirmed-appointment rescheduling regression:
    // Customer books a second appointment, Agent confirms it, Customer requests reschedule preserving status='confirmed'
    const ins2 = await asRole(db, 'authenticated', custId, () => db.query(`
      insert into public.viewing_appointments (user_id, property_id, property_title, agent_id, agent_name, client_name, client_email, client_phone, scheduled_at)
      values ($1, 1, 'The Meridian Penthouse', $2, 'Agent Alpha', 'Cust One', 'cust@example.invalid', '0917', now() + interval '1 day 2 hours')
      returning id
    `, [custId, ag1Id]));
    const appt2Id = ins2.rows[0].id;
    await asRole(db, 'authenticated', ag1Id, () => db.query("update public.viewing_appointments set status = 'confirmed' where id = $1", [appt2Id]));
    await asRole(db, 'authenticated', custId, () => db.query(
      "update public.viewing_appointments set reschedule_requested_at = now() + interval '1 day 2 hours 30 minutes', reschedule_reason = 'Flight delay' where id = $1",
      [appt2Id]
    ));
    const afterReq = await asRole(db, 'authenticated', custId, () => db.query('select status, reschedule_requested_at from public.viewing_appointments where id = $1', [appt2Id]));
    assert.equal(afterReq.rows[0].status, 'confirmed');
    assert.ok(afterReq.rows[0].reschedule_requested_at);

    // Notification logs RLS: booking customer, assigned agent, and admin can read; unassigned agent ag2 cannot
    await db.query(`
      insert into public.notification_logs (appointment_id, event_type, channel, recipient, status, idempotency_key)
      values ($1, 'reschedule_requested', 'email', 'cust@example.invalid', 'sent', 'test-key-1')
    `, [appt2Id]);
    const logCust = await asRole(db, 'authenticated', custId, () => db.query('select * from public.notification_logs where appointment_id = $1', [appt2Id]));
    const logAg1 = await asRole(db, 'authenticated', ag1Id, () => db.query('select * from public.notification_logs where appointment_id = $1', [appt2Id]));
    const logAg2 = await asRole(db, 'authenticated', ag2Id, () => db.query('select * from public.notification_logs where appointment_id = $1', [appt2Id]));
    const logAdm = await asRole(db, 'authenticated', admId, () => db.query('select * from public.notification_logs where appointment_id = $1', [appt2Id]));
    assert.equal(logCust.rows.length, 1);
    assert.equal(logAg1.rows.length, 1);
    assert.equal(logAg2.rows.length, 0);
    assert.equal(logAdm.rows.length, 1);

    // Blueprint storage RLS: customer cannot upload, agent can upload, anon can read
    await assert.rejects(
      asRole(db, 'authenticated', custId, () => db.query("insert into storage.objects (bucket_id, name) values ('property-blueprints', 'property-1/hack.pdf')"))
    );
    await asRole(db, 'authenticated', ag1Id, () => db.query("insert into storage.objects (bucket_id, name) values ('property-blueprints', 'property-1/plan.pdf')"));
    const anonObj = await asRole(db, 'anon', null, () => db.query("select name from storage.objects where bucket_id = 'property-blueprints'"));
    assert.equal(anonObj.rows.length, 1);
  } finally {
    await db.close();
  }
});
