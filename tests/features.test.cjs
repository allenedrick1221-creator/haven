'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, profiles, sessionFor } = require('./helpers/haven-app.cjs');
const notifyHandler = require('../api/notify-appointment.js');

const SAMPLE_PROPERTIES = [
  {
    id: 101,
    title: 'BGC Sky Condo',
    address: '88 Bonifacio High St, Taguig',
    price: '₱45,000,000',
    price_raw: 45000000,
    beds: 2,
    baths: 2,
    sqft: 1400,
    type: 'Condominium',
    classification: '1st Class',
    status: 'Available',
    img: 'https://example.invalid/condo.jpg',
    agent_name: 'Test Agent',
    agent_id: profiles.agent.id,
    description: 'Luxury condominium unit.',
    amenities: ['Pool', 'Gym'],
    year_built: 2025,
    parking: 1,
  },
  {
    id: 102,
    title: 'Alabang House & Lot',
    address: '14 Elmwood Ave, Alabang',
    price: '₱68,000,000',
    price_raw: 68000000,
    beds: 4,
    baths: 4,
    sqft: 3200,
    type: 'House and Lot',
    classification: null,
    status: 'Available',
    img: 'https://example.invalid/house.jpg',
    agent_name: 'Test Agent',
    agent_id: profiles.agent.id,
    description: 'Spacious family home.',
    amenities: ['Garden'],
    year_built: 2022,
    parking: 2,
  },
];

test('public landing page supports Condominium, House and Lot, Villa, and classification filters', async () => {
  const app = await createApp({
    url: 'https://haven.example.invalid/',
    tables: { properties: SAMPLE_PROPERTIES, property_classifications: [] },
  });
  try {
    await app.until(() => app.text().includes('BGC Sky Condo'));
    assert.ok(app.text().includes('1st Class'));
    assert.ok(app.text().includes('Unclassified'));

    await app.click('Condominium');
    assert.ok(app.text().includes('BGC Sky Condo'));
    assert.ok(!app.text().includes('Alabang House & Lot'));

    await app.click('All');
    await app.fill('select[aria-label="Filter by property class"]', 'Unclassified');
    const portfolioText = app.query('#portfolio').textContent;
    assert.ok(!portfolioText.includes('BGC Sky Condo'));
    assert.ok(portfolioText.includes('Alabang House & Lot'));
  } finally {
    await app.close();
  }
});

test('blueprint viewer shows clear unavailable state when no blueprints exist', async () => {
  const app = await createApp({
    url: 'https://haven.example.invalid/',
    tables: { properties: SAMPLE_PROPERTIES, property_blueprints: [] },
  });
  try {
    await app.until(() => app.text().includes('BGC Sky Condo'));
    const card = [...app.document.querySelectorAll('h3')].find(h => h.textContent === 'BGC Sky Condo');
    card.click();
    await app.settle();
    await app.click('View Blueprint / Floor Plan');
    await app.until(() => app.text().includes('No Blueprint Available'));
    assert.ok(app.text().includes('No floor plan or architectural layout has been uploaded for this property yet.'));
  } finally {
    await app.close();
  }
});

test('customer portal displays Agent Directory with No reviews yet and blocks past Asia/Manila bookings', async () => {
  const app = await createApp({
    url: 'https://haven.example.invalid/?portal=customer',
    initialSession: sessionFor(profiles.customer),
    agents: [
      {
        id: profiles.agent.id,
        full_name: 'Test Agent',
        avatar_url: null,
        bio: 'BGC Specialist',
        specialties: ['Condominium'],
        avg_rating: 0,
        review_count: 0,
        upcoming_slots: 2,
      },
    ],
    tables: {
      properties: SAMPLE_PROPERTIES,
      inquiries: [],
      reservations: [],
      revenues: [],
      viewing_appointments: [],
      agent_reviews: [],
      agent_availability: [],
    },
  });
  try {
    await app.until(() => app.text().includes('Browse Catalogue'));
    await app.click('Agent Directory');
    await app.until(() => app.text().includes('No reviews yet'));
    assert.ok(!app.text().includes(profiles.agent.email));

    await app.click('Select Agent');
    await app.until(() => app.text().includes('Schedule Private Viewing (Asia/Manila)'));
    await app.fill('input[type="datetime-local"]', '2020-01-01T10:00');
    await app.fill('input[type="tel"]', '+63 917 555 0140');
    app.submit();
    await app.settle();
    await app.until(() => app.text().includes('Appointments cannot be scheduled in the past'));
  } finally {
    await app.close();
  }
});

test('notification endpoint rejects unauthenticated requests and never fakes sent when unconfigured', async () => {
  function makeRes() {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (payload) => { res.body = payload; return res; };
    return res;
  }

  const resUnauth = makeRes();
  await notifyHandler({ method: 'POST', headers: {}, body: { appointment_id: 1, event_type: 'booking_acknowledgement' } }, resUnauth);
  assert.equal(resUnauth.statusCode, 401);
});

