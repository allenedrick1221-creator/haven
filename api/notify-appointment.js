// Vercel Serverless Function: Appointment Email & SMS Notifications
// Keeps all provider & service-role credentials strictly on the server.

const DEFAULT_SUPABASE_URL = 'https://ncthuxfzrzodbffrtwsz.supabase.co';
const DEFAULT_SUPABASE_ANON = 'sb_publishable_wdVj0jZEEaSqnp9oJWK-Yg_aFKLgpoC';

function formatManila(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return String(iso || '');
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Manila',
  }).format(d) + ' PHT';
}

function buildMessage(appt, eventType) {
  const when = formatManila(appt.scheduled_at);
  const labels = {
    booking_acknowledgement: {
      subject: `HAVEN Viewing Request Received — ${appt.property_title}`,
      text: `Hello ${appt.client_name}, we received your viewing request for ${appt.property_title} with Agent ${appt.agent_name} on ${when}. Status: ${appt.status}.`,
    },
    confirmation: {
      subject: `HAVEN Viewing Confirmed — ${appt.property_title}`,
      text: `Hello ${appt.client_name}, your viewing for ${appt.property_title} with Agent ${appt.agent_name} on ${when} is confirmed.`,
    },
    rescheduling: {
      subject: `HAVEN Viewing Rescheduled — ${appt.property_title}`,
      text: `Hello ${appt.client_name}, your viewing for ${appt.property_title} with Agent ${appt.agent_name} has been updated to ${when} (Status: ${appt.status}).`,
    },
    cancellation: {
      subject: `HAVEN Viewing Cancelled — ${appt.property_title}`,
      text: `Hello ${appt.client_name}, your viewing for ${appt.property_title} scheduled for ${when} has been cancelled.`,
    },
    reminder: {
      subject: `HAVEN Viewing Reminder — ${appt.property_title}`,
      text: `Reminder: Your viewing for ${appt.property_title} with Agent ${appt.agent_name} is scheduled for ${when}.`,
    },
  };
  return labels[eventType] || labels.booking_acknowledgement;
}

async function sbFetch(url, key, path, options = {}) {
  const res = await fetch(`${url}${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { ok: res.ok, status: res.status, data: json };
}

async function sendEmail({ to, subject, text }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.NOTIFY_FROM_EMAIL || 'HAVEN Real Estate <notifications@haven.com.ph>';
  if (!apiKey) {
    return { status: 'skipped', provider: 'resend', error: 'RESEND_API_KEY is not configured on the server.' };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { status: 'failed', provider: 'resend', error: data?.message || `HTTP ${res.status}` };
    }
    return { status: 'sent', provider: 'resend', provider_message_id: data?.id || null };
  } catch (err) {
    return { status: 'failed', provider: 'resend', error: err.message || 'Email request failed' };
  }
}

async function sendSms({ to, text }) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;
  if (!sid || !token || !from) {
    return { status: 'skipped', provider: 'twilio', error: 'Twilio SMS credentials are not configured on the server.' };
  }
  try {
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const body = new URLSearchParams({ To: to, From: from, Body: text });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { status: 'failed', provider: 'twilio', error: data?.message || `HTTP ${res.status}` };
    }
    return { status: 'sent', provider: 'twilio', provider_message_id: data?.sid || null };
  } catch (err) {
    return { status: 'failed', provider: 'twilio', error: err.message || 'SMS request failed' };
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON;

  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token' });
    return;
  }

  const { appointment_id: appointmentId, event_type: eventType } = req.body || {};
  if (!appointmentId || !eventType) {
    res.status(400).json({ error: 'appointment_id and event_type are required' });
    return;
  }

  // Verify caller identity with Supabase Auth
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  if (!userRes.ok) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  const user = await userRes.json();

  if (!serviceKey) {
    res.status(503).json({
      ok: false,
      unavailable: true,
      error: 'Server notification service is not configured (SUPABASE_SERVICE_ROLE_KEY missing).',
      email: { status: 'skipped', error: 'Server notification credentials not configured.' },
      sms: { status: 'skipped', error: 'Server notification credentials not configured.' },
    });
    return;
  }

  // Fetch caller role and appointment using service role
  const [profRes, apptRes] = await Promise.all([
    sbFetch(supabaseUrl, serviceKey, `/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=id,role`),
    sbFetch(supabaseUrl, serviceKey, `/rest/v1/viewing_appointments?id=eq.${encodeURIComponent(appointmentId)}&select=*`),
  ]);

  const profile = Array.isArray(profRes.data) ? profRes.data[0] : null;
  const appt = Array.isArray(apptRes.data) ? apptRes.data[0] : null;
  if (!appt) {
    res.status(404).json({ error: 'Appointment not found' });
    return;
  }

  const isStaff = profile && (profile.role === 'agent' || profile.role === 'admin');
  if (!isStaff && appt.user_id !== user.id) {
    res.status(403).json({ error: 'Not authorized to trigger notifications for this appointment' });
    return;
  }

  const msg = buildMessage(appt, eventType);
  const baseKey = `${appt.id}:${eventType}:${appt.scheduled_at}:${appt.status}`;

  async function processChannel(channel, recipient, senderFn) {
    const idempotencyKey = `${baseKey}:${channel}`;
    const existing = await sbFetch(
      supabaseUrl,
      serviceKey,
      `/rest/v1/notification_logs?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=*`
    );
    if (Array.isArray(existing.data) && existing.data.length > 0) {
      return { ...existing.data[0], deduplicated: true };
    }

    const result = recipient
      ? await senderFn()
      : { status: 'skipped', provider: channel, error: `Missing recipient ${channel}` };

    const logRow = {
      appointment_id: appt.id,
      event_type: eventType,
      channel,
      recipient: recipient || '',
      status: result.status,
      provider: result.provider || '',
      provider_message_id: result.provider_message_id || null,
      error_message: result.error || null,
      idempotency_key: idempotencyKey,
    };

    await sbFetch(supabaseUrl, serviceKey, '/rest/v1/notification_logs', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(logRow),
    });

    return logRow;
  }

  const [emailResult, smsResult] = await Promise.all([
    processChannel('email', appt.client_email, () => sendEmail({ to: appt.client_email, subject: msg.subject, text: msg.text })),
    processChannel('sms', appt.client_phone, () => sendSms({ to: appt.client_phone, text: msg.text })),
  ]);

  res.status(200).json({
    ok: emailResult.status === 'sent' || smsResult.status === 'sent',
    email: emailResult,
    sms: smsResult,
  });
};
