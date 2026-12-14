// Vercel Serverless Function: Atomic, Retry-Safe Appointment Email & SMS Notifications
// Keeps all provider & service-role credentials strictly on the server.

const DEFAULT_SUPABASE_URL = 'https://ncthuxfzrzodbffrtwsz.supabase.co';
const DEFAULT_SUPABASE_ANON = 'sb_publishable_wdVj0jZEEaSqnp9oJWK-Yg_aFKLgpoC';
const ALLOWED_EVENTS = new Set([
  'booking_acknowledgement',
  'confirmation',
  'reschedule_requested',
  'rescheduling',
  'cancellation',
  'reminder',
]);
const PENDING_STALE_MS = 60 * 1000;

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
  const reqWhen = appt.reschedule_requested_at ? formatManila(appt.reschedule_requested_at) : null;
  const labels = {
    booking_acknowledgement: {
      subject: `HAVEN Viewing Request Received — ${appt.property_title}`,
      text: `Hello ${appt.client_name}, we received your viewing request for ${appt.property_title} with Agent ${appt.agent_name} on ${when}. Status: ${appt.status}.`,
    },
    confirmation: {
      subject: `HAVEN Viewing Confirmed — ${appt.property_title}`,
      text: `Hello ${appt.client_name}, your viewing for ${appt.property_title} with Agent ${appt.agent_name} on ${when} is confirmed.`,
    },
    reschedule_requested: {
      subject: `HAVEN Reschedule Request Received — ${appt.property_title}`,
      text: `Hello ${appt.client_name}, we received your reschedule request for ${appt.property_title} (currently ${when}) to ${reqWhen || 'a new time'}. Awaiting agent approval.`,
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

function validateEventMatchesState(appt, eventType) {
  if (eventType === 'booking_acknowledgement') return appt.status === 'scheduled' || appt.status === 'confirmed';
  if (eventType === 'confirmation') return appt.status === 'confirmed';
  if (eventType === 'reschedule_requested') {
    return (appt.status === 'scheduled' || appt.status === 'confirmed') && Boolean(appt.reschedule_requested_at);
  }
  if (eventType === 'rescheduling') {
    return (appt.status === 'scheduled' || appt.status === 'confirmed') && !appt.reschedule_requested_at;
  }
  if (eventType === 'cancellation') return appt.status === 'cancelled';
  if (eventType === 'reminder') return appt.status === 'scheduled' || appt.status === 'confirmed';
  return false;
}

function isValidEmailRecipient(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
}

function isValidPhoneRecipient(v) {
  return /^\+?[0-9\s\-()]{7,20}$/.test(String(v || '').trim());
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

  const { appointment_id: appointmentId, event_type: eventType, reconcile_action: reconcileAction } = req.body || {};
  if (!appointmentId || !ALLOWED_EVENTS.has(eventType)) {
    res.status(400).json({ error: 'Valid appointment_id and event_type are required' });
    return;
  }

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

  const [profRes, apptRes] = await Promise.all([
    sbFetch(supabaseUrl, serviceKey, `/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=id,role`),
    sbFetch(supabaseUrl, serviceKey, `/rest/v1/viewing_appointments?id=eq.${encodeURIComponent(appointmentId)}&select=*`),
  ]);

  if (!profRes.ok || !apptRes.ok) {
    res.status(502).json({ error: 'Failed to load authorization or appointment state from database.' });
    return;
  }

  const profile = Array.isArray(profRes.data) ? profRes.data[0] : null;
  const appt = Array.isArray(apptRes.data) ? apptRes.data[0] : null;
  if (!appt) {
    res.status(404).json({ error: 'Appointment not found' });
    return;
  }

  const role = profile?.role;
  const isAdmin = role === 'admin';
  const isAssignedAgent = role === 'agent' && appt.agent_id === user.id;
  const isOwnerCustomer = appt.user_id === user.id && ['booking_acknowledgement', 'reschedule_requested', 'cancellation'].includes(eventType);

  if (!isAdmin && !isAssignedAgent && !isOwnerCustomer) {
    res.status(403).json({ error: 'Not authorized to trigger this notification for the appointment' });
    return;
  }

  if (reconcileAction && !isAdmin) {
    res.status(403).json({ error: 'Only an administrator can reconcile interrupted notifications.' });
    return;
  }

  if (!validateEventMatchesState(appt, eventType)) {
    res.status(409).json({ error: `Appointment status '${appt.status}' does not match event '${eventType}'.` });
    return;
  }

  const msg = buildMessage(appt, eventType);
  const reschedPart = eventType === 'reschedule_requested' ? `:${appt.reschedule_requested_at || ''}` : '';
  const baseKey = `${appt.id}:${eventType}:${appt.scheduled_at}:${appt.status}${reschedPart}`;

  async function processChannel(channel, rawRecipient, validRecipient, senderFn) {
    const idempotencyKey = `${baseKey}:${channel}`;
    const recipient = String(rawRecipient || '').trim();
    const nowIso = new Date().toISOString();

    // Step 1: Atomically claim delivery slot by inserting 'pending'
    const insertRes = await sbFetch(supabaseUrl, serviceKey, '/rest/v1/notification_logs', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        appointment_id: appt.id,
        event_type: eventType,
        channel,
        recipient,
        status: 'pending',
        attempt_count: 1,
        provider: '',
        idempotency_key: idempotencyKey,
        updated_at: nowIso,
      }),
    });

    let claimedRow = Array.isArray(insertRes.data) ? insertRes.data[0] : null;

    if (!insertRes.ok) {
      const existingRes = await sbFetch(
        supabaseUrl,
        serviceKey,
        `/rest/v1/notification_logs?idempotency_key=eq.${encodeURIComponent(idempotencyKey)}&select=*`
      );
      const existing = Array.isArray(existingRes.data) ? existingRes.data[0] : null;
      if (!existingRes.ok || !existing) {
        throw new Error(`Failed to claim or read notification log for ${channel}: ${JSON.stringify(insertRes.data)}`);
      }
      if (existing.status === 'sent') {
        return { ...existing, deduplicated: true };
      }
      if (existing.status === 'pending') {
        const ageMs = Date.now() - new Date(existing.updated_at || existing.created_at).getTime();
        if (!Number.isFinite(ageMs) || ageMs < PENDING_STALE_MS) {
          return { ...existing, deduplicated: true, in_flight: true };
        }
        // Stale pending row from interrupted process or failed final log write:
        // Move to 'needs_reconciliation' WITHOUT blindly resending!
        const stalePatch = await sbFetch(
          supabaseUrl,
          serviceKey,
          `/rest/v1/notification_logs?id=eq.${encodeURIComponent(existing.id)}&status=eq.pending`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({
              status: 'needs_reconciliation',
              error_message: 'Previous delivery attempt did not finish; provider outcome unknown. Reconcile before retrying.',
              updated_at: nowIso,
            }),
          }
        );
        const reconciled = Array.isArray(stalePatch.data) ? stalePatch.data[0] : existing;
        return { ...reconciled, reconciliation_required: true };
      }
      if (existing.status === 'needs_reconciliation') {
        if (!isAdmin || reconcileAction !== 'retry') {
          return { ...existing, reconciliation_required: true };
        }
        const adminClaim = await sbFetch(
          supabaseUrl,
          serviceKey,
          `/rest/v1/notification_logs?id=eq.${encodeURIComponent(existing.id)}&status=eq.needs_reconciliation`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({
              status: 'pending',
              attempt_count: Number(existing.attempt_count || 1) + 1,
              error_message: null,
              recipient,
              updated_at: nowIso,
            }),
          }
        );
        if (!adminClaim.ok) throw new Error(`Failed to claim admin reconciliation retry for ${channel}`);
        claimedRow = Array.isArray(adminClaim.data) ? adminClaim.data[0] : null;
        if (!claimedRow) return { ...existing, reconciliation_required: true };
      } else {
        // Safe retry for 'failed' or 'skipped'
        const retryClaim = await sbFetch(
          supabaseUrl,
          serviceKey,
          `/rest/v1/notification_logs?id=eq.${encodeURIComponent(existing.id)}&status=in.(failed,skipped)`,
          {
            method: 'PATCH',
            headers: { Prefer: 'return=representation' },
            body: JSON.stringify({
              status: 'pending',
              attempt_count: Number(existing.attempt_count || 1) + 1,
              error_message: null,
              recipient,
              updated_at: nowIso,
            }),
          }
        );
        if (!retryClaim.ok) throw new Error(`Failed to claim retry lock for ${channel}`);
        claimedRow = Array.isArray(retryClaim.data) ? retryClaim.data[0] : null;
        if (!claimedRow) return { ...existing, deduplicated: true, in_flight: true };
      }
    }

    // Step 2: Validate recipient & deliver via provider
    const result = validRecipient
      ? await senderFn()
      : { status: 'skipped', provider: channel, error: `Invalid or missing recipient ${channel}` };

    // Step 3: Persist final outcome explicitly
    const updateRes = await sbFetch(
      supabaseUrl,
      serviceKey,
      `/rest/v1/notification_logs?id=eq.${encodeURIComponent(claimedRow.id)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          status: result.status,
          provider: result.provider || '',
          provider_message_id: result.provider_message_id || null,
          error_message: result.error || null,
          updated_at: new Date().toISOString(),
        }),
      }
    );

    if (!updateRes.ok || !Array.isArray(updateRes.data) || !updateRes.data[0]) {
      throw new Error(`Provider returned '${result.status}', but saving notification_logs failed.`);
    }

    return updateRes.data[0];
  }

  try {
    const [emailResult, smsResult] = await Promise.all([
      processChannel('email', appt.client_email, isValidEmailRecipient(appt.client_email), () => sendEmail({ to: appt.client_email, subject: msg.subject, text: msg.text })),
      processChannel('sms', appt.client_phone, isValidPhoneRecipient(appt.client_phone), () => sendSms({ to: appt.client_phone, text: msg.text })),
    ]);

    res.status(200).json({
      ok: emailResult.status === 'sent' || smsResult.status === 'sent',
      email: emailResult,
      sms: smsResult,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Notification persistence error' });
  }
};
