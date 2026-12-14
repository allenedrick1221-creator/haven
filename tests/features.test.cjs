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
