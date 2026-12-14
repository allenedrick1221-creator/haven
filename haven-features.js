// HAVEN Real Estate: Extended Feature Modules
// Property Classification, Blueprints, Agent Directory, Ratings, Asia/Manila Scheduling, & Notification Status.

const HAVEN_PROPERTY_TYPES = ['Condominium', 'House and Lot', 'Villa'];
const HAVEN_CLASSIFICATIONS = ['1st Class', '2nd Class', '3rd Class'];
const HAVEN_BLUEPRINT_MIMES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
const HAVEN_BLUEPRINT_MAX_BYTES = 15 * 1024 * 1024; // 15 MB

function havenSupportsClassification(type) {
  return ['Condominium', 'House and Lot', 'Apartment', 'Penthouse', 'Townhouse'].includes(String(type || ''));
}

function havenTypeFilterOptions(properties) {
  const base = ['All', ...HAVEN_PROPERTY_TYPES];
  const extras = [];
  for (const p of properties || []) {
    if (p?.type && !base.includes(p.type) && !extras.includes(p.type)) {
      extras.push(p.type);
    }
  }
  return [...base, ...extras];
}

function havenFormatManila(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Manila',
  }).format(d) + ' PHT';
}

function havenManilaNowInputMin() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  const hr = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hr}:${get('minute')}`;
}

function havenManilaInputToIso(localValue) {
  if (!localValue) return '';
  // Treat datetime-local input explicitly as Asia/Manila (+08:00)
  const clean = String(localValue).trim();
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(clean)) return new Date(clean).toISOString();
  const withSec = clean.length === 16 ? `${clean}:00` : clean;
  const d = new Date(`${withSec}+08:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