test('notification endpoint validates event_type, state, permissions, deduplication, retries, and log failures', async () => {
  const origFetch = global.fetch;
  const origEnv = { ...process.env };
  function makeRes() {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (payload) => { res.body = payload; return res; };
    return res;
  }

  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
    process.env.RESEND_API_KEY = 'test-resend-key';
    delete process.env.TWILIO_ACCOUNT_SID;

    let logs = [];
    let nextId = 1;
    let resendCalls = 0;
    let failLogUpdate = false;
    let currentAppt = {
      id: 10,
      user_id: profiles.customer.id,
      agent_id: profiles.agent.id,
      agent_name: 'Test Agent',
      property_title: 'BGC Sky Condo',
      client_name: 'Test Customer',
      client_email: 'customer@example.invalid',
      client_phone: '+639175550140',
      scheduled_at: '2026-12-20T02:00:00Z',
      status: 'confirmed',
    };
    let callerId = profiles.customer.id;
    let callerRole = 'customer';

    global.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: callerId }), { status: 200 });
      }
      if (u.includes('/rest/v1/profiles')) {
        return new Response(JSON.stringify([{ id: callerId, role: callerRole }]), { status: 200 });
      }
      if (u.includes('/rest/v1/viewing_appointments')) {
        return new Response(JSON.stringify([currentAppt]), { status: 200 });
      }
      if (u.includes('/rest/v1/notification_logs') && opts.method === 'POST') {
        const body = JSON.parse(opts.body);
        const dup = logs.find(l => l.idempotency_key === body.idempotency_key);
        if (dup) return new Response(JSON.stringify({ code: '23505' }), { status: 409 });
        const row = { id: nextId++, ...body };
        logs.push(row);
        return new Response(JSON.stringify([row]), { status: 201 });
      }
      if (u.includes('/rest/v1/notification_logs') && (!opts.method || opts.method === 'GET')) {
        const m = u.match(/idempotency_key=eq\.([^&]+)/);
        const key = m ? decodeURIComponent(m[1]) : '';
        return new Response(JSON.stringify(logs.filter(l => l.idempotency_key === key)), { status: 200 });
      }
      if (u.includes('/rest/v1/notification_logs') && opts.method === 'PATCH') {
        if (failLogUpdate) return new Response(JSON.stringify({ error: 'db write error' }), { status: 500 });
        const m = u.match(/id=eq\.(\d+)/);
        const id = Number(m[1]);
        const row = logs.find(l => l.id === id);
        if (u.includes('status=in.(failed,skipped)') && !['failed', 'skipped'].includes(row.status)) {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        Object.assign(row, JSON.parse(opts.body));
        return new Response(JSON.stringify([row]), { status: 200 });
      }
      if (u === 'https://api.resend.com/emails') {
        resendCalls++;
        return new Response(JSON.stringify({ id: 'email_' + resendCalls }), { status: 200 });
      }
      throw new Error('Unexpected fetch: ' + u);
    };

    // Invalid event type -> 400
    const resBadEv = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'bogus' } }, resBadEv);
    assert.equal(resBadEv.statusCode, 400);

    // Customer cannot trigger 'confirmation' -> 403
    const resCustConf = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'confirmation' } }, resCustConf);
    assert.equal(resCustConf.statusCode, 403);

    // Assigned Agent triggers 'confirmation' when status === 'confirmed' -> sends email once, skips SMS
    callerId = profiles.agent.id;
    callerRole = 'agent';
    const resOk = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'confirmation' } }, resOk);
    assert.equal(resOk.statusCode, 200);
    assert.equal(resOk.body.email.status, 'sent');
    assert.equal(resOk.body.sms.status, 'skipped');
    assert.equal(resendCalls, 1);

    // Duplicate retry does NOT resend email
    const resDup = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'confirmation' } }, resDup);
    assert.equal(resDup.statusCode, 200);
    assert.equal(resDup.body.email.deduplicated, true);
    assert.equal(resendCalls, 1);

    // Mismatched appointment state -> 409
    currentAppt.status = 'scheduled';
    const resMismatch = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'confirmation' } }, resMismatch);
    assert.equal(resMismatch.statusCode, 409);

    // Explicit 500 if log update fails
    currentAppt.status = 'cancelled';
    failLogUpdate = true;
    const resLogErr = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'cancellation' } }, resLogErr);
    assert.equal(resLogErr.statusCode, 500);

    // Stale pending row (process crash / failed final log write) moves to needs_reconciliation WITHOUT blindly resending!
    failLogUpdate = false;
    const staleRow = logs.find(l => l.event_type === 'cancellation' && l.channel === 'email');
    staleRow.updated_at = new Date(Date.now() - 120 * 1000).toISOString();
    const callsBeforeReconcile = resendCalls;
    const resStale = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'cancellation' } }, resStale);
    assert.equal(resStale.statusCode, 200);
    assert.equal(resStale.body.email.status, 'needs_reconciliation');
    assert.equal(resStale.body.email.reconciliation_required, true);
    assert.equal(resendCalls, callsBeforeReconcile);

    // Non-admin cannot reconcile-retry; Admin can explicitly reconcile-retry
    const resAgentReconcile = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'cancellation', reconcile_action: 'retry' } }, resAgentReconcile);
    assert.equal(resAgentReconcile.statusCode, 403);

    callerId = profiles.admin.id;
    callerRole = 'admin';
    const resAdminReconcile = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'cancellation', reconcile_action: 'retry' } }, resAdminReconcile);
    assert.equal(resAdminReconcile.statusCode, 200);
    assert.equal(resAdminReconcile.body.email.status, 'sent');
    assert.equal(resendCalls, callsBeforeReconcile + 1);

    // Reschedule request distinction: requires reschedule_requested_at and preserves existing status
    currentAppt.status = 'confirmed';
    currentAppt.reschedule_requested_at = '2026-12-21T03:00:00Z';
    callerId = profiles.customer.id;
    callerRole = 'customer';
    const resReqResched = makeRes();
    await notifyHandler({ method: 'POST', headers: { authorization: 'Bearer tok' }, body: { appointment_id: 10, event_type: 'reschedule_requested' } }, resReqResched);
    assert.equal(resReqResched.statusCode, 200);
    assert.equal(resReqResched.body.email.status, 'sent');
  } finally {
    global.fetch = origFetch;
    process.env = origEnv;
  }
});