const HAVEN_EXT_API = {
  async fetchClassifications() {
    const c = reqClient();
    const { data, error } = await c.from('property_classifications').select('*').order('code', { ascending: true });
    if (error) return [];
    return data || [];
  },
  async saveClassification(code, label, description) {
    const c = reqClient();
    const { data, error } = await c
      .from('property_classifications')
      .upsert([{ code, label: label.trim() || code, description: description.trim(), updated_at: new Date().toISOString() }], { onConflict: 'code' })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  async fetchBlueprints(propertyId) {
    const c = reqClient();
    const { data, error } = await c
      .from('property_blueprints')
      .select('*')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },
  async uploadBlueprint(propertyId, title, file) {
    if (!file) throw new Error('Please choose a PDF or image file.');
    if (!HAVEN_BLUEPRINT_MIMES.includes(file.type)) {
      throw new Error('Unsupported file format. Upload a PDF, PNG, JPEG, or WebP file.');
    }
    if (file.size <= 0 || file.size > HAVEN_BLUEPRINT_MAX_BYTES) {
      throw new Error('Blueprint file must be between 1 byte and 15 MB.');
    }
    const c = reqClient();
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
    const filePath = `property-${propertyId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error: upErr } = await c.storage.from('property-blueprints').upload(filePath, file, {
      contentType: file.type,
      upsert: false,
    });
    if (upErr) throw new Error(upErr.message || 'Storage upload failed.');
    const { data: pub } = c.storage.from('property-blueprints').getPublicUrl(filePath);
    const fileUrl = pub?.publicUrl || '';
    const { data, error } = await c
      .from('property_blueprints')
      .insert([{
        property_id: propertyId,
        title: title.trim() || file.name,
        file_path: filePath,
        file_url: fileUrl,
        mime_type: file.type,
        file_size: file.size,
      }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  async deleteBlueprint(bp) {
    const c = reqClient();
    if (bp.file_path) {
      await c.storage.from('property-blueprints').remove([bp.file_path]).catch(() => {});
    }
    const { error } = await c.from('property_blueprints').delete().eq('id', bp.id);
    if (error) throw new Error(error.message);
  },
  async listAgents() {
    const c = reqClient();
    const { data, error } = await c.rpc('haven_list_agents');
    if (error) return [];
    return Array.isArray(data) ? data : [];
  },
  async fetchAgentAvailability(agentId) {
    const c = reqClient();
    let q = c.from('agent_availability').select('*').order('slot_start', { ascending: true });
    if (agentId) q = q.eq('agent_id', agentId);
    const { data, error } = await q;
    if (error) return [];
    return data || [];
  },
  async createAvailabilitySlot(agentId, slotStartIso, slotEndIso, notes) {
    const c = reqClient();
    const { data, error } = await c
      .from('agent_availability')
      .insert([{ agent_id: agentId, slot_start: slotStartIso, slot_end: slotEndIso, is_available: true, notes: (notes || '').trim() }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  async toggleAvailabilitySlot(id, isAvailable) {
    const c = reqClient();
    const { data, error } = await c
      .from('agent_availability')
      .update({ is_available: isAvailable })
      .eq('id', id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  async deleteAvailabilitySlot(id) {
    const c = reqClient();
    const { error } = await c.from('agent_availability').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
  async requestReschedule(appointmentId, newIso, reason) {
    const c = reqClient();
    const { data, error } = await c
      .from('viewing_appointments')
      .update({
        reschedule_requested_at: newIso,
        reschedule_reason: (reason || '').trim(),
        status: 'scheduled',
      })
      .eq('id', appointmentId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  async applyReschedule(appointmentId, newIso) {
    const c = reqClient();
    const { data, error } = await c
      .from('viewing_appointments')
      .update({
        scheduled_at: newIso,
        reschedule_requested_at: null,
        reschedule_reason: '',
        status: 'confirmed',
      })
      .eq('id', appointmentId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  async fetchMyReviews() {
    const c = reqClient();
    const { data, error } = await c.from('agent_reviews').select('*').order('created_at', { ascending: false });
    if (error) return [];
    return data || [];
  },
  async submitAgentReview({ agentId, appointmentId, rating, reviewText }) {
    const c = reqClient();
    const { data, error } = await c
      .from('agent_reviews')
      .insert([{
        agent_id: agentId,
        appointment_id: appointmentId,
        rating: Number(rating),
        review_text: (reviewText || '').trim(),
      }])
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  },
  async fetchNotificationLogs(appointmentIds) {
    if (!appointmentIds || appointmentIds.length === 0) return [];
    const c = reqClient();
    const { data, error } = await c
      .from('notification_logs')
      .select('*')
      .in('appointment_id', appointmentIds)
      .order('created_at', { ascending: false });
    if (error) return [];
    return data || [];
  },
  async triggerNotification(appointmentId, eventType) {
    try {
      const c = reqClient();
      const { data: sess } = await c.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) return { ok: false, error: 'No active session' };
      const res = await fetch('/api/notify-appointment', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ appointment_id: appointmentId, event_type: eventType }),
      });
      const json = await res.json().catch(() => ({}));
      return json;
    } catch (err) {
      return { ok: false, error: err.message || 'Notification request failed' };
    }
  },
};

function ClassificationBadge({ property, descriptions }) {
  if (!havenSupportsClassification(property?.type) && !property?.classification) return null;
  const cls = property?.classification;
  const info = (descriptions || []).find((d) => d.code === cls);
  if (!cls) {
    return element('span', {
      className: 'text-xs px-2 py-0.5 rounded border',
      style: { background: 'rgba(217,119,6,0.12)', borderColor: '#78350f', color: '#fbbf24' },
      title: 'Existing record pending administrator classification review',
    }, 'Unclassified');
  }
  return element('span', {
    className: 'text-xs px-2 py-0.5 rounded border',
    style: { background: 'rgba(201,169,110,0.12)', borderColor: '#5c4b2c', color: '#c9a96e' },
    title: info?.description || cls,
  }, cls);
}

function BlueprintViewerModal({ property, onClose }) {
  const [blueprints, setBlueprints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    HAVEN_EXT_API.fetchBlueprints(property.id)
      .then((rows) => { if (!cancelled) { setBlueprints(rows); setActiveIdx(0); setZoom(1); } })
      .catch((err) => { if (!cancelled) setError(err.message || 'Unable to load blueprints.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [property.id]);

  const active = blueprints[activeIdx] || null;
  const isPdf = active && active.mime_type === 'application/pdf';

  return element('div', {
    className: 'fixed inset-0 z-50 flex items-center justify-center p-4',
    style: { background: 'rgba(0,0,0,0.88)', backdropFilter: 'blur(6px)' },
    onClick: (e) => e.target === e.currentTarget && onClose(),
  },
    element('div', { className: 'w-full max-w-4xl max-h-[92vh] rounded-xl border flex flex-col overflow-hidden', style: { background: '#111111', borderColor: '#2a2418' } },
      element('div', { className: 'flex items-center justify-between px-5 py-4 border-b', style: { borderColor: '#2a2418' } },
        element('div', null,
          element('p', { className: 'text-xs uppercase tracking-widest', style: { color: '#c9a96e' } }, 'Property Blueprints & Floor Plans'),
          element('h3', { className: 'text-lg', style: { fontFamily: "'DM Serif Display', serif", color: '#f0e6c8' } }, property.title)),
        element('button', { type: 'button', onClick: onClose, 'aria-label': 'Close blueprint viewer', className: 'w-8 h-8 rounded-full border flex items-center justify-center', style: { borderColor: '#2a2418', color: '#c9a96e' } }, '\u2715')),
      element('div', { className: 'p-5 overflow-y-auto flex-1' },
        loading && element('p', { className: 'text-sm py-12 text-center', style: { color: '#7a6e58' } }, 'Loading blueprints\u2026'),
        !loading && error && element('p', { className: 'text-sm py-8 text-center text-red-400' }, error),
        !loading && !error && blueprints.length === 0 && element('div', { className: 'py-12 text-center border rounded-lg', style: { borderColor: '#2a2418', background: '#0d0d0d' } },
          element('p', { className: 'text-sm font-medium mb-1', style: { color: '#f0e6c8' } }, 'No Blueprint Available'),
          element('p', { className: 'text-xs', style: { color: '#7a6e58' } }, 'No floor plan or architectural layout has been uploaded for this property yet.')),
        !loading && !error && active && element(fragment, null,
          blueprints.length > 1 && element('div', { className: 'flex flex-wrap gap-2 mb-4' },
            blueprints.map((bp, i) => element('button', {
              key: bp.id, type: 'button',
              onClick: () => { setActiveIdx(i); setZoom(1); },
              className: 'px-3 py-1.5 rounded text-xs border',
              style: { borderColor: i === activeIdx ? '#c9a96e' : '#2a2418', background: i === activeIdx ? '#c9a96e' : '#1a1a1a', color: i === activeIdx ? '#0a0a0a' : '#f0e6c8' },
            }, bp.title))),
          element('div', { className: 'flex flex-wrap items-center justify-between gap-2 mb-3' },
            element('p', { className: 'text-xs', style: { color: '#a09080' } }, `${active.title} (${active.mime_type})`),
            element('div', { className: 'flex items-center gap-2' },
              !isPdf && element(fragment, null,
                element('button', { type: 'button', onClick: () => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2))), className: 'px-2.5 py-1 rounded text-xs border', style: { borderColor: '#2a2418', color: '#f0e6c8' } }, 'Zoom -'),
                element('span', { className: 'text-xs', style: { color: '#c9a96e' } }, `${Math.round(zoom * 100)}%`),
                element('button', { type: 'button', onClick: () => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2))), className: 'px-2.5 py-1 rounded text-xs border', style: { borderColor: '#2a2418', color: '#f0e6c8' } }, 'Zoom +'),
                element('button', { type: 'button', onClick: () => setZoom(1), className: 'px-2.5 py-1 rounded text-xs border', style: { borderColor: '#2a2418', color: '#7a6e58' } }, 'Reset')),
              element('a', { href: active.file_url, target: '_blank', rel: 'noopener noreferrer', className: 'px-3 py-1 rounded text-xs font-semibold', style: { background: '#c9a96e', color: '#0a0a0a' } }, 'Open Original'))),
          isPdf
            ? element('iframe', { src: active.file_url, title: active.title, className: 'w-full rounded border', style: { height: '60vh', borderColor: '#2a2418', background: '#1a1a1a' } })
            : element('div', { className: 'overflow-auto rounded border flex items-center justify-center p-4', style: { maxHeight: '60vh', borderColor: '#2a2418', background: '#0a0a0a' } },
                element('img', { src: active.file_url, alt: active.title, style: { transform: `scale(${zoom})`, transformOrigin: 'center center', transition: 'transform 150ms ease', maxWidth: '100%', maxHeight: '55vh' } }))))));
}

function BlueprintManagerModal({ property, onClose }) {
  const [blueprints, setBlueprints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    setLoading(true);
    try { setBlueprints(await HAVEN_EXT_API.fetchBlueprints(property.id)); }
    catch (e) { setErr(e.message || 'Could not load blueprints.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [property.id]);

  async function handleUpload(e) {
    e.preventDefault(); setErr('');
    if (!file) { setErr('Choose a PDF, PNG, JPEG, or WebP blueprint file.'); return; }
    setBusy(true);
    try {
      await HAVEN_EXT_API.uploadBlueprint(property.id, title || file.name, file);
      setTitle(''); setFile(null);
      await load();
    } catch (ex) { setErr(ex.message || 'Upload failed.'); }
    finally { setBusy(false); }
  }

  return element('div', {
    className: 'fixed inset-0 z-50 flex items-center justify-center p-4',
    style: { background: 'rgba(0,0,0,0.85)' },
    onClick: (e) => e.target === e.currentTarget && onClose(),
  },
    element('div', { className: 'w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border p-6 flex flex-col gap-4', style: { background: '#111111', borderColor: '#2a2418' } },
      element('div', { className: 'flex items-center justify-between' },
        element('div', null,
          element('p', { className: 'text-xs uppercase tracking-widest', style: { color: '#c9a96e' } }, 'Manage Blueprints'),
          element('h3', { className: 'text-lg', style: { fontFamily: "'DM Serif Display', serif", color: '#f0e6c8' } }, property.title)),
        element('button', { type: 'button', onClick: onClose, style: { color: '#7a6e58' } }, '\u2715')),
      element('form', { onSubmit: handleUpload, className: 'p-4 rounded-lg border flex flex-col gap-3', style: { background: '#161616', borderColor: '#2a2418' } },
        element('input', { type: 'text', placeholder: 'Floor plan title (e.g. Ground Floor Layout)', value: title, onChange: (e) => setTitle(e.target.value), className: 'w-full px-3 py-2 rounded text-xs border', style: { borderColor: '#2a2418', background: '#111111', color: '#f0e6c8' } }),
        element('input', { type: 'file', accept: '.pdf,image/png,image/jpeg,image/webp', onChange: (e) => setFile(e.target.files?.[0] || null), className: 'text-xs', style: { color: '#a09080' } }),
        err && element('p', { className: 'text-xs text-red-400' }, err),
        element('button', { type: 'submit', disabled: busy, className: 'py-2 rounded text-xs font-semibold', style: { background: '#c9a96e', color: '#0a0a0a' } }, busy ? 'Uploading\u2026' : 'Upload Blueprint')),
      loading ? element('p', { className: 'text-xs', style: { color: '#7a6e58' } }, 'Loading\u2026')
      : blueprints.length === 0 ? element('p', { className: 'text-xs', style: { color: '#7a6e58' } }, 'No blueprints uploaded for this listing yet.')
      : element('div', { className: 'flex flex-col gap-2' },
          blueprints.map((bp) => element('div', { key: bp.id, className: 'flex items-center justify-between gap-3 p-3 rounded border', style: { background: '#1a1a1a', borderColor: '#2a2418' } },
            element('div', { className: 'min-w-0' },
              element('p', { className: 'text-xs font-semibold truncate', style: { color: '#f0e6c8' } }, bp.title),
              element('p', { className: 'text-xs', style: { color: '#7a6e58' } }, `${bp.mime_type} \u00B7 ${Math.round((bp.file_size || 0) / 1024)} KB`)),
            element('div', { className: 'flex gap-2 flex-shrink-0' },
              element('a', { href: bp.file_url, target: '_blank', rel: 'noopener noreferrer', className: 'px-2.5 py-1 rounded text-xs border', style: { borderColor: '#2a2418', color: '#c9a96e' } }, 'View'),
              element('button', { type: 'button', onClick: async () => { await HAVEN_EXT_API.deleteBlueprint(bp); await load(); }, className: 'px-2.5 py-1 rounded text-xs border', style: { borderColor: '#63292d', color: '#f87171' } }, 'Delete')))))));
}

function HavenAgentDirectory({ agents, selectedAgentId, onSelectAgent }) {
  if (!agents || agents.length === 0) {
    return element('div', { className: 'p-8 rounded-lg border text-center', style: { background: '#111111', borderColor: '#2a2418' } },
      element('p', { className: 'text-sm font-medium mb-1', style: { color: '#f0e6c8' } }, 'No Assigned Agents Available'),
      element('p', { className: 'text-xs', style: { color: '#7a6e58' } }, 'Agents appear here once an administrator assigns the Agent role to an account.'));
  }
  return element('div', { className: 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4' },
    agents.map((ag) => {
      const selected = selectedAgentId === ag.id;
      const initials = String(ag.full_name || 'A').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
      const reviewText = Number(ag.review_count || 0) > 0
        ? `\u2605 ${Number(ag.avg_rating).toFixed(1)} (${ag.review_count} ${Number(ag.review_count) === 1 ? 'review' : 'reviews'})`
        : 'No reviews yet';
      return element('div', { key: ag.id, className: 'rounded-lg border p-4 flex flex-col gap-3', style: { background: '#111111', borderColor: selected ? '#c9a96e' : '#2a2418' } },
        element('div', { className: 'flex items-center gap-3' },
          ag.avatar_url
            ? element('img', { src: ag.avatar_url, alt: ag.full_name, className: 'w-12 h-12 rounded-full object-cover border', style: { borderColor: '#2a2418' } })
            : element('div', { className: 'w-12 h-12 rounded-full flex items-center justify-center text-sm font-semibold border', style: { background: '#1a1a1a', borderColor: '#c9a96e', color: '#c9a96e' } }, initials),
          element('div', { className: 'min-w-0' },
            element('p', { className: 'text-sm font-semibold truncate', style: { color: '#f0e6c8' } }, ag.full_name),
            element('p', { className: 'text-xs', style: { color: '#c9a96e' } }, reviewText))),
        element('p', { className: 'text-xs leading-relaxed', style: { color: '#a09080' } }, ag.bio || 'Licensed HAVEN Private Brokerage Advisor.'),
        element('div', { className: 'mt-auto flex items-center justify-between pt-2 border-t', style: { borderColor: '#1e1e1e' } },
          element('span', { className: 'text-xs', style: { color: '#7a6e58' } }, `${ag.upcoming_slots || 0} open slots`),
          onSelectAgent && element('button', {
            type: 'button',
            onClick: () => onSelectAgent(ag),
            className: 'px-3 py-1.5 rounded text-xs font-semibold',
            style: { background: selected ? '#2a1f0a' : '#c9a96e', color: selected ? '#c9a96e' : '#0a0a0a', border: selected ? '1px solid #c9a96e' : 'none' },
          }, selected ? 'Selected' : 'Select Agent')));
    }));
}

function AgentRatingModal({ appointment, onClose, onSubmitted }) {
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  async function handleSubmit(e) {
    e.preventDefault(); setErr('');
    setSaving(true);
    try {
      await HAVEN_EXT_API.submitAgentReview({
        agentId: appointment.agent_id,
        appointmentId: appointment.id,
        rating,
        reviewText,
      });
      onSubmitted();
    } catch (ex) { setErr(ex.message || 'Unable to submit review.'); }
    finally { setSaving(false); }
  }

  return element('div', {
    className: 'fixed inset-0 z-50 flex items-center justify-center p-4',
    style: { background: 'rgba(0,0,0,0.85)' },
    onClick: (e) => e.target === e.currentTarget && onClose(),
  },
    element('form', { onSubmit: handleSubmit, className: 'w-full max-w-md rounded-xl border p-6 flex flex-col gap-4', style: { background: '#111111', borderColor: '#2a2418' } },
      element('div', { className: 'flex items-center justify-between' },
        element('h3', { className: 'text-lg', style: { fontFamily: "'DM Serif Display', serif", color: '#c9a96e' } }, `Rate Agent ${appointment.agent_name}`),
        element('button', { type: 'button', onClick: onClose, style: { color: '#7a6e58' } }, '\u2715')),
      element('p', { className: 'text-xs', style: { color: '#7a6e58' } }, `Completed viewing: ${appointment.property_title}`),
      element('div', { className: 'flex items-center gap-2' },
        [1, 2, 3, 4, 5].map((star) => element('button', {
          key: star, type: 'button', onClick: () => setRating(star),
          'aria-label': `${star} stars`,
          className: 'px-3 py-1.5 rounded border text-sm font-semibold',
          style: { borderColor: star <= rating ? '#c9a96e' : '#2a2418', background: star <= rating ? '#2a1f0a' : '#1a1a1a', color: star <= rating ? '#c9a96e' : '#7a6e58' },
        }, `\u2605 ${star}`))),
      element('textarea', { rows: 3, placeholder: 'Share your experience (optional)\u2026', value: reviewText, onChange: (e) => setReviewText(e.target.value), className: 'w-full px-3 py-2 rounded text-sm border resize-none', style: { borderColor: '#2a2418', background: '#1a1a1a', color: '#f0e6c8' } }),
      err && element('p', { className: 'text-xs text-red-400' }, err),
      element('button', { type: 'submit', disabled: saving, className: 'w-full py-2.5 rounded text-sm font-semibold', style: { background: '#c9a96e', color: '#0a0a0a' } }, saving ? 'Submitting\u2026' : 'Submit Review')));
}

function HavenClassificationManager({ onUpdated }) {
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState({});
  const [statusMsg, setStatusMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    HAVEN_EXT_API.fetchClassifications().then((data) => {
      setRows(data);
      const map = {};
      for (const r of data) map[r.code] = { label: r.label, description: r.description };
      setEditing(map);
    });
  }, []);

  async function save(code) {
    setErr(''); setStatusMsg('');
    try {
      const entry = editing[code] || { label: code, description: '' };
      await HAVEN_EXT_API.saveClassification(code, entry.label, entry.description);
      setStatusMsg(`Saved description for ${code}.`);
      if (onUpdated) onUpdated();
    } catch (ex) { setErr(ex.message || 'Could not save classification criteria.'); }
  }

  return element('div', { className: 'mb-6 p-4 rounded-lg border', style: { background: '#111111', borderColor: '#2a2418' } },
    element('p', { className: 'text-xs uppercase tracking-widest mb-3', style: { color: '#c9a96e' } }, 'Property Classification Criteria (Admin Configurable)'),
    statusMsg && element('p', { className: 'text-xs mb-2', style: { color: '#6fcf97' } }, statusMsg),
    err && element('p', { className: 'text-xs mb-2 text-red-400' }, err),
    element('div', { className: 'grid grid-cols-1 md:grid-cols-3 gap-3' },
      HAVEN_CLASSIFICATIONS.map((code) => {
        const val = editing[code] || { label: code, description: '' };
        return element('div', { key: code, className: 'p-3 rounded border flex flex-col gap-2', style: { background: '#1a1a1a', borderColor: '#2a2418' } },
          element('p', { className: 'text-xs font-semibold', style: { color: '#f0e6c8' } }, code),
          element('textarea', {
            rows: 2,
            value: val.description,
            placeholder: 'Enter official classification criteria\u2026',
            onChange: (e) => setEditing({ ...editing, [code]: { ...val, description: e.target.value } }),
            className: 'w-full px-2.5 py-1.5 rounded text-xs border resize-none',
            style: { borderColor: '#2a2418', background: '#111111', color: '#f0e6c8' },
          }),
          element('button', { type: 'button', onClick: () => save(code), className: 'px-3 py-1 rounded text-xs font-semibold self-end', style: { background: '#c9a96e', color: '#0a0a0a' } }, 'Save'));
      })));
}

function AgentAvailabilityManager({ currentUser, portalRole }) {
  const [slots, setSlots] = useState([]);
  const [startLocal, setStartLocal] = useState('');
  const [endLocal, setEndLocal] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  async function load() {
    const targetId = portalRole === 'admin' ? null : currentUser?.id;
    setSlots(await HAVEN_EXT_API.fetchAgentAvailability(targetId));
  }
  useEffect(() => { load(); }, [currentUser?.id, portalRole]);

  async function addSlot(e) {
    e.preventDefault(); setErr('');
    const sIso = havenManilaInputToIso(startLocal);
    const eIso = havenManilaInputToIso(endLocal);
    if (!sIso || !eIso || new Date(eIso) <= new Date(sIso)) {
      setErr('End time must be after start time (Asia/Manila).'); return;
    }
    if (new Date(sIso) <= new Date()) {
      setErr('Availability slot must be in the future.'); return;
    }
    setSaving(true);
    try {
      await HAVEN_EXT_API.createAvailabilitySlot(currentUser.id, sIso, eIso, notes);
      setStartLocal(''); setEndLocal(''); setNotes('');
      await load();
    } catch (ex) { setErr(ex.message || 'Could not add availability slot.'); }
    finally { setSaving(false); }
  }

  return element('div', { className: 'rounded-lg border p-5 mb-6', style: { background: '#111111', borderColor: '#2a2418' } },
    element('p', { className: 'text-xs uppercase tracking-widest mb-3', style: { color: '#c9a96e' } }, 'Agent Availability Windows (Asia/Manila)'),
    element('form', { onSubmit: addSlot, className: 'grid grid-cols-1 sm:grid-cols-4 gap-2 mb-4' },
      element('input', { type: 'datetime-local', min: havenManilaNowInputMin(), value: startLocal, onChange: (e) => setStartLocal(e.target.value), className: 'px-3 py-2 rounded text-xs border', style: { borderColor: '#2a2418', background: '#1a1a1a', color: '#f0e6c8', colorScheme: 'dark' } }),
      element('input', { type: 'datetime-local', min: startLocal || havenManilaNowInputMin(), value: endLocal, onChange: (e) => setEndLocal(e.target.value), className: 'px-3 py-2 rounded text-xs border', style: { borderColor: '#2a2418', background: '#1a1a1a', color: '#f0e6c8', colorScheme: 'dark' } }),
      element('input', { type: 'text', placeholder: 'Optional note', value: notes, onChange: (e) => setNotes(e.target.value), className: 'px-3 py-2 rounded text-xs border', style: { borderColor: '#2a2418', background: '#1a1a1a', color: '#f0e6c8' } }),
      element('button', { type: 'submit', disabled: saving, className: 'px-3 py-2 rounded text-xs font-semibold', style: { background: '#c9a96e', color: '#0a0a0a' } }, saving ? 'Adding\u2026' : '+ Add Slot')),
    err && element('p', { className: 'text-xs text-red-400 mb-3' }, err),
    slots.length === 0 ? element('p', { className: 'text-xs', style: { color: '#7a6e58' } }, 'No availability windows configured yet.')
    : element('div', { className: 'flex flex-wrap gap-2' },
        slots.map((s) => element('div', { key: s.id, className: 'px-3 py-2 rounded border flex items-center gap-2 text-xs', style: { background: '#1a1a1a', borderColor: s.is_available ? '#2a2418' : '#3a1515' } },
          element('span', { style: { color: '#f0e6c8' } }, `${havenFormatManila(s.slot_start)} \u2192 ${havenFormatManila(s.slot_end)}`),
          element('button', { type: 'button', onClick: async () => { await HAVEN_EXT_API.toggleAvailabilitySlot(s.id, !s.is_available); await load(); }, className: 'underline', style: { color: '#c9a96e' } }, s.is_available ? 'Pause' : 'Enable'),
          element('button', { type: 'button', onClick: async () => { await HAVEN_EXT_API.deleteAvailabilitySlot(s.id); await load(); }, className: 'underline', style: { color: '#f87171' } }, 'Remove')))));
}
