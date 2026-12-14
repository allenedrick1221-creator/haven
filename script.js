// HAVEN Real Estate V3 — Native DOM & Supabase Application
const root = document.getElementById('root');
const fragment = Symbol('fragment');
let frames = new Map(), active = null, pending = false;
const LOGIN_ROLES = { login: 'customer', 'agent-login': 'agent', 'admin-login': 'admin' };
const ROLE_LABELS = { customer: 'Customer', agent: 'Agent', admin: 'Admin' };
function isLoginRoute(r) { return Object.prototype.hasOwnProperty.call(LOGIN_ROLES, r); }
function routeForRole(role) { return ({ customer: 'flow', agent: 'catalog', admin: 'admin' })[role] || 'login'; }
function loginRouteForRole(role) { return role === 'agent' ? 'agent-login' : role === 'admin' ? 'admin-login' : 'login'; }
function isProtectedRoute(r) { return ['flow', 'catalog', 'admin'].includes(r); }
function initialRoute() {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  if (params.get('auth') === 'recovery' || hash.get('type') === 'recovery') return 'reset-password';
  const portal = params.get('portal');
  return portal === 'agent' ? 'agent-login' : portal === 'admin' ? 'admin-login' : portal === 'customer' ? 'login' : 'landing';
}
function syncPortalUrl(r) {
  const url = new URL(window.location.href);
  if (isLoginRoute(r)) url.searchParams.set('portal', LOGIN_ROLES[r]);
  else url.searchParams.delete('portal');
  if (r === 'reset-password') url.searchParams.set('auth', 'recovery');
  else url.searchParams.delete('auth');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}
let route = initialRoute(), user = '', currentUser = null, rbacNotice = '', authBooting = true, authRevision = 0;
let authNotice = '', authNoticeTone = 'error', authFlowRevision = 0;
let loginInFlight = false, passwordRecoveryReady = false, recoverySaving = false;

const SAMPLE_PROPERTIES_SEED = [
  { title: "The Meridian Penthouse", address: "88 Skyline Blvd, Unit PH4, Bonifacio Global City, Taguig", price: "₱272,600,000", price_raw: 272600000, beds: 4, baths: 4, sqft: 3800, type: "Penthouse", status: "Available", img: "https://images.unsplash.com/photo-1628744876497-eb30460be9f6?w=800&h=550&fit=crop&auto=format", agent_name: "Victoria Ashworth", description: "A breathtaking full-floor penthouse crowning BGC's most coveted address. Featuring 12-ft ceilings, wraparound terraces with panoramic city views, and a chef's kitchen finished in Calacatta marble.", amenities: ["Rooftop Pool", "Concierge 24/7", "Private Elevator", "Wine Cellar", "Gym", "Valet Parking"], year_built: 2022, parking: 2 },
  { title: "Westbrook Garden Villa", address: "14 Elmwood Lane, Alabang, Muntinlupa", price: "₱179,840,000", price_raw: 179840000, beds: 5, baths: 5, sqft: 5200, type: "Villa", status: "Available", img: "https://images.unsplash.com/photo-1638885930125-85350348d266?w=800&h=550&fit=crop&auto=format", agent_name: "Marcus Reinholt", description: "Secluded estate on 1.4 acres of manicured grounds. Original Georgian architecture restored with contemporary interiors. Heated pool, pool house, and a wine cave.", amenities: ["Heated Pool", "Pool House", "Wine Cave", "Home Theater", "Guest Suite", "3-Car Garage"], year_built: 1998, parking: 3 },
  { title: "Harbor Loft 12B", address: "200 Pier Street, Unit 12B, Pasay City, Metro Manila", price: "₱81,480,000", price_raw: 81480000, beds: 2, baths: 2, sqft: 1680, type: "Apartment", status: "Reserved", img: "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=800&h=550&fit=crop&auto=format", agent_name: "Nadia Osei", description: "Industrial-chic waterfront loft with exposed concrete ceilings, floor-to-ceiling windows, and direct bay views. Open-plan living with a custom kitchen island.", amenities: ["Waterfront Views", "Rooftop Deck", "Dog Run", "Bike Storage", "Doorman", "Storage Unit"], year_built: 2019, parking: 1 },
  { title: "Clarendon Row House", address: "52 Clarendon Street, San Antonio Village, Makati", price: "₱117,950,000", price_raw: 117950000, beds: 4, baths: 3, sqft: 3100, type: "Townhouse", status: "Available", img: "https://images.unsplash.com/photo-1503174971373-b1f69850bded?w=800&h=550&fit=crop&auto=format", agent_name: "James Calloway", description: "A pristine Makati townhouse spanning five floors. Reclaimed oak flooring, original crown moldings paired with a seamlessly modern kitchen.", amenities: ["Private Courtyard", "Rooftop Garden", "Fireplace", "Chef's Kitchen", "Smart Home", "Basement"], year_built: 1995, parking: 1 },
  { title: "Azure Sky 32A", address: "1 Marina Drive, Unit 32A, Mall of Asia Complex, Pasay", price: "₱314,580,000", price_raw: 314580000, beds: 3, baths: 3, sqft: 2900, type: "Penthouse", status: "Available", img: "https://images.unsplash.com/photo-1628745277862-bc0b2d68c50c?w=800&h=550&fit=crop&auto=format", agent_name: "Sofia Mendes", description: "Iconic Manila Bay penthouse with sunset and ocean views from every room. Italian porcelain flooring, Sub-Zero and Wolf appliances, and a private plunge pool.", amenities: ["Private Plunge Pool", "Bay Views", "Spa", "Concierge", "Private Beach Club", "EV Charging"], year_built: 2023, parking: 2 },
  { title: "The Langham Residence", address: "400 Ayala Avenue, Unit 18C, Makati City", price: "₱154,490,000", price_raw: 154490000, beds: 3, baths: 2, sqft: 2200, type: "Apartment", status: "Sold", img: "https://images.unsplash.com/photo-1578683010236-d716f9a3f461?w=800&h=550&fit=crop&auto=format", agent_name: "David Stirling", description: "White-glove condominium on Ayala Avenue. Gracious room proportions, herringbone hardwood floors, and a formal dining room.", amenities: ["Doorman", "Live-in Caretaker", "Central Laundry", "Bike Storage", "Rooftop", "Cold Storage"], year_built: 2020, parking: 0 }
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function isValidEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim()); }
function fmtPeso(v) { return `₱${Number(v || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function fmtPesoShort(v) { return `₱${Math.round(Number(v || 0)).toLocaleString("en-PH")}`; }
function fmtDateTime(iso) {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" }); }
  catch { return String(iso); }
}
function timeRemaining(iso) {
  if (!iso) return "48h hold";
  const diff = new Date(iso).getTime() - Date.now();
  if (diff <= 0) return "Expired";
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  return `${hrs}h ${mins}m left`;
}
function computeMortgage(priceRaw, dpPercent, interestRate, termYears) {
  const price = Number(priceRaw || 0);
  const pct = Math.min(80, Math.max(5, parseFloat(dpPercent || "10"))) / 100;
  const dp = price * pct;
  const loan = Math.max(0, price - dp);
  const annualRate = Math.max(0, parseFloat(interestRate || "6.5")) / 100;
  const monthlyRate = annualRate / 12;
  const years = Math.max(1, parseInt(termYears || "20", 10));
  const n = years * 12;
  const monthlyAmort = monthlyRate === 0
    ? loan / n
    : (loan * monthlyRate * Math.pow(1 + monthlyRate, n)) / (Math.pow(1 + monthlyRate, n) - 1);
  const totalPayment = monthlyAmort * n + dp;
  const totalInterest = Math.max(0, totalPayment - price);
  const schedule = [];
  let balance = loan;
  for (let i = 1; i <= Math.min(12, n); i++) {
    const interestPortion = balance * monthlyRate;
    const principalPortion = monthlyAmort - interestPortion;
    balance -= principalPortion;
    schedule.push({ month: i, principal: principalPortion, interest: interestPortion, balance: Math.max(0, balance) });
  }
  return { price, dpPct: pct, dp, loan, annualRate, termYears: years, n, monthlyAmort, totalInterest, totalRevenue: totalPayment, schedule };
}

function downloadPaymentReceipt(tx) {
  const isVerified = tx.verified === true || tx.status === 'verified';
  const statusLabel = isVerified ? 'VERIFIED PAYMENT' : tx.status === 'rejected' ? 'REJECTED' : 'PENDING AGENT VERIFICATION';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>HAVEN Payment Acknowledgment - ${tx.ref_no || tx.id}</title>
<style>
  body{font-family:Georgia,serif;background:#0a0a0a;color:#f0e6c8;padding:40px;max-width:720px;margin:0 auto;}
  .card{background:#111111;border:1px solid #c9a96e;border-radius:10px;padding:32px;}
  .brand{color:#c9a96e;letter-spacing:0.2em;font-size:20px;font-weight:bold;margin-bottom:4px;}
  .sub{color:#7a6e58;font-family:sans-serif;font-size:12px;margin-bottom:24px;}
  .badge{display:inline-block;padding:6px 12px;border-radius:4px;font-family:sans-serif;font-size:11px;font-weight:bold;letter-spacing:0.08em;background:${isVerified ? '#0d2a1a' : '#2a1f0a'};color:${isVerified ? '#6fcf97' : '#c9a96e'};border:1px solid ${isVerified ? '#1a4a2a' : '#c9a96e50'};margin-bottom:20px;}
  table{width:100%;border-collapse:collapse;font-family:sans-serif;font-size:13px;}
  td{padding:10px 0;border-bottom:1px solid #222;}
  td.k{color:#7a6e58;} td.v{text-align:right;font-weight:600;color:#f0e6c8;}
  .foot{margin-top:24px;font-family:sans-serif;font-size:11px;color:#7a6e58;line-height:1.5;}
  @media print{body{background:#fff;color:#111;} .card{background:#fff;border-color:#999;} td.v{color:#111;}}
</style></head><body><div class="card">
<div class="brand">HAVEN REAL ESTATE</div>
<div class="sub">Official Payment Acknowledgment &amp; Transaction Summary</div>
<div class="badge">${statusLabel}</div>
<table>
  <tr><td class="k">Reference / OR Number</td><td class="v">${tx.ref_no || 'N/A'}</td></tr>
  <tr><td class="k">Property</td><td class="v">${tx.property_title || 'N/A'}</td></tr>
  <tr><td class="k">Client Name</td><td class="v">${tx.client_name || 'N/A'}</td></tr>
  <tr><td class="k">Payment Mode</td><td class="v">${tx.mode_type || 'N/A'}</td></tr>
  <tr><td class="k">Down Payment Submitted</td><td class="v">${fmtPeso(tx.down_payment)}</td></tr>
  <tr><td class="k">Computed Total Contract Value</td><td class="v">${fmtPeso(tx.total_revenue)}</td></tr>
  <tr><td class="k">Recorded At</td><td class="v">${fmtDateTime(tx.created_at)}</td></tr>
  <tr><td class="k">Verification Status</td><td class="v">${statusLabel}${tx.verified_at ? ' (' + fmtDateTime(tx.verified_at) + ')' : ''}</td></tr>
</table>
<div class="foot">This document acknowledges submission of payment details in the HAVEN Real Estate portal. ${isVerified ? 'Funds and reference number have been verified by an authorized HAVEN agent.' : 'This acknowledgment is provisional until verified by an authorized HAVEN agent.'}</div>
</div></body></html>`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `HAVEN-Acknowledgment-${(tx.ref_no || tx.id || 'receipt').toString().replace(/[^a-zA-Z0-9_-]/g, '_')}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function mapProperty(row) {
  return {
    id: row.id, title: row.title, address: row.address, price: row.price, priceRaw: Number(row.price_raw),
    beds: row.beds, baths: row.baths, sqft: row.sqft, type: row.type, status: row.status, img: row.img,
    classification: row.classification || null, agentId: row.agent_id || null,
    agent: row.agent_name, description: row.description, amenities: row.amenities || [],
    yearBuilt: row.year_built, parking: row.parking
  };
}
function reqClient() {
  const c = window.getHavenSupabaseClient && window.getHavenSupabaseClient();
  if (!c) throw new Error('Supabase client is not initialized.');
  return c;
}

// ─── Supabase Data API ────────────────────────────────────────────────────────
const HAVEN_API = {
  async expireOverdue() {
    try {
      const c = reqClient();
      await c.rpc('expire_overdue_reservations');
    } catch {}
  },
  async getProfileForUser(u) {
    if (!u?.id) throw new Error('Your session could not be verified. Please sign in again.');
    const c = reqClient();
    const { data, error } = await c.from('profiles').select('id,email,full_name,role').eq('id', u.id).single();
    if (error || !data || data.id !== u.id) throw new Error('Your account profile could not be verified. Please try again or contact your administrator.');
    if (!Object.prototype.hasOwnProperty.call(ROLE_LABELS, data.role)) throw new Error('Your account role is not supported. Please contact your administrator.');
    return { id: data.id, email: data.email, name: String(data.full_name || data.email || 'HAVEN user'), role: data.role };
  },
  async fetchProperties() {
    await HAVEN_API.expireOverdue();
    const c = reqClient();
    const { data, error } = await c.from('properties').select('*').order('id', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapProperty);
  },
  async createProperty(payload) {
    const c = reqClient();
    const { data, error } = await c.from('properties').insert([payload]).select().single();
    if (error) throw new Error(error.message);
    return mapProperty(data);
  },
  async updateProperty(id, payload) {
    const c = reqClient();
    const { data, error } = await c.from('properties').update(payload).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return mapProperty(data);
  },
  async updatePropertyStatus(id, status) {
    return HAVEN_API.updateProperty(id, { status });
  },
  async deleteProperty(id) {
    const c = reqClient();
    const { error } = await c.from('properties').delete().eq('id', id);
    if (error) throw new Error(error.message);
  },
  async seedProperties() {
    const c = reqClient();
    const { data, error } = await c.from('properties').insert(SAMPLE_PROPERTIES_SEED).select();
    if (error) throw new Error(error.message);
    return (data || []).map(mapProperty);
  },
  async fetchInquiries() {
    const c = reqClient();
    const { data, error } = await c.from('inquiries').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },
  async createInquiry(payload) {
    const c = reqClient();
    const { data, error } = await c.from('inquiries').insert([payload]).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  async updateInquiryStatus(id, status) {
    const c = reqClient();
    const { data, error } = await c.from('inquiries').update({ status }).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  async fetchInquiryMessages(inquiryId) {
    const c = reqClient();
    const { data, error } = await c.from('inquiry_messages').select('*').eq('inquiry_id', inquiryId).order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  },
  async sendInquiryMessage(inquiryId, senderName, body) {
    const c = reqClient();
    const { data, error } = await c.from('inquiry_messages').insert([{ inquiry_id: inquiryId, sender_name: senderName, body: body.trim() }]).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  async fetchViewings() {
    const c = reqClient();
    const { data, error } = await c.from('viewing_appointments').select('*').order('scheduled_at', { ascending: true });
    if (error) throw new Error(error.message);
    return data || [];
  },
  async createViewing(payload) {
    const c = reqClient();
    const { data, error } = await c.from('viewing_appointments').insert([payload]).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  async updateViewingStatus(id, status) {
    const c = reqClient();
    const { data, error } = await c.from('viewing_appointments').update({ status }).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  async fetchReservations() {
    await HAVEN_API.expireOverdue();
    const c = reqClient();
    const { data, error } = await c.from('reservations').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },
  async createReservation(payload) {
    const c = reqClient();
    const { data, error } = await c.from('reservations').insert([payload]).select().single();
    if (error) {
      if (error.code === '23505') throw new Error('This property already has an active reservation.');
      throw new Error(error.message);
    }
    return data;
  },
  async updateReservationStatus(id, status) {
    const c = reqClient();
    const patch = { status };
    if (status === 'confirmed' && currentUser?.id) {
      patch.approved_by = currentUser.id;
      patch.approved_at = new Date().toISOString();
    }
    const { data, error } = await c.from('reservations').update(patch).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  async fetchRevenues() {
    const c = reqClient();
    const { data, error } = await c.from('revenues').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return data || [];
  },
  async createRevenue(payload) {
    const c = reqClient();
    const { data, error } = await c.from('revenues').insert([{ ...payload, verified: false, status: 'pending' }]).select().single();
    if (error) {
      if (error.code === '23505') throw new Error('Duplicate transaction: this reference number or reservation already has an active payment.');
      throw new Error(error.message);
    }
    return data;
  },
  async verifyRevenue(id) {
    const c = reqClient();
    const { data, error } = await c.from('revenues').update({ verified: true, status: 'verified' }).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  async rejectRevenue(id, reason) {
    const c = reqClient();
    const { data, error } = await c.from('revenues').update({ verified: false, status: 'rejected', rejection_reason: reason || 'Rejected by agent' }).eq('id', id).select().single();
    if (error) throw new Error(error.message);
    return data;
  },
  subscribe(channelName, table, filter, callback) {
    try {
      const c = reqClient();
      const opts = { event: '*', schema: 'public', table };
      if (filter) opts.filter = filter;
      const ch = c.channel(channelName).on('postgres_changes', opts, callback).subscribe();
      return () => { c.removeChannel(ch); };
    } catch {
      return () => {};
    }
  }
};

// The database profile is the only source of portal permissions.
const HAVEN_AUTH = {
  async signInForRole(email, password, expectedRole) {
    if (!Object.prototype.hasOwnProperty.call(ROLE_LABELS, expectedRole)) throw new Error('Select a valid login portal.');
    if (loginInFlight) throw new Error('A sign-in is already in progress.');
    loginInFlight = true;
    const flowRevision = authFlowRevision;
    let client;
    let signedIn = false;
    try {
      client = reqClient();
      const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
      if (error || !data?.user) throw new Error(error?.message || 'Invalid email or password.');
      signedIn = true;
      const profile = await HAVEN_API.getProfileForUser(data.user);
      if (flowRevision !== authFlowRevision) throw new Error('Sign-in was cancelled because the page changed. Please sign in again.');
      if (profile.role !== expectedRole) throw new Error('This account is not authorized for the ' + ROLE_LABELS[expectedRole] + ' portal. Use your assigned portal or contact the administrator.');
      return profile;
    } catch (error) {
      if (signedIn) {
        currentUser = null; user = '';
        try { await client.auth.signOut({ scope: 'local' }); } catch {}
      }
      throw error;
    } finally {
      loginInFlight = false;
    }
  }
};

// ─── Minimal Reactive DOM Engine ──────────────────────────────────────────────
function useState(initial) {
  const f = active, i = f.index++;
  if (!(i in f.values)) f.values[i] = typeof initial === 'function' ? initial() : initial;
  return [f.values[i], v => { f.values[i] = typeof v === 'function' ? v(f.values[i]) : v; schedule(); }];
}
function useEffect(fn, deps) {
  const f = active, i = f.index++;
  const prev = f.values[i];
  const changed = !prev || (Array.isArray(deps) && (!prev.deps || deps.some((d, j) => d !== prev.deps[j])));
  if (changed) {
    if (prev && typeof prev.cleanup === 'function') prev.cleanup();
    const cleanup = fn();
    f.values[i] = { deps: Array.isArray(deps) ? [...deps] : null, cleanup };
    if (typeof cleanup === 'function') f.cleanups.push(cleanup);
  }
}
function schedule() { if (!pending) { pending = true; queueMicrotask(() => { pending = false; render(); }); } }
function element(type, props, ...children) { return { type, props: props || {}, children: children.flat(Infinity) }; }
function build(v, path, svg = false) {
  if (v == null || typeof v === 'boolean') return document.createTextNode('');
  if (typeof v !== 'object') return document.createTextNode(String(v));
  if (v.type === fragment) {
    const n = document.createDocumentFragment();
    v.children.forEach((c, i) => n.append(build(c, path + '.' + i, svg)));
    return n;
  }
  if (typeof v.type === 'function') {
    const key = path + ':' + v.type.name;
    let f = frames.get(key);
    if (!f) { f = { values: [], cleanups: [] }; frames.set(key, f); }
    f.index = 0; f.seen = true;
    const prev = active; active = f;
    const result = v.type({ ...v.props, children: v.children.length === 1 ? v.children[0] : v.children });
    active = prev;
    return build(result, path + '.c', svg);
  }
  svg = svg || v.type === 'svg';
  const n = svg ? document.createElementNS('http://www.w3.org/2000/svg', v.type) : document.createElement(v.type);
  n.dataset.domPath = path;
  for (const [k, val] of Object.entries(v.props)) {
    if (val == null || k === 'key' || k === 'value' || k === 'checked') continue;
    if (k === 'style') {
      Object.assign(n.style, Object.fromEntries(Object.entries(val).map(([a, b]) => [a, typeof b === 'number' && !['opacity', 'fontWeight', 'zIndex', 'flex', 'lineHeight', 'order'].includes(a) && b !== 0 ? b + 'px' : b])));
      continue;
    }
    if (k.startsWith('on') && typeof val === 'function') {
      let ev = k.slice(2).toLowerCase();
      if (ev === 'change' && ['input', 'textarea'].includes(v.type) && !['checkbox', 'radio', 'file'].includes(v.props.type)) ev = 'input';
      n.addEventListener(ev, val);
      continue;
    }
    const attr = ({ className: 'class', htmlFor: 'for', strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin', fillRule: 'fill-rule', clipRule: 'clip-rule' })[k] || k;
    if (typeof val === 'boolean') { if (val) n.setAttribute(attr, ''); } else n.setAttribute(attr, String(val));
  }
  v.children.forEach((c, i) => n.append(build(c, path + '.' + (c?.props?.key ?? i), svg)));
  if ('value' in v.props) n.value = v.props.value;
  if ('checked' in v.props) n.checked = v.props.checked;
  return n;
}
function navigate(r, opts = {}) {
  ++authFlowRevision;
  if (opts.signOut) {
    ++authRevision;
    currentUser = null; user = '';
    const client = window.getHavenSupabaseClient && window.getHavenSupabaseClient();
    if (client && client.auth) client.auth.signOut({ scope: 'local' }).catch(() => {});
  }
  if (!opts.keepAuthNotice) { authNotice = ''; authNoticeTone = 'error'; }
  if (r !== 'reset-password') passwordRecoveryReady = false;
  const required = { flow: 'customer', catalog: 'agent', admin: 'admin' }[r];
  if (required && !currentUser) {
    r = loginRouteForRole(required);
  } else if (required && currentUser?.role !== required) {
    r = routeForRole(currentUser.role);
  } else if (!opts.keepNotice) {
    rbacNotice = '';
  }
  route = r;
  syncPortalUrl(route);
  for (const f of frames.values()) f.cleanups.forEach(c => typeof c === 'function' && c());
  frames.clear();
  render();
  window.scrollTo(0, 0);
}
function render() {
  if (authBooting) {
    root.replaceChildren(build(element('div', { className: 'min-h-screen flex items-center justify-center', style: { background: '#0a0a0a', color: '#c9a96e' } }, 'Connecting to HAVEN\u2026'), 'boot'));
    return;
  }
  const old = document.activeElement, path = old?.dataset?.domPath;
  let start, end;
  try { start = old.selectionStart; end = old.selectionEnd; } catch {}
  for (const f of frames.values()) f.seen = false;
  const logout = () => navigate('landing', { signOut: true });
  const handleAuth = (authUser) => {
    currentUser = authUser; user = authUser.name; rbacNotice = '';
    navigate(routeForRole(authUser.role));
  };
  let view;
  if (route === 'reset-password') {
    view = element(ResetPasswordPage, { available: passwordRecoveryReady, onBack: () => navigate('login', { signOut: true }) });
  } else if (isLoginRoute(route)) {
    view = element(LoginPage, { loginRole: LOGIN_ROLES[route], notice: authNotice, noticeTone: authNoticeTone, onLogin: handleAuth, onSelectRole: (role) => navigate(loginRouteForRole(role)), onBackPublic: () => navigate('landing') });
  } else if (route === 'admin' && currentUser?.role === 'admin') {
    view = element(HavenAdminPortal, { currentUser, onLogout: logout, onOpenPublic: () => navigate('landing') });
  } else if (route === 'catalog' && currentUser?.role === 'agent') {
    view = element(CatalogPage, { agentName: user, currentUser, onLogout: logout, onOpenPublic: () => navigate('landing') });
  } else if (route === 'flow' && currentUser?.role === 'customer') {
    view = element(CustomerFlow, { agentName: user, currentUser, rbacNotice, onDismissNotice: () => { rbacNotice = ''; render(); }, onLogout: logout, onOpenPublic: () => navigate('landing') });
  } else {
    view = element(LandingPage, { currentUser, onSignIn: () => navigate('login'), onAgentSignIn: () => navigate('agent-login'), onAdminSignIn: () => navigate('admin-login'), onOpenPortal: () => navigate(routeForRole(currentUser?.role)), onLogout: logout });
  }
  root.replaceChildren(build(view, 'root'));
  for (const [k, f] of frames) if (!f.seen) { f.cleanups.forEach(c => typeof c === 'function' && c()); frames.delete(k); }
  if (path) {
    const next = [...root.querySelectorAll('[data-dom-path]')].find(n => n.dataset.domPath === path);
    if (next) { next.focus({ preventScroll: true }); try { next.setSelectionRange(start, end); } catch {} }
  }
}

// ─── Shared UI Components ─────────────────────────────────────────────────────
function BrandMark({ subtitle }) {
  return element("div", { className: "flex items-center gap-3" },
    element("div", { className: "w-7 h-7 rounded-sm flex items-center justify-center flex-shrink-0", style: { background: "#c9a96e" } },
      element("svg", { width: "14", height: "14", viewBox: "0 0 14 14", fill: "none" },
        element("path", { d: "M7 1L13 7L7 13L1 7L7 1Z", fill: "#0a0a0a" }))),
    element("span", { className: "font-semibold text-base tracking-widest", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "HAVEN"),
    subtitle && element("span", { className: "hidden sm:block text-xs px-2 py-0.5 rounded", style: { background: "#1e1e1e", color: "#7a6e58" } }, subtitle));
}

const STATUS_STYLES = {
  Available: { color: "#6fcf97", bg: "#0d2a1a" },
  Reserved: { color: "#c9a96e", bg: "#2a1f0a" },
  Sold: { color: "#a09080", bg: "#1a1a1a" },
  pending: { color: "#c9a96e", bg: "#2a1f0a" },
  confirmed: { color: "#6fcf97", bg: "#0d2a1a" },
  verified: { color: "#6fcf97", bg: "#0d2a1a" },
  responded: { color: "#6fcf97", bg: "#0d2a1a" },
  scheduled: { color: "#c9a96e", bg: "#2a1f0a" },
  completed: { color: "#6fcf97", bg: "#0d2a1a" },
  cancelled: { color: "#f87171", bg: "#2a1215" },
  expired: { color: "#f87171", bg: "#2a1215" },
  rejected: { color: "#f87171", bg: "#2a1215" },
  closed: { color: "#7a6e58", bg: "#1a1a1a" },
};

function StatusBadge({ status }) {
  const st = STATUS_STYLES[status] || { color: "#c9a96e", bg: "#1a1a1a" };
  return element("span", { className: "text-xs font-semibold px-2.5 py-0.5 rounded capitalize inline-block", style: { background: st.bg, color: st.color } }, status || "—");
}

function MessagingPanel({ inquiry, currentUser }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");

  async function loadMessages() {
    if (!inquiry?.id) return;
    setLoading(true);
    setErr("");
    try {
      const rows = await HAVEN_API.fetchInquiryMessages(inquiry.id);
      setMessages(rows);
    } catch (e) {
      setErr((e && e.message) || "Messaging table unavailable. Run migration 003_haven_v3_upgrade.sql.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadMessages();
    if (!inquiry?.id) return;
    const unsub = HAVEN_API.subscribe(`msg-${inquiry.id}`, 'inquiry_messages', `inquiry_id=eq.${inquiry.id}`, () => {
      loadMessages();
    });
    return unsub;
  }, [inquiry?.id]);

  async function handleSend(e) {
    e.preventDefault();
    if (!body.trim() || !inquiry?.id) return;
    setSending(true);
    setErr("");
    try {
      const msg = await HAVEN_API.sendInquiryMessage(inquiry.id, currentUser?.name || "User", body);
      setMessages((prev) => prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]);
      setBody("");
    } catch (e) {
      setErr((e && e.message) || "Failed to send message.");
    } finally {
      setSending(false);
    }
  }

  return element("div", { className: "flex flex-col rounded-lg border p-4", style: { background: "#111111", borderColor: "#2a2418" } },
    element("div", { className: "flex items-center justify-between pb-3 mb-3 border-b", style: { borderColor: "#2a2418" } },
      element("div", null,
        element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, inquiry.property_title),
        element("p", { className: "text-xs", style: { color: "#7a6e58" } }, `Client: ${inquiry.name} · Agent: ${inquiry.agent_name}`)),
      element("div", { className: "flex items-center gap-2" },
        element(StatusBadge, { status: inquiry.status || "pending" }),
        element("button", { type: "button", onClick: loadMessages, className: "text-xs px-2 py-1 rounded border", style: { borderColor: "#2a2418", color: "#c9a96e" } }, "Refresh"))),
    element("div", { className: "p-3 rounded mb-3 text-xs", style: { background: "#1a1a1a", color: "#a09080" } },
      element("span", { className: "font-semibold", style: { color: "#c9a96e" } }, "Initial Inquiry: "),
      inquiry.message),
    err && element("p", { className: "text-xs px-3 py-2 rounded mb-3", style: { color: "#f87171", background: "#2a1215", border: "1px solid #63292d" } }, err),
    element("div", { className: "flex flex-col gap-2 max-h-64 overflow-y-auto mb-3 pr-1" },
      loading ? element("p", { className: "text-xs py-4 text-center", style: { color: "#7a6e58" } }, "Loading conversation\u2026")
      : messages.length === 0 ? element("p", { className: "text-xs py-4 text-center", style: { color: "#7a6e58" } }, "No replies yet. Send a message below to start the conversation.")
      : messages.map((m) => {
        const isMe = m.sender_id === currentUser?.id || m.sender_role === currentUser?.role;
        return element("div", { key: m.id, className: `flex flex-col ${isMe ? "items-end" : "items-start"}` },
          element("div", { className: "max-w-[82%] rounded-xl px-3 py-2 text-xs leading-relaxed", style: { background: isMe ? "#2a2010" : "#1a1a1a", color: isMe ? "#f0e6c8" : "#d4c5a9", border: "1px solid #2a2418" } },
            element("p", { className: "font-semibold mb-0.5", style: { color: "#c9a96e", fontSize: "11px" } }, `${m.sender_name} (${m.sender_role})`),
            element("p", null, m.body)),
          element("span", { className: "mt-0.5", style: { color: "#5a5248", fontSize: "10px" } }, fmtDateTime(m.created_at)));
      })),
    element("form", { onSubmit: handleSend, className: "flex gap-2" },
      element("input", { type: "text", value: body, onChange: (e) => setBody(e.target.value), placeholder: "Write a real-time message\u2026", className: "flex-1 px-3 py-2 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }),
      element("button", { type: "submit", disabled: sending || !body.trim(), className: "px-4 py-2 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a", opacity: sending || !body.trim() ? 0.6 : 1 } }, sending ? "Sending\u2026" : "Send")));
}

// ─── Public Landing Page ──────────────────────────────────────────────────────
function LandingPage({ currentUser, onSignIn, onAgentSignIn, onAdminSignIn, onOpenPortal, onLogout }) {
  const [properties, setProperties] = useState([]);
  const [classifications, setClassifications] = useState([]);
  const [agents, setAgents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [classFilter, setClassFilter] = useState("All");
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    let activeLoad = true;
    Promise.all([
      HAVEN_API.fetchProperties(),
      HAVEN_EXT_API.fetchClassifications().catch(() => []),
      HAVEN_EXT_API.listAgents().catch(() => []),
    ])
      .then(([rows, clsRows, agentRows]) => {
        if (!activeLoad) return;
        setProperties(rows);
        setClassifications(clsRows);
        setAgents(agentRows);
      })
      .catch((e) => { if (activeLoad) setErr((e && e.message) || "Unable to load portfolio."); })
      .finally(() => { if (activeLoad) setLoading(false); });
    return () => { activeLoad = false; };
  }, []);

  const availableCount = properties.filter((p) => p.status === "Available").length;
  const totalValue = properties.reduce((s, p) => s + p.priceRaw, 0);
  const filtered = properties.filter((p) => {
    const q = search.toLowerCase();
    const matchQ = p.title.toLowerCase().includes(q) || p.address.toLowerCase().includes(q);
    const matchType = typeFilter === "All" || p.type === typeFilter;
    const matchClass = classFilter === "All"
      || (classFilter === "Unclassified" ? !p.classification : p.classification === classFilter);
    return matchQ && matchType && matchClass;
  });

  return element("div", { className: "min-h-screen flex flex-col", style: { background: "#0a0a0a" } },
    element("header", { className: "sticky top-0 z-30 border-b px-6 py-4 flex flex-wrap gap-3 items-center justify-between", style: { background: "rgba(10,10,10,0.92)", backdropFilter: "blur(8px)", borderColor: "#2a2418" } },
      element(BrandMark, { subtitle: "Private Brokerage" }),
      element("div", { className: "flex flex-wrap items-center gap-2" },
        currentUser ? element(fragment, null,
          element("button", { type: "button", onClick: onOpenPortal, className: "px-4 py-2 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, currentUser.role === "agent" ? "Agent Portal" : currentUser.role === "admin" ? "Admin Portal" : "My Dashboard"),
          element("button", { type: "button", onClick: onLogout, className: "px-3 py-2 rounded text-xs border", style: { borderColor: "#2a2418", color: "#7a6e58" } }, "Sign Out"))
        : element(fragment, null,
          element("button", { type: "button", onClick: onSignIn, className: "px-4 py-2 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Customer Login"),
          element("button", { type: "button", onClick: onAgentSignIn, className: "px-3 py-2 rounded text-xs font-semibold border", style: { borderColor: "#c9a96e", color: "#f0e6c8", background: "#111111" } }, "Agent Login"),
          element("button", { type: "button", onClick: onAdminSignIn, className: "px-3 py-2 rounded text-xs font-semibold border", style: { borderColor: "#c9a96e", color: "#f0e6c8", background: "#111111" } }, "Admin Login")))),

    // Hero
    element("section", { className: "relative overflow-hidden border-b", style: { borderColor: "#2a2418" } },
      element("div", { className: "max-w-6xl mx-auto px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-8 items-center" },
        element("div", null,
          element("p", { className: "text-xs font-semibold tracking-widest uppercase mb-3", style: { color: "#c9a96e" } }, "Curated Philippine Luxury Real Estate"),
          element("h1", { className: "text-3xl lg:text-5xl mb-4", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontWeight: 300 } }, "Private Residences of Architectural Distinction"),
          element("p", { className: "text-sm leading-relaxed mb-8", style: { color: "#a09080", maxWidth: 480 } }, "Browse verified penthouses, private villas, and heritage townhouses across Bonifacio Global City, Makati, and Manila Bay. Schedule private viewings, hold residences for 48 hours, and track verified transactions in real time."),
          element("div", { className: "flex flex-wrap gap-3 mb-8" },
            element("a", { href: "#portfolio", className: "px-6 py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a", textDecoration: "none" } }, "Explore Portfolio"),
            element("button", { type: "button", onClick: currentUser ? onOpenPortal : onSignIn, className: "px-6 py-3 rounded text-sm font-semibold border", style: { borderColor: "#c9a96e", color: "#c9a96e", background: "transparent" } }, currentUser ? "Open Dashboard" : "Customer Portal")),
          element("div", { className: "grid grid-cols-3 gap-4 pt-6 border-t", style: { borderColor: "#2a2418" } },
            [
              { val: loading ? "—" : String(availableCount), lbl: "Available Now" },
              { val: loading ? "—" : fmtPesoShort(totalValue), lbl: "Portfolio Value" },
              { val: "48 hrs", lbl: "Reservation Hold" }
            ].map(({ val, lbl }) => element("div", { key: lbl },
              element("p", { className: "text-lg font-semibold", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, val),
              element("p", { className: "text-xs", style: { color: "#7a6e58" } }, lbl))))),
        element("div", { className: "rounded-xl overflow-hidden border relative", style: { borderColor: "#2a2418", height: 380, background: "#111111" } },
          element("img", { src: (properties[0] && properties[0].img) || "https://images.unsplash.com/photo-1628744876497-eb30460be9f6?w=1200&h=800&fit=crop&auto=format", alt: "Featured HAVEN Residence", className: "w-full h-full object-cover opacity-85" }),
          element("div", { className: "absolute inset-0", style: { background: "linear-gradient(to top, rgba(10,10,10,0.9) 0%, transparent 55%)" } }),
          properties[0] && element("div", { className: "absolute bottom-5 left-5 right-5 flex items-end justify-between gap-3" },
            element("div", null,
              element("p", { className: "text-xs uppercase tracking-widest mb-1", style: { color: "#c9a96e" } }, "Featured Residence"),
              element("p", { className: "text-xl", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, properties[0].title),
              element("p", { className: "text-xs", style: { color: "#a09080" } }, properties[0].address)),
            element("button", { type: "button", onClick: () => setSelected(properties[0]), className: "px-3 py-2 rounded text-xs font-semibold flex-shrink-0", style: { background: "#c9a96e", color: "#0a0a0a" } }, "View"))))),

    // Live Public Portfolio
    element("section", { id: "portfolio", className: "max-w-6xl mx-auto w-full px-6 py-12" },
      element("div", { className: "flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6" },
        element("div", null,
          element("p", { className: "text-xs uppercase tracking-widest mb-1", style: { color: "#c9a96e" } }, "Live Inventory"),
          element("h2", { className: "text-2xl", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, "Curated Residences")),
        element("div", { className: "flex flex-wrap gap-2" },
          element("input", { type: "text", placeholder: "Search by name or location\u2026", value: search, onChange: (e) => setSearch(e.target.value), className: "px-3 py-2 rounded text-xs border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } }),
          havenTypeFilterOptions(properties).map((t) => element("button", { type: "button", key: t, onClick: () => setTypeFilter(t), className: "px-3 py-2 rounded text-xs border", style: { borderColor: typeFilter === t ? "#c9a96e" : "#2a2418", background: typeFilter === t ? "#c9a96e" : "#111111", color: typeFilter === t ? "#0a0a0a" : "#7a6e58" } }, t)),
          element("select", { value: classFilter, "aria-label": "Filter by property class", onChange: (e) => setClassFilter(e.target.value), className: "px-3 py-2 rounded text-xs border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } },
            ["All", "1st Class", "2nd Class", "3rd Class", "Unclassified"].map((c) => element("option", { key: c, value: c }, c === "All" ? "All Classes" : c))))),
      err && element("p", { className: "text-xs p-3 rounded border mb-4", style: { background: "#2a1215", borderColor: "#63292d", color: "#f87171" } }, err),
      loading ? element("p", { className: "text-sm py-12 text-center", style: { color: "#7a6e58" } }, "Loading live properties from Supabase\u2026")
      : filtered.length === 0 ? element("p", { className: "text-sm py-12 text-center", style: { color: "#7a6e58" } }, "No properties match your filter.")
      : element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5" },
        filtered.map((p) => element(PropertyCard, { key: p.id, property: p, classifications, onClick: () => setSelected(p) })))),

    // Agent Directory Section
    element("section", { id: "agents", className: "max-w-6xl mx-auto w-full px-6 pb-12" },
      element("div", { className: "mb-6" },
        element("p", { className: "text-xs uppercase tracking-widest mb-1", style: { color: "#c9a96e" } }, "Private Advisors"),
        element("h2", { className: "text-2xl", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, "HAVEN Agent Directory")),
      element(HavenAgentDirectory, { agents, onSelectAgent: currentUser ? onOpenPortal : onSignIn })),

    // Process Section
    element("section", { id: "process", className: "border-t py-12", style: { borderColor: "#2a2418", background: "#0d0d0d" } },
      element("div", { className: "max-w-6xl mx-auto px-6" },
        element("p", { className: "text-xs uppercase tracking-widest mb-1", style: { color: "#c9a96e" } }, "How It Works"),
        element("h2", { className: "text-2xl mb-6", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, "Transparent Acquisition Workflow"),
        element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" },
          [
            { n: "01", t: "Inquire & Message", d: "Connect directly with the listing agent via real-time messaging." },
            { n: "02", t: "Schedule Viewing", d: "Book a private tour and track appointment confirmations." },
            { n: "03", t: "48-Hour Hold", d: "Reserve available residences with automatic hold expiration." },
            { n: "04", t: "Verified Payment", d: "Compute mortgage terms and download verified acknowledgments." },
          ].map((s) => element("div", { key: s.n, className: "p-5 rounded-lg border", style: { background: "#111111", borderColor: "#2a2418" } },
            element("p", { className: "text-xs font-bold mb-2", style: { color: "#c9a96e" } }, s.n),
            element("p", { className: "text-sm font-semibold mb-1", style: { color: "#f0e6c8" } }, s.t),
            element("p", { className: "text-xs leading-relaxed", style: { color: "#7a6e58" } }, s.d)))))),

    element("footer", { className: "border-t px-6 py-6 text-center text-xs", style: { borderColor: "#2a2418", color: "#5a5248" } }, "\u00A9 2026 Haven Real Estate Group \u00B7 Verified Brokerage Platform"),

    selected && element(PropertyModal, {
      property: selected,
      mode: currentUser ? (currentUser.role === 'customer' ? 'customer' : 'agent') : 'public',
      onClose: () => setSelected(null),
      onRequireAuth: () => { setSelected(null); onSignIn(); },
      onProceedPortal: () => { setSelected(null); onOpenPortal(); }
    }));
}

// ─── Authentication (Login, Forgot Password, Register) ────────────────────────
const LoginPage = (() => {
  const HERO_SLIDES = [
    { img: "https://images.unsplash.com/photo-1694057545160-e4b0deffe34a?w=1400&h=1000&fit=crop&auto=format", title: "Azure Sky 32A", location: "Mall of Asia Complex, Pasay", price: "₱314,580,000", type: "Penthouse" },
    { img: "https://images.unsplash.com/photo-1666585607888-3f6fe0b323d8?w=1400&h=1000&fit=crop&auto=format", title: "The Meridian Penthouse", location: "Bonifacio Global City, Taguig", price: "₱272,600,000", type: "Penthouse" },
    { img: "https://images.unsplash.com/photo-1747380755783-61befe9b3da7?w=1400&h=1000&fit=crop&auto=format", title: "Westbrook Garden Villa", location: "Alabang, Muntinlupa", price: "₱179,840,000", type: "Villa" },
  ];

  function ForgotPasswordModal({ onClose }) {
    const [email, setEmail] = useState("");
    const [err, setErr] = useState("");
    const [sent, setSent] = useState(false);
    const [loading, setLoading] = useState(false);
    async function handleReset(e) {
      e.preventDefault(); setErr("");
      if (loading) return;
      if (!isValidEmail(email)) { setErr("Please enter a valid email address."); return; }
      setLoading(true);
      try {
        const { error } = await reqClient().auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin });
        if (error) { setErr(error.message); setLoading(false); return; }
        setLoading(false); setSent(true);
      } catch (ex) { setLoading(false); setErr(ex.message || "Unable to send reset email."); }
    }
    return element("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4", style: { background: "rgba(0,0,0,0.75)", backdropFilter: "blur(6px)" }, onClick: (e) => e.target === e.currentTarget && onClose() },
      element("div", { className: "w-full max-w-sm rounded-2xl overflow-hidden border", style: { background: "#111111", borderColor: "#2a2418" } },
        element("div", { className: "px-6 py-4 border-b flex items-center justify-between", style: { borderColor: "#2a2418" } },
          element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, "Reset Password"),
          element("button", { type: "button", onClick: onClose, "aria-label": "Close reset modal", style: { color: "#7a6e58" } }, "\u2715")),
        element("div", { className: "p-6" },
          sent ? element("div", { className: "text-center py-4" },
            element("p", { className: "text-sm font-semibold mb-1", style: { color: "#6fcf97" } }, "Reset Link Dispatched"),
            element("p", { className: "text-xs mb-4", style: { color: "#7a6e58" } }, `If an account exists for ${email}, password reset instructions have been sent.`),
            element("button", { type: "button", onClick: onClose, className: "w-full py-2.5 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Back to Sign In"))
          : element("form", { onSubmit: handleReset, className: "flex flex-col gap-3" },
            element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "Enter your registered email to receive a password reset link."),
            element("input", { type: "email", placeholder: "you@haven.com.ph", value: email, onChange: (e) => setEmail(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }),
            err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
            element("button", { type: "submit", disabled: loading, className: "w-full py-2.5 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, loading ? "Sending\u2026" : "Send Reset Link")))));
  }

  function RegisterModal({ onSuccess, onClose }) {
    const [fullName, setFullName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [err, setErr] = useState("");
    const [info, setInfo] = useState("");
    const [loading, setLoading] = useState(false);
    async function handleRegister(e) {
      e.preventDefault(); setErr(""); setInfo("");
      if (loading || loginInFlight) return;
      if (!fullName.trim()) { setErr("Please enter your full name."); return; }
      if (!isValidEmail(email)) { setErr("Please enter a valid email address."); return; }
      if (password.length < 6) { setErr("Password must be at least 6 characters."); return; }
      setLoading(true);
      try {
        const { data, error } = await reqClient().auth.signUp({ email: email.trim(), password, options: { data: { full_name: fullName.trim() } } });
        if (error) { setErr(error.message); setLoading(false); return; }
        if (data?.session && data?.user) {
          const profile = await HAVEN_API.getProfileForUser(data.user);
          setLoading(false); onSuccess(profile); return;
        }
        setLoading(false);
        setInfo("Account created! Please check your email to confirm your address before signing in.");
      } catch (ex) {
        try { await reqClient().auth.signOut({ scope: 'local' }); } catch {}
        setLoading(false); setErr(ex.message || "Registration failed.");
      }
    }
    return element("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4", style: { background: "rgba(0,0,0,0.75)", backdropFilter: "blur(6px)" }, onClick: (e) => e.target === e.currentTarget && onClose() },
      element("div", { className: "w-full max-w-sm rounded-2xl overflow-hidden border", style: { background: "#111111", borderColor: "#2a2418" } },
        element("div", { className: "px-6 py-4 border-b flex items-center justify-between", style: { borderColor: "#2a2418" } },
          element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, "Create HAVEN Account"),
          element("button", { type: "button", onClick: onClose, "aria-label": "Close registration modal", style: { color: "#7a6e58" } }, "\u2715")),
        info ? element("div", { className: "p-6 text-center" },
          element("p", { className: "text-sm font-semibold mb-2", style: { color: "#6fcf97" } }, "Confirm Your Email"),
          element("p", { className: "text-xs mb-4", style: { color: "#7a6e58" } }, info),
          element("button", { type: "button", onClick: onClose, className: "w-full py-2.5 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Back to Sign In"))
        : element("form", { onSubmit: handleRegister, className: "p-6 flex flex-col gap-3" },
          element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Full Name"),
            element("input", { type: "text", placeholder: "Maria Santos", value: fullName, onChange: (e) => setFullName(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
          element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Email Address"),
            element("input", { type: "email", placeholder: "maria@haven.com.ph", value: email, onChange: (e) => setEmail(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
          element("div", null,
            element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Password (min 6 characters)"),
            element("input", { type: "password", placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022", value: password, onChange: (e) => setPassword(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
          element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#a08050", background: "#1a1500", border: "1px solid #2a2418" } }, "New accounts are registered as Customer. Staff access is assigned by an authorized administrator."),
          err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
          element("button", { type: "submit", disabled: loading, className: "w-full py-2.5 rounded text-sm font-semibold mt-1", style: { background: "#c9a96e", color: "#0a0a0a" } }, loading ? "Creating account\u2026" : "Register & Sign In"))));
  }

  function LoginPage({ loginRole, notice, noticeTone, onLogin, onSelectRole, onBackPublic }) {
    const roleLabel = ROLE_LABELS[loginRole];
    const isCustomer = loginRole === 'customer';
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPass, setShowPass] = useState(false);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [slideIdx, setSlideIdx] = useState(0);
    const [showForgot, setShowForgot] = useState(false);
    const [showRegister, setShowRegister] = useState(false);

    useEffect(() => {
      const id = setInterval(() => setSlideIdx((i) => (i + 1) % HERO_SLIDES.length), 5000);
      return () => clearInterval(id);
    }, []);
    const slide = HERO_SLIDES[slideIdx];

    async function handleOAuth(provider) {
      if (loading || loginInFlight) return;
      setError("");
      const providerName = provider === "google" ? "Google" : "LinkedIn";
      try {
        const cfg = window.HAVEN_SUPABASE_CONFIG;
        if (!cfg?.url || !cfg?.anonKey) throw new Error("Authentication is unavailable.");
        const response = await fetch(cfg.url.replace(/\/$/, "") + "/auth/v1/settings", {
          headers: { apikey: cfg.anonKey },
          cache: "no-store"
        });
        if (!response.ok) throw new Error("Could not check sign-in availability.");
        const settings = await response.json();
        if (settings.external?.[provider] !== true) {
          setError(providerName + " sign-in is not enabled. Please sign in with your email and password.");
          return;
        }
        const { data, error: oauthErr } = await reqClient().auth.signInWithOAuth({
          provider, options: { redirectTo: window.location.origin, skipBrowserRedirect: true }
        });
        if (oauthErr || !data?.url) throw new Error("Could not start social sign-in.");
        window.location.assign(data.url);
      } catch (ex) {
        setError(providerName + " sign-in is temporarily unavailable. Please sign in with your email and password.");
      }
    }

    async function handleSubmit(e) {
      e.preventDefault(); setError("");
      const cleanEmail = email.trim();
      if (!cleanEmail || !password) { setError("Please enter your email and password."); return; }
      if (!isValidEmail(cleanEmail)) { setError("Please enter a valid email address."); return; }
      if (password.length < 6) { setError("Password must be at least 6 characters."); return; }
      if (loading || loginInFlight) return;
      setLoading(true);
      const attemptedRoute = route;
      try {
        const profile = await HAVEN_AUTH.signInForRole(cleanEmail, password, loginRole);
        if (route !== attemptedRoute) return;
        setLoading(false); onLogin(profile);
      } catch (ex) {
        if (route === attemptedRoute) { setLoading(false); setError(ex.message || "Authentication failed."); }
      }
    }

    return element(fragment, null,
      showForgot && element(ForgotPasswordModal, { onClose: () => setShowForgot(false) }),
      isCustomer && showRegister && element(RegisterModal, { onSuccess: (u) => { setShowRegister(false); if (u.role === 'customer') onLogin(u); else { reqClient().auth.signOut({ scope: 'local' }).catch(() => {}); setError("This account is not a customer account."); } }, onClose: () => setShowRegister(false) }),
      element("div", { className: "min-h-screen flex" },
        element("div", { className: "hidden lg:flex flex-col justify-between w-[52%] relative overflow-hidden", style: { background: "#0a0a0a" } },
          HERO_SLIDES.map((s, i) => element("img", { key: s.img, src: s.img, alt: s.title, className: "absolute inset-0 w-full h-full object-cover transition-opacity duration-1000", style: { opacity: i === slideIdx ? 0.45 : 0 } })),
          element("div", { className: "absolute inset-0", style: { background: "linear-gradient(to top, rgba(10,8,2,0.95) 0%, rgba(10,8,2,0.3) 60%, transparent 100%)" } }),
          element("div", { className: "relative z-10 p-10 flex items-center justify-between" },
            element(BrandMark),
            element("button", { type: "button", onClick: onBackPublic, className: "text-xs px-3 py-1.5 rounded border", style: { borderColor: "#2a2418", color: "#c9a96e", background: "rgba(17,17,17,0.8)" } }, "\u2190 Public Showcase")),
          element("div", { className: "relative z-10 p-10" },
            element("div", { className: "inline-flex items-center gap-1.5 px-2.5 py-1 rounded mb-3", style: { background: "rgba(201,169,110,0.15)", border: "1px solid rgba(201,169,110,0.3)" } },
              element("span", { className: "text-xs", style: { color: "#c9a96e" } }, `Featured Listing \u00B7 ${slide.type}`)),
            element("p", { style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontSize: 28, fontWeight: 300 } }, slide.title),
            element("p", { className: "text-sm mt-1 mb-2", style: { color: "#7a6e58" } }, slide.location),
            element("p", { style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e", fontSize: 20 } }, slide.price))),
        element("div", { className: "flex-1 flex flex-col justify-center px-8 sm:px-14 lg:px-16", style: { background: "#0d0d0d" } },
          element("div", { className: "max-w-sm w-full mx-auto lg:mx-0 py-10" },
            element("div", { className: "flex items-center justify-between mb-8 lg:hidden" },
              element(BrandMark),
              element("button", { type: "button", onClick: onBackPublic, className: "text-xs", style: { color: "#c9a96e" } }, "\u2190 Showcase")),
            element("p", { className: "text-xs font-medium tracking-widest uppercase mb-2", style: { color: "#c9a96e" } }, "HAVEN " + roleLabel + " Portal"),
            element("h1", { style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontSize: 28, fontWeight: 300 } }, roleLabel + " Login"),
            element("p", { className: "text-sm mb-5 mt-1", style: { color: "#a09080" } }, isCustomer ? "Sign in to browse, reserve and track properties." : "Restricted access. Sign in with your assigned " + roleLabel.toLowerCase() + " account."),
            notice && element("p", { role: noticeTone === 'success' ? 'status' : 'alert', className: "text-xs px-3 py-2 rounded mb-4", style: { color: noticeTone === 'success' ? '#6fcf97' : '#f87171', background: '#151515', border: '1px solid #3a3020' } }, notice),
            element("div", { className: "flex flex-wrap gap-2 mb-6", "aria-label": "Select login portal" },
              Object.entries(ROLE_LABELS).map(([role, label]) => element("button", { key: role, type: "button", disabled: loading, "aria-pressed": role === loginRole ? "true" : "false", onClick: () => { if (role !== loginRole) onSelectRole(role); }, className: "px-3 py-2 rounded text-xs font-semibold border", style: { borderColor: "#c9a96e", color: role === loginRole ? "#0a0a0a" : "#f0e6c8", background: role === loginRole ? "#c9a96e" : "#111111" } }, label))),
            isCustomer && element("div", { className: "flex gap-3 mb-6" },
              element("button", { type: "button", disabled: loading, onClick: () => handleOAuth("google"), className: "flex-1 flex items-center justify-center gap-2 py-2.5 rounded text-sm font-medium border", style: { borderColor: "#2a2418", color: "#f0e6c8", background: "#111111" } }, "Google"),
              element("button", { type: "button", disabled: loading, onClick: () => handleOAuth("linkedin_oidc"), className: "flex-1 flex items-center justify-center gap-2 py-2.5 rounded text-sm font-medium border", style: { borderColor: "#2a2418", color: "#f0e6c8", background: "#111111" } }, "LinkedIn")),
            isCustomer && element("div", { className: "flex items-center gap-3 mb-6" },
              element("div", { className: "flex-1 h-px", style: { background: "#2a2418" } }),
              element("span", { className: "text-xs", style: { color: "#5a5248" } }, "or continue with email"),
              element("div", { className: "flex-1 h-px", style: { background: "#2a2418" } })),
            element("form", { onSubmit: handleSubmit, className: "flex flex-col gap-4" },
              element("div", null,
                element("label", { htmlFor: 'login-email', className: "block text-xs font-medium mb-1.5", style: { color: "#f0e6c8" } }, "Email address"),
                element("input", { id: 'login-email', name: 'email', autoComplete: 'username', disabled: loading, type: "email", value: email, onChange: (e) => setEmail(e.target.value), placeholder: "you@haven.com.ph", className: "w-full px-4 py-3 rounded text-sm outline-none border", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } })),
              element("div", null,
                element("div", { className: "flex justify-between items-center mb-1.5" },
                  element("label", { htmlFor: 'login-password', className: "text-xs font-medium", style: { color: "#f0e6c8" } }, "Password"),
                  element("button", { type: "button", onClick: () => setShowForgot(true), className: "text-xs hover:underline", style: { color: "#c9a96e" } }, "Forgot password?")),
                element("div", { className: "relative" },
                  element("input", { id: 'login-password', name: 'password', autoComplete: 'current-password', disabled: loading, type: showPass ? "text" : "password", value: password, onChange: (e) => setPassword(e.target.value), placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022", className: "w-full px-4 py-3 rounded text-sm outline-none border pr-14", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } }),
                  element("button", { type: "button", onClick: () => setShowPass(!showPass), className: "absolute right-3 top-1/2 -translate-y-1/2 text-xs", style: { color: "#7a6e58" } }, showPass ? "Hide" : "Show"))),
              error && element("p", { role: 'alert', className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, error),
              element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold mt-1", style: { background: loading ? "#a08050" : "#c9a96e", color: "#0a0a0a" } }, loading ? "Signing in\u2026" : "Sign in to " + roleLabel + " portal")),
            isCustomer ? element("p", { className: "text-xs text-center mt-6", style: { color: "#a09080" } },
              "New to HAVEN? ",
              element("button", { type: "button", onClick: () => setShowRegister(true), className: "hover:underline", style: { color: "#c9a96e" } }, "Create an account")) : element("p", { className: "text-xs text-center mt-6", style: { color: "#a09080" } }, "Staff accounts must be provisioned by an authorized administrator.")))));
  }
  return LoginPage;
})();

// ─── Property Cards & Modal ───────────────────────────────────────────────────
function PropertyCard({ property: p, classifications, onClick }) {
  return element("div", { onClick, className: "rounded-lg overflow-hidden border cursor-pointer group transition-all hover:-translate-y-0.5 hover:shadow-lg", style: { background: "#111111", borderColor: "#2a2418" } },
    element("div", { className: "relative overflow-hidden", style: { height: 200, background: "#1a1a1a" } },
      element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 opacity-85" }),
      element("div", { className: "absolute top-3 left-3 flex items-center gap-1.5" },
        element(StatusBadge, { status: p.status }),
        element(ClassificationBadge, { property: p, descriptions: classifications })),
      element("div", { className: "absolute top-3 right-3" },
        element("span", { className: "text-xs px-2 py-1 rounded", style: { background: "rgba(0,0,0,0.7)", color: "#c9a96e", border: "1px solid #2a2418" } }, p.type))),
    element("div", { className: "p-4" },
      element("h3", { className: "font-semibold text-sm leading-tight mb-1", style: { color: "#f0e6c8" } }, p.title),
      element("p", { className: "text-xs mb-3 truncate", style: { color: "#7a6e58" } }, p.address),
      element("p", { className: "text-lg font-semibold mb-3", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
      element("div", { className: "flex items-center gap-4 text-xs", style: { color: "#7a6e58" } },
        element("span", null, `${p.beds} bd`),
        element("span", null, `${p.baths} ba`),
        element("span", null, `${Number(p.sqft || 0).toLocaleString()} ft\u00B2`)),
      element("div", { className: "mt-3 pt-3 border-t flex items-center justify-between", style: { borderColor: "#1e1e1e" } },
        element("span", { className: "text-xs", style: { color: "#7a6e58" } }, `Agent: ${(p.agent || "").split(" ")[0]}`),
        element("span", { className: "text-xs font-medium", style: { color: "#c9a96e" } }, "View details \u2192"))));
}

function PropertyRow({ property: p, classifications, onClick }) {
  return element("div", { onClick, className: "flex gap-4 rounded-lg border cursor-pointer overflow-hidden", style: { background: "#111111", borderColor: "#2a2418" } },
    element("div", { className: "relative flex-shrink-0 w-36 h-24", style: { background: "#1a1a1a" } },
      element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-85" })),
    element("div", { className: "flex-1 py-3 pr-4 flex flex-col justify-between min-w-0" },
      element("div", { className: "flex items-start justify-between gap-2" },
        element("div", { className: "min-w-0" },
          element("p", { className: "font-semibold text-sm truncate", style: { color: "#f0e6c8" } }, p.title),
          element("p", { className: "text-xs truncate mt-0.5", style: { color: "#7a6e58" } }, p.address)),
        element("div", { className: "flex items-center gap-1.5" },
          element(ClassificationBadge, { property: p, descriptions: classifications }),
          element(StatusBadge, { status: p.status }))),
      element("div", { className: "flex items-center gap-4 mt-1" },
        element("span", { className: "font-semibold text-base", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
        element("span", { className: "text-xs", style: { color: "#7a6e58" } }, `${p.beds}bd \u00B7 ${p.baths}ba \u00B7 ${Number(p.sqft || 0).toLocaleString()} ft\u00B2`),
        element("span", { className: "text-xs hidden sm:block", style: { color: "#7a6e58" } }, p.type))));
}

function PropertyModal({ property: p, classifications, mode, onClose, onRequireAuth, onProceedPortal }) {
  const [showBlueprint, setShowBlueprint] = useState(false);
  return element("div", { className: "fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-6", style: { background: "rgba(0,0,0,0.8)", backdropFilter: "blur(6px)" }, onClick: (e) => e.target === e.currentTarget && onClose() },
    element("div", { className: "w-full sm:max-w-3xl max-h-[95vh] rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col border", style: { background: "#111111", borderColor: "#2a2418" } },
      element("div", { className: "relative flex-shrink-0", style: { height: 220, background: "#1a1a1a" } },
        element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-75" }),
        element("div", { className: "absolute inset-0", style: { background: "linear-gradient(to top, rgba(10,8,2,0.9) 0%, transparent 60%)" } }),
        element("button", { type: "button", onClick: onClose, "aria-label": "Close property details", className: "absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center", style: { background: "rgba(0,0,0,0.65)", color: "#c9a96e", border: "1px solid #2a2418" } }, "\u2715"),
        element("div", { className: "absolute bottom-4 left-5 right-16" },
          element("div", { className: "flex flex-wrap items-center gap-2 mb-1" },
            element(StatusBadge, { status: p.status }),
            element(ClassificationBadge, { property: p, descriptions: classifications }),
            element("span", { className: "text-xs", style: { color: "#a09080" } }, p.type)),
          element("h2", { className: "text-xl font-light", style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8" } }, p.title),
          element("p", { className: "text-xs mt-0.5", style: { color: "#a09080" } }, p.address))),
      element("div", { className: "overflow-y-auto flex-1 p-5" },
        element("div", { className: "flex flex-wrap items-center justify-between gap-4 mb-5" },
          element("div", null,
            element("p", { className: "text-2xl font-light", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
            element("p", { className: "text-xs mt-0.5", style: { color: "#7a6e58" } }, `Listed by ${p.agent}`)),
          element("div", { className: "flex gap-4" }, [
            { value: p.beds, label: "Beds" },
            { value: p.baths, label: "Baths" },
            { value: Number(p.sqft || 0).toLocaleString(), label: "Sq ft" },
            { value: p.yearBuilt, label: "Built" },
          ].map(({ value, label }) => element("div", { key: label, className: "text-center" },
            element("p", { className: "text-base font-semibold", style: { color: "#f0e6c8" } }, value),
            element("p", { className: "text-xs", style: { color: "#7a6e58" } }, label))))),
        element("p", { className: "text-sm leading-relaxed mb-5", style: { color: "#a09080" } }, p.description),
        element("h4", { className: "text-xs font-semibold tracking-widest uppercase mb-3", style: { color: "#7a6e58" } }, "Amenities"),
        element("div", { className: "grid grid-cols-2 gap-2 mb-6" }, (p.amenities || []).map((a) => element("div", { key: a, className: "flex items-center gap-2 text-sm", style: { color: "#a09080" } },
          element("span", { className: "w-1.5 h-1.5 rounded-full flex-shrink-0", style: { background: "#c9a96e" } }), a))),
        element("div", { className: "flex flex-wrap gap-3" },
          element("button", { type: "button", onClick: () => setShowBlueprint(true), className: "px-4 py-3 rounded text-sm font-semibold border", style: { borderColor: "#c9a96e", color: "#c9a96e", background: "transparent" } }, "View Blueprint / Floor Plan"),
          mode === "public" && element("button", { type: "button", onClick: onRequireAuth, className: "flex-1 py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Sign In to Inquire or Reserve"),
          mode === "customer" && element("button", { type: "button", onClick: onProceedPortal, className: "flex-1 py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, p.status === "Available" ? "Proceed in Customer Portal" : "Inquire / View in Portal")))),
    showBlueprint && element(BlueprintViewerModal, { property: p, onClose: () => setShowBlueprint(false) }));
}

// ─── Agent Portal (Catalog, Property CRUD, Messages, Reservations/Viewings, Analytics) ───
function CatalogPage({ agentName, currentUser, onLogout, onOpenPublic, embedded = false, portalRole = 'agent', initialTab = 'Catalog' }) {
  const [properties, setProperties] = useState([]);
  const [classifications, setClassifications] = useState([]);
  const [agents, setAgents] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [viewings, setViewings] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notifyInfo, setNotifyInfo] = useState("");
  const [activeTab, setActiveTab] = useState(initialTab);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [classFilter, setClassFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sortBy, setSortBy] = useState("price-desc");
  const [selected, setSelected] = useState(null);
  const [blueprintProp, setBlueprintProp] = useState(null);
  const [view, setView] = useState("grid");
  const [selectedInquiryId, setSelectedInquiryId] = useState(null);
  const [editingProp, setEditingProp] = useState(null);
  const [showNewProp, setShowNewProp] = useState(false);
  const [busyId, setBusyId] = useState(null);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [props, inqs, resvs, revs, clsRows, agRows] = await Promise.all([
        HAVEN_API.fetchProperties(),
        HAVEN_API.fetchInquiries(),
        HAVEN_API.fetchReservations(),
        HAVEN_API.fetchRevenues(),
        HAVEN_EXT_API.fetchClassifications().catch(() => []),
        HAVEN_EXT_API.listAgents().catch(() => []),
      ]);
      setProperties(props);
      setInquiries(inqs);
      setReservations(resvs);
      setTransactions(revs);
      setClassifications(clsRows);
      setAgents(agRows);
      if (!selectedInquiryId && inqs.length > 0) setSelectedInquiryId(inqs[0].id);
      try {
        const vw = await HAVEN_API.fetchViewings();
        setViewings(vw);
      } catch (err) { setError('Viewing appointments could not be loaded. ' + (err?.message || 'Please try again.')); }
    } catch (err) {
      setError((err && err.message) || "Failed to load portal data from Supabase.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    loadAll();
    const u1 = HAVEN_API.subscribe('agent-props', 'properties', null, loadAll);
    const u2 = HAVEN_API.subscribe('agent-resv', 'reservations', null, loadAll);
    const u3 = HAVEN_API.subscribe('agent-revs', 'revenues', null, loadAll);
    return () => { u1(); u2(); u3(); };
  }, []);

  async function handleStatusChange(id, newStatus) {
    setError(""); setBusyId(`prop-${id}`);
    try {
      const updated = await HAVEN_API.updatePropertyStatus(id, newStatus);
      setProperties((prev) => prev.map((p) => (p.id === id ? updated : p)));
    } catch (err) { setError((err && err.message) || "Could not update property status."); }
    finally { setBusyId(null); }
  }
  async function handleDeleteProperty(id) {
    if (!window.confirm('Delete this property and its linked inquiries, reservations, and payment records? This cannot be undone.')) return;
    setError(""); setBusyId(`del-${id}`);
    try {
      await HAVEN_API.deleteProperty(id);
      setProperties((prev) => prev.filter((p) => p.id !== id));
    } catch (err) { setError((err && err.message) || "Could not delete property."); }
    finally { setBusyId(null); }
  }
  async function handleReservationAction(id, status) {
    setError(""); setBusyId(`res-${id}`);
    try {
      await HAVEN_API.updateReservationStatus(id, status);
      await loadAll();
    } catch (err) { setError((err && err.message) || "Could not update reservation."); }
    finally { setBusyId(null); }
  }
  async function handleViewingAction(id, status) {
    setError(""); setNotifyInfo(""); setBusyId(`vw-${id}`);
    try {
      const updated = await HAVEN_API.updateViewingStatus(id, status);
      setViewings((prev) => prev.map((v) => (v.id === id ? updated : v)));
      if (status === 'confirmed' || status === 'cancelled') {
        const ev = status === 'confirmed' ? 'confirmation' : 'cancellation';
        const res = await HAVEN_EXT_API.triggerNotification(id, ev);
        setNotifyInfo(`Notification (${ev}) — Email: ${res?.email?.status || 'unavailable'}, SMS: ${res?.sms?.status || 'unavailable'}`);
      }
    } catch (err) { setError((err && err.message) || "Could not update viewing appointment."); }
    finally { setBusyId(null); }
  }
  async function handleApproveReschedule(v) {
    if (!v.reschedule_requested_at) return;
    setError(""); setNotifyInfo(""); setBusyId(`vw-${v.id}`);
    try {
      const updated = await HAVEN_EXT_API.applyReschedule(v.id, v.reschedule_requested_at);
      setViewings((prev) => prev.map((row) => (row.id === v.id ? updated : row)));
      const res = await HAVEN_EXT_API.triggerNotification(v.id, 'rescheduling');
      setNotifyInfo(`Notification (rescheduling) — Email: ${res?.email?.status || 'unavailable'}, SMS: ${res?.sms?.status || 'unavailable'}`);
    } catch (err) { setError((err && err.message) || "Could not reschedule appointment."); }
    finally { setBusyId(null); }
  }
  async function handleVerifyRevenue(id) {
    setError(""); setBusyId(`rev-${id}`);
    try {
      const updated = await HAVEN_API.verifyRevenue(id);
      setTransactions((prev) => prev.map((t) => (t.id === id ? updated : t)));
    } catch (err) { setError((err && err.message) || "Could not verify payment."); }
    finally { setBusyId(null); }
  }
  async function handleRejectRevenue(id) {
    setError(""); setBusyId(`rev-${id}`);
    try {
      const updated = await HAVEN_API.rejectRevenue(id, "Unverified reference number");
      setTransactions((prev) => prev.map((t) => (t.id === id ? updated : t)));
    } catch (err) { setError((err && err.message) || "Could not reject payment."); }
    finally { setBusyId(null); }
  }

  const tabs = ["Catalog", "Manage Properties", "Messages", "Reservations & Viewings", "Payments & Analytics"];
  const filtered = properties
    .filter((p) => {
      const q = search.toLowerCase();
      const matchClass = classFilter === "All"
        || (classFilter === "Unclassified" ? !p.classification : p.classification === classFilter);
      return (p.title.toLowerCase().includes(q) || p.address.toLowerCase().includes(q) || p.type.toLowerCase().includes(q))
        && (typeFilter === "All" || p.type === typeFilter)
        && matchClass
        && (statusFilter === "All" || p.status === statusFilter);
    })
    .sort((a, b) => sortBy === "price-asc" ? a.priceRaw - b.priceRaw : sortBy === "price-desc" ? b.priceRaw - a.priceRaw : b.sqft - a.sqft);

  const selectedInquiry = inquiries.find((i) => i.id === selectedInquiryId) || inquiries[0] || null;
  const verifiedRevenue = transactions.filter((t) => t.verified).reduce((s, t) => s + Number(t.total_revenue || 0), 0);
  const pendingRevenue = transactions.filter((t) => !t.verified && t.status !== 'rejected').reduce((s, t) => s + Number(t.total_revenue || 0), 0);

  return element("div", { className: "min-h-screen flex flex-col", style: { background: "#0a0a0a" } },
    !embedded && element("header", { className: "flex items-center justify-between px-6 py-4 border-b sticky top-0 z-20", style: { background: "#111111", borderColor: "#2a2418" } },
      element(BrandMark, { subtitle: portalRole === 'admin' ? 'Admin Operations' : 'Agent Portal' }),
      element("nav", { className: "hidden lg:flex items-center gap-5 text-xs" },
        tabs.map((t) => element("button", { type: "button", key: t, onClick: () => setActiveTab(t), style: { color: activeTab === t ? "#c9a96e" : "#7a6e58", fontWeight: activeTab === t ? 600 : 400 } }, t))),
      element("div", { className: "flex items-center gap-3" },
        element("button", { type: "button", onClick: onOpenPublic, className: "text-xs px-3 py-1.5 rounded border", style: { borderColor: "#2a2418", color: "#a09080" } }, "Public Site"),
        element("button", { type: "button", onClick: onLogout, className: "text-xs px-3 py-1.5 rounded border", style: { borderColor: "#2a2418", color: "#c9a96e" } }, `Sign Out (${agentName.split(" ")[0]})`))),
    element("div", { className: embedded ? "flex flex-wrap gap-2 px-6 pt-4" : "flex lg:hidden gap-2 px-6 pt-4 overflow-x-auto", "aria-label": "Operations sections" },
      tabs.map((t) => element("button", { type: "button", key: t, onClick: () => setActiveTab(t), className: "px-3 py-1.5 rounded text-xs font-medium border flex-shrink-0", style: { borderColor: activeTab === t ? "#c9a96e" : "#2a2418", background: activeTab === t ? "#c9a96e" : "#111111", color: activeTab === t ? "#0a0a0a" : "#7a6e58" } }, t))),
    error && element("div", { className: "mx-6 mt-4 p-3 rounded border text-xs flex items-center justify-between gap-3", style: { background: "#2a1215", borderColor: "#63292d", color: "#f87171" } },
      element("span", null, error),
      element("button", { type: "button", onClick: () => setError(""), className: "underline flex-shrink-0" }, "Dismiss")),

    activeTab === "Catalog" && element("main", { className: "px-6 py-6 flex-1 max-w-6xl w-full mx-auto" },
      element("div", { className: "flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5" },
        element("div", null,
          element("h2", { className: "text-2xl", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Property Catalog"),
          element("p", { className: "text-sm mt-0.5", style: { color: "#7a6e58" } }, `${filtered.length} ${filtered.length === 1 ? "listing" : "listings"} found`)),
        element("div", { className: "flex items-center gap-2" },
          element("button", { type: "button", onClick: loadAll, className: "px-3 py-1.5 rounded text-xs border", style: { borderColor: "#2a2418", background: "#111111", color: "#c9a96e" } }, loading ? "Loading\u2026" : "Refresh"),
          element("button", { type: "button", onClick: () => setView("grid"), className: "px-3 py-1.5 rounded text-xs", style: { background: view === "grid" ? "#c9a96e" : "#111111", color: view === "grid" ? "#0a0a0a" : "#7a6e58" } }, "Grid"),
          element("button", { type: "button", onClick: () => setView("list"), className: "px-3 py-1.5 rounded text-xs", style: { background: view === "list" ? "#c9a96e" : "#111111", color: view === "list" ? "#0a0a0a" : "#7a6e58" } }, "List"))),
      element("div", { className: "flex flex-wrap gap-3 mb-6" },
        element("input", { type: "text", placeholder: "Search address, name\u2026", value: search, onChange: (e) => setSearch(e.target.value), className: "flex-1 min-w-48 px-3 py-2 rounded text-xs border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } }),
        havenTypeFilterOptions(properties).map((t) => element("button", { type: "button", key: t, onClick: () => setTypeFilter(t), className: "px-3 py-2 rounded text-xs border", style: { borderColor: typeFilter === t ? "#c9a96e" : "#2a2418", background: typeFilter === t ? "#c9a96e" : "#111111", color: typeFilter === t ? "#0a0a0a" : "#7a6e58" } }, t)),
        element("select", { value: classFilter, "aria-label": "Filter by property class", onChange: (e) => setClassFilter(e.target.value), className: "px-3 py-2 rounded text-xs border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } },
          ["All", "1st Class", "2nd Class", "3rd Class", "Unclassified"].map((c) => element("option", { key: c, value: c }, c === "All" ? "All Classes" : c))),
        ["All", "Available", "Reserved", "Sold"].map((s) => element("button", { type: "button", key: s, onClick: () => setStatusFilter(s), className: "px-3 py-2 rounded text-xs border", style: { borderColor: statusFilter === s ? "#c9a96e" : "#2a2418", background: statusFilter === s ? "#c9a96e" : "#111111", color: statusFilter === s ? "#0a0a0a" : "#7a6e58" } }, s)),
        element("select", { value: sortBy, onChange: (e) => setSortBy(e.target.value), className: "px-3 py-2 rounded text-xs border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } },
          element("option", { value: "price-desc" }, "Price: High \u2192 Low"),
          element("option", { value: "price-asc" }, "Price: Low \u2192 High"),
          element("option", { value: "sqft" }, "Area: Largest"))),
      filtered.length === 0 ? element("p", { className: "text-sm py-16 text-center", style: { color: "#7a6e58" } }, loading ? "Loading listings\u2026" : "No properties match your filters.")
      : view === "grid" ? element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5" }, filtered.map((p) => element(PropertyCard, { key: p.id, property: p, classifications, onClick: () => setSelected(p) })))
      : element("div", { className: "flex flex-col gap-3" }, filtered.map((p) => element(PropertyRow, { key: p.id, property: p, classifications, onClick: () => setSelected(p) })))),

    activeTab === "Manage Properties" && element("main", { className: "px-6 py-6 flex-1 max-w-5xl w-full mx-auto" },
      portalRole === 'admin' && element(HavenClassificationManager, { onUpdated: loadAll }),
      element("div", { className: "flex items-center justify-between gap-4 mb-6" },
        element("div", null,
          element("h2", { className: "text-2xl", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Manage Properties"),
          element("p", { className: "text-sm", style: { color: "#7a6e58" } }, "Create, edit, classify, manage blueprints, or remove listings")),
        element("div", { className: "flex gap-2" },
          properties.length === 0 && element("button", { type: "button", onClick: async () => { try { const s = await HAVEN_API.seedProperties(); setProperties(s); } catch (e) { setError(e.message); } }, className: "px-4 py-2 rounded text-xs font-semibold border", style: { borderColor: "#c9a96e", color: "#c9a96e" } }, "Load Sample Properties"),
          element("button", { type: "button", onClick: () => { setEditingProp(null); setShowNewProp(true); }, className: "px-4 py-2 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "+ Add Property"))),
      (showNewProp || editingProp) && element(PropertyEditorModal, {
        initial: editingProp,
        defaultAgent: agentName,
        agents,
        onClose: () => { setShowNewProp(false); setEditingProp(null); },
        onSaved: (saved) => {
          setProperties((prev) => editingProp ? prev.map((p) => p.id === saved.id ? saved : p) : [...prev, saved]);
          setShowNewProp(false); setEditingProp(null);
        }
      }),
      blueprintProp && element(BlueprintManagerModal, { property: blueprintProp, onClose: () => setBlueprintProp(null) }),
      element("div", { className: "flex flex-col gap-3" }, properties.map((p) => element("div", { key: p.id, className: "flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-lg border", style: { background: "#111111", borderColor: "#2a2418" } },
        element("div", { className: "flex items-center gap-4 min-w-0" },
          element("img", { src: p.img, alt: p.title, className: "w-16 h-12 rounded object-cover flex-shrink-0" }),
          element("div", { className: "min-w-0" },
            element("div", { className: "flex flex-wrap items-center gap-2" },
              element("p", { className: "font-semibold text-sm truncate", style: { color: "#f0e6c8" } }, p.title),
              element(ClassificationBadge, { property: p, descriptions: classifications })),
            element("p", { className: "text-xs truncate", style: { color: "#7a6e58" } }, `${p.price} \u00B7 ${p.type} \u00B7 Agent: ${p.agent}`))),
        element("div", { className: "flex flex-wrap items-center gap-2 flex-shrink-0" },
          ["Available", "Reserved", "Sold"].map((st) => element("button", { type: "button", key: st, disabled: busyId === `prop-${p.id}`, onClick: () => handleStatusChange(p.id, st), className: "px-2.5 py-1 rounded text-xs border", style: { borderColor: p.status === st ? "#c9a96e" : "#2a2418", background: p.status === st ? "#2a1f0a" : "#1a1a1a", color: p.status === st ? "#c9a96e" : "#7a6e58" } }, st)),
          element("button", { type: "button", onClick: () => setBlueprintProp(p), className: "px-2.5 py-1 rounded text-xs border", style: { borderColor: "#5c4b2c", color: "#c9a96e" } }, "Blueprints"),
          element("button", { type: "button", onClick: () => { setShowNewProp(false); setEditingProp(p); }, className: "px-2.5 py-1 rounded text-xs border", style: { borderColor: "#2a2418", color: "#f0e6c8" } }, "Edit"),
          element("button", { type: "button", disabled: busyId === `del-${p.id}`, onClick: () => handleDeleteProperty(p.id), className: "px-2.5 py-1 rounded text-xs border", style: { borderColor: "#63292d", color: "#f87171" } }, "Delete")))))),

    activeTab === "Messages" && element("main", { className: "px-6 py-6 flex-1 max-w-6xl w-full mx-auto" },
      element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Inquiries & Real-Time Messaging"),
      element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, `${inquiries.length} client inquiries`),
      inquiries.length === 0 ? element("div", { className: "p-10 rounded-lg border text-center text-sm", style: { background: "#111111", borderColor: "#2a2418", color: "#7a6e58" } }, "No client inquiries recorded yet.")
      : element("div", { className: "grid grid-cols-1 md:grid-cols-3 gap-5" },
        element("div", { className: "flex flex-col gap-2" }, inquiries.map((inq) => element("button", { type: "button", key: inq.id, onClick: () => setSelectedInquiryId(inq.id), className: "p-3 rounded-lg border text-left", style: { background: selectedInquiry?.id === inq.id ? "#1a1a1a" : "#111111", borderColor: selectedInquiry?.id === inq.id ? "#c9a96e" : "#2a2418" } },
          element("div", { className: "flex items-center justify-between gap-2 mb-1" },
            element("p", { className: "text-sm font-semibold truncate", style: { color: "#f0e6c8" } }, inq.name),
            element(StatusBadge, { status: inq.status || "pending" })),
          element("p", { className: "text-xs truncate", style: { color: "#c9a96e" } }, inq.property_title),
          element("p", { className: "text-xs truncate mt-0.5", style: { color: "#7a6e58" } }, inq.email)))),
        element("div", { className: "md:col-span-2" }, selectedInquiry && element(MessagingPanel, { inquiry: selectedInquiry, currentUser })))),

    activeTab === "Reservations & Viewings" && element("main", { className: "px-6 py-6 flex-1 max-w-6xl w-full mx-auto" },
      element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Reservations & Viewing Appointments"),
      element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Approve 48-hour property holds, manage agent availability, and oversee Asia/Manila viewings"),
      notifyInfo && element("div", { className: "mb-4 p-3 rounded border text-xs flex items-center justify-between gap-2", style: { background: "#141414", borderColor: "#5c4b2c", color: "#c9a96e" } },
        element("span", null, notifyInfo),
        element("button", { type: "button", onClick: () => setNotifyInfo(""), className: "underline" }, "Dismiss")),
      element(AgentAvailabilityManager, { currentUser, portalRole }),
      element("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-6" },
        element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
          element("p", { className: "text-xs uppercase tracking-widest mb-4", style: { color: "#c9a96e" } }, `Reservations (${reservations.length})`),
          reservations.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "No reservations yet.")
          : element("div", { className: "flex flex-col gap-3" }, reservations.map((r) => element("div", { key: r.id, className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
            element("div", { className: "flex items-center justify-between gap-2 mb-1" },
              element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, r.property_title),
              element(StatusBadge, { status: r.status })),
            element("p", { className: "text-xs", style: { color: "#a09080" } }, `${r.client_name} \u00B7 ${r.client_email} \u00B7 Viewing: ${r.viewing_date}`),
            r.status === "pending" && element("p", { className: "text-xs mt-1", style: { color: "#c9a96e" } }, `Hold: ${timeRemaining(r.hold_expires_at)}`),
            (r.status === "pending" || r.status === "confirmed") && element("div", { className: "flex gap-2 mt-3" },
              r.status === "pending" && element("button", { type: "button", disabled: busyId === `res-${r.id}`, onClick: () => handleReservationAction(r.id, "confirmed"), className: "px-3 py-1 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Approve"),
              element("button", { type: "button", disabled: busyId === `res-${r.id}`, onClick: () => handleReservationAction(r.id, "cancelled"), className: "px-3 py-1 rounded text-xs border", style: { borderColor: "#63292d", color: "#f87171" } }, "Cancel"))))),
        element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
          element("p", { className: "text-xs uppercase tracking-widest mb-4", style: { color: "#c9a96e" } }, `Viewing Appointments (${viewings.length})`),
          viewings.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "No viewing appointments scheduled yet.")
          : element("div", { className: "flex flex-col gap-3" }, viewings.map((v) => element("div", { key: v.id, className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
            element("div", { className: "flex items-center justify-between gap-2 mb-1" },
              element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, v.property_title),
              element(StatusBadge, { status: v.status })),
            element("p", { className: "text-xs", style: { color: "#a09080" } }, `${v.client_name} \u00B7 ${havenFormatManila(v.scheduled_at)} \u00B7 Agent: ${v.agent_name}`),
            v.reschedule_requested_at && element("p", { className: "text-xs mt-1", style: { color: "#fbbf24" } }, `Reschedule requested: ${havenFormatManila(v.reschedule_requested_at)}${v.reschedule_reason ? ` (${v.reschedule_reason})` : ''}`),
            v.status !== "cancelled" && v.status !== "completed" && element("div", { className: "flex flex-wrap gap-2 mt-3" },
              v.reschedule_requested_at && element("button", { type: "button", disabled: busyId === `vw-${v.id}`, onClick: () => handleApproveReschedule(v), className: "px-3 py-1 rounded text-xs font-semibold", style: { background: "#fbbf24", color: "#0a0a0a" } }, "Approve Reschedule"),
              v.status === "scheduled" && element("button", { type: "button", disabled: busyId === `vw-${v.id}`, onClick: () => handleViewingAction(v.id, "confirmed"), className: "px-3 py-1 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Confirm"),
              element("button", { type: "button", disabled: busyId === `vw-${v.id}`, onClick: () => handleViewingAction(v.id, "completed"), className: "px-3 py-1 rounded text-xs border", style: { borderColor: "#1a4a2a", color: "#6fcf97" } }, "Mark Completed"),
              element("button", { type: "button", disabled: busyId === `vw-${v.id}`, onClick: () => handleViewingAction(v.id, "cancelled"), className: "px-3 py-1 rounded text-xs border", style: { borderColor: "#63292d", color: "#f87171" } }, "Cancel")))))))),

    activeTab === "Payments & Analytics" && element("main", { className: "px-6 py-6 flex-1 max-w-6xl w-full mx-auto" },
      element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Payments & Revenue Analytics"),
      element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Verified revenue metrics, pending approvals, and downloadable acknowledgments"),
      element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6" }, [
        { label: "Total Portfolio Value", value: fmtPesoShort(properties.reduce((s, p) => s + p.priceRaw, 0)) },
        { label: "Available Listings", value: `${properties.filter((p) => p.status === "Available").length} / ${properties.length}` },
        { label: "Verified Revenue", value: fmtPesoShort(verifiedRevenue) },
        { label: "Pending Verification", value: fmtPesoShort(pendingRevenue) },
      ].map(({ label, value }) => element("div", { key: label, className: "p-5 rounded-lg border", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs mb-2", style: { color: "#7a6e58" } }, label),
        element("p", { className: "text-xl font-semibold", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, value)))),
      element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, `Revenue Ledger (${transactions.length})`),
        transactions.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "No payment transactions recorded yet.")
        : element("div", { className: "flex flex-col gap-3" }, transactions.map((t) => element("div", { key: t.id, className: "p-4 rounded border flex flex-col md:flex-row md:items-center justify-between gap-3", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
          element("div", null,
            element("div", { className: "flex items-center gap-2 mb-1" },
              element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, `${t.property_title} \u00B7 ${t.client_name}`),
              element(StatusBadge, { status: t.verified ? "verified" : (t.status || "pending") })),
            element("p", { className: "text-xs", style: { color: "#7a6e58" } }, `${t.mode_type} \u00B7 Ref: ${t.ref_no} \u00B7 Down Payment: ${fmtPeso(t.down_payment)} \u00B7 Total: ${fmtPeso(t.total_revenue)}`)),
          element("div", { className: "flex flex-wrap gap-2 flex-shrink-0" },
            element("button", { type: "button", onClick: () => downloadPaymentReceipt(t), className: "px-3 py-1.5 rounded text-xs border", style: { borderColor: "#2a2418", color: "#c9a96e" } }, "Download Receipt"),
            !t.verified && t.status !== "rejected" && element(fragment, null,
              element("button", { type: "button", disabled: busyId === `rev-${t.id}`, onClick: () => handleVerifyRevenue(t.id), className: "px-3 py-1.5 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Verify"),
              element("button", { type: "button", disabled: busyId === `rev-${t.id}`, onClick: () => handleRejectRevenue(t.id), className: "px-3 py-1.5 rounded text-xs border", style: { borderColor: "#63292d", color: "#f87171" } }, "Reject"))))))))),

    selected && element(PropertyModal, { property: selected, classifications, mode: "agent", onClose: () => setSelected(null) }));
}

function PropertyEditorModal({ initial, defaultAgent, agents, onClose, onSaved }) {
  const [form, setForm] = useState(() => initial ? {
    title: initial.title, address: initial.address, priceRaw: String(initial.priceRaw),
    beds: String(initial.beds), baths: String(initial.baths), sqft: String(initial.sqft),
    type: initial.type, classification: initial.classification || "", status: initial.status, img: initial.img,
    agent_id: initial.agentId || "", agent_name: initial.agent, description: initial.description,
    amenities: (initial.amenities || []).join(", "), year_built: String(initial.yearBuilt), parking: String(initial.parking)
  } : {
    title: "", address: "", priceRaw: "120000000", beds: "3", baths: "3", sqft: "2400",
    type: "Condominium", classification: "", status: "Available",
    img: "https://images.unsplash.com/photo-1628744876497-eb30460be9f6?w=800&h=550&fit=crop&auto=format",
    agent_id: (agents && agents[0] && agents[0].id) || "",
    agent_name: (agents && agents[0] && agents[0].full_name) || defaultAgent || "HAVEN Agent",
    description: "", amenities: "Concierge 24/7, Gym, Pool", year_built: "2024", parking: "2"
  });
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const typeOptions = HAVEN_PROPERTY_TYPES.includes(form.type) ? HAVEN_PROPERTY_TYPES : [...HAVEN_PROPERTY_TYPES, form.type];

  async function handleSubmit(e) {
    e.preventDefault(); setErr("");
    const priceNum = Number(form.priceRaw);
    if (!form.title.trim() || !form.address.trim() || !priceNum || priceNum <= 0) {
      setErr("Title, address, and a valid positive price are required.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        address: form.address.trim(),
        price: fmtPesoShort(priceNum),
        price_raw: priceNum,
        beds: parseInt(form.beds || "0", 10),
        baths: parseInt(form.baths || "0", 10),
        sqft: Math.max(1, parseInt(form.sqft || "1000", 10)),
        type: form.type,
        classification: havenSupportsClassification(form.type) ? (form.classification || null) : null,
        status: form.status,
        img: form.img.trim(),
        agent_id: form.agent_id || null,
        agent_name: form.agent_name.trim() || "HAVEN Agent",
        description: form.description.trim() || "Curated luxury residence.",
        amenities: form.amenities.split(",").map((s) => s.trim()).filter(Boolean),
        year_built: parseInt(form.year_built || "2024", 10),
        parking: parseInt(form.parking || "0", 10),
      };
      const saved = initial ? await HAVEN_API.updateProperty(initial.id, payload) : await HAVEN_API.createProperty(payload);
      onSaved(saved);
    } catch (ex) { setErr(ex.message || "Failed to save property."); }
    finally { setSaving(false); }
  }

  return element("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4", style: { background: "rgba(0,0,0,0.8)" }, onClick: (e) => e.target === e.currentTarget && onClose() },
    element("form", { onSubmit: handleSubmit, className: "w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border p-6 flex flex-col gap-3", style: { background: "#111111", borderColor: "#2a2418" } },
      element("div", { className: "flex items-center justify-between mb-2" },
        element("h3", { className: "text-lg", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, initial ? "Edit Property" : "Add New Property"),
        element("button", { type: "button", onClick: onClose, style: { color: "#7a6e58" } }, "\u2715")),
      [
        { k: "title", l: "Title", t: "text" },
        { k: "address", l: "Address", t: "text" },
        { k: "priceRaw", l: "Price (PHP numeric)", t: "number" },
        { k: "img", l: "Image URL", t: "url" },
        { k: "agent_name", l: "Listing Agent", t: "text" },
        { k: "amenities", l: "Amenities (comma-separated)", t: "text" },
      ].map(({ k, l, t }) => element("div", { key: k },
        element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, l),
        element("input", { type: t, value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), className: "w-full px-3 py-2 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }))),
      element("div", { className: "grid grid-cols-2 sm:grid-cols-4 gap-2" },
        [
          { k: "beds", l: "Beds" }, { k: "baths", l: "Baths" }, { k: "sqft", l: "Sq Ft" }, { k: "year_built", l: "Year" }
        ].map(({ k, l }) => element("div", { key: k },
          element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, l),
          element("input", { type: "number", value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), className: "w-full px-3 py-2 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })))),
      element("div", { className: "grid grid-cols-1 sm:grid-cols-3 gap-2" },
        element("div", null,
          element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Type"),
          element("select", { value: form.type, onChange: (e) => setForm({ ...form, type: e.target.value }), className: "w-full px-3 py-2 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } },
            typeOptions.map((t) => element("option", { key: t, value: t }, t)))),
        element("div", null,
          element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Classification"),
          element("select", {
            disabled: !havenSupportsClassification(form.type),
            value: havenSupportsClassification(form.type) ? form.classification : "",
            onChange: (e) => setForm({ ...form, classification: e.target.value }),
            className: "w-full px-3 py-2 rounded text-sm border",
            style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }
          },
            element("option", { value: "" }, havenSupportsClassification(form.type) ? "Unclassified (Pending Review)" : "Not Applicable"),
            HAVEN_CLASSIFICATIONS.map((c) => element("option", { key: c, value: c }, c)))),
        element("div", null,
          element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Status"),
          element("select", { value: form.status, onChange: (e) => setForm({ ...form, status: e.target.value }), className: "w-full px-3 py-2 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } },
            ["Available", "Reserved", "Sold"].map((s) => element("option", { key: s, value: s }, s))))),
      agents && agents.length > 0 && element("div", null,
        element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Assigned Agent Account"),
        element("select", {
          value: form.agent_id || "",
          onChange: (e) => {
            const ag = agents.find((a) => a.id === e.target.value);
            setForm({ ...form, agent_id: e.target.value, agent_name: ag ? ag.full_name : form.agent_name });
          },
          className: "w-full px-3 py-2 rounded text-sm border",
          style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" }
        },
          element("option", { value: "" }, "Manual / Legacy Agent Name"),
          agents.map((a) => element("option", { key: a.id, value: a.id }, a.full_name)))),
      element("div", null,
        element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Description"),
        element("textarea", { rows: 3, value: form.description, onChange: (e) => setForm({ ...form, description: e.target.value }), className: "w-full px-3 py-2 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
      err && element("p", { className: "text-xs text-red-400" }, err),
      element("button", { type: "submit", disabled: saving, className: "w-full py-2.5 rounded text-sm font-semibold mt-1", style: { background: "#c9a96e", color: "#0a0a0a" } }, saving ? "Saving\u2026" : "Save Property")));
}

// ─── Customer Dashboard & Acquisition Flow ────────────────────────────────────
function canPayForReservation(reservation, revenues) {
  if (!reservation) return false;
  const active = reservation.status === "confirmed"
    || (reservation.status === "pending" && Date.parse(reservation.hold_expires_at) > Date.now());
  return active && !revenues.some((payment) =>
    payment.reservation_id === reservation.id && (payment.verified || payment.status !== "rejected"));
}

function CustomerFlow({ agentName, currentUser, rbacNotice, onDismissNotice, onLogout, onOpenPublic }) {
  const [tab, setTab] = useState("Browse & Acquire");
  const [properties, setProperties] = useState([]);
  const [classifications, setClassifications] = useState([]);
  const [agents, setAgents] = useState([]);
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [blueprintProp, setBlueprintProp] = useState(null);
  const [inquiries, setInquiries] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [revenues, setRevenues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState("");
  const [customerRequest] = useState(() => ({ version: 0 }));
  const [step, setStep] = useState("catalogue");
  const [selectedProperty, setSelectedProperty] = useState(null);
  const [activeInquiry, setActiveInquiry] = useState(null);
  const [reservationData, setReservationData] = useState({ clientName: currentUser?.name || "", clientEmail: currentUser?.email || "" });
  const [paymentFlow] = useState(() => ({ reservationId: null, version: 0 }));
  const [paymentData, setPaymentData] = useState({ dpPercent: "10", interestRate: "6.5", termYears: "20" });
  const [modeData, setModeData] = useState({ modeType: "Bank Transfer" });
  const [submittedRevenue, setSubmittedRevenue] = useState(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [classFilter, setClassFilter] = useState("All");
  const [selectedMsgInquiryId, setSelectedMsgInquiryId] = useState(null);

  async function loadCustomerData() {
    const version = ++customerRequest.version;
    setLoading(true); setLoadErr("");
    try {
      const [props, inqs, resvs, revs, clsRows, agRows] = await Promise.all([
        HAVEN_API.fetchProperties(),
        HAVEN_API.fetchInquiries(),
        HAVEN_API.fetchReservations(),
        HAVEN_API.fetchRevenues(),
        HAVEN_EXT_API.fetchClassifications().catch(() => []),
        HAVEN_EXT_API.listAgents().catch(() => []),
      ]);
      if (version !== customerRequest.version) return;
      setProperties(props);
      setInquiries(inqs);
      setReservations(resvs);
      setRevenues(revs);
      setClassifications(clsRows);
      setAgents(agRows);
      if (!selectedMsgInquiryId && inqs.length > 0) setSelectedMsgInquiryId(inqs[0].id);
    } catch (e) {
      if (version === customerRequest.version) setLoadErr(e?.message || "Failed to load data from Supabase.");
    } finally {
      if (version === customerRequest.version) setLoading(false);
    }
  }
  useEffect(() => {
    loadCustomerData();
    const u1 = HAVEN_API.subscribe('cust-props', 'properties', null, loadCustomerData);
    const u2 = HAVEN_API.subscribe('cust-resv', 'reservations', null, loadCustomerData);
    const u3 = HAVEN_API.subscribe('cust-revs', 'revenues', null, loadCustomerData);
    return () => { u1(); u2(); u3(); };
  }, []);

  function openPayment(reservation, property) {
    if (!canPayForReservation(reservation, revenues)) return;
    setSelectedProperty(property);
    paymentFlow.reservationId = reservation.id;
    paymentFlow.version++;
    setPaymentData({ dpPercent: "10", interestRate: "6.5", termYears: "20" });
    setModeData({ modeType: "Bank Transfer" });
    setSubmittedRevenue(null);
    setStep("payment");
    setTab("Browse & Acquire");
  }

  function backToReservations() {
    paymentFlow.reservationId = null;
    paymentFlow.version++;
    setStep("catalogue");
    setTab("Reservations & Payments");
  }

  const paymentVersion = paymentFlow.version;
  const paymentReservation = reservations.find((r) => r.id === paymentFlow.reservationId);
  const paymentUnavailable = (step === "payment" || step === "payment-mode")
    && !canPayForReservation(paymentReservation, revenues);
  const tabs = ["Browse & Acquire", "Agent Directory", "Messages", "Viewing Appointments", "Reservations & Payments"];
  const STEP_ORDER = ["catalogue", "communicate", "reserve", "payment", "payment-mode", "revenue"];
  const stepIdx = STEP_ORDER.indexOf(step);
  const filtered = properties.filter((p) => {
    const q = search.toLowerCase();
    const matchClass = classFilter === "All"
      || (classFilter === "Unclassified" ? !p.classification : p.classification === classFilter);
    return (p.title.toLowerCase().includes(q) || p.address.toLowerCase().includes(q))
      && (typeFilter === "All" || p.type === typeFilter)
      && matchClass;
  });
  const selectedMsgInquiry = inquiries.find((i) => i.id === selectedMsgInquiryId) || inquiries[0] || null;

  return element("div", { className: "min-h-screen flex flex-col", style: { background: "#0a0a0a" } },
    element("header", { className: "flex items-center justify-between px-6 py-4 border-b sticky top-0 z-20", style: { background: "#111111", borderColor: "#2a2418" } },
      element(BrandMark, { subtitle: "Client Portal" }),
      element("nav", { className: "hidden lg:flex items-center gap-5 text-xs" },
        tabs.map((t) => element("button", { type: "button", key: t, onClick: () => setTab(t), style: { color: tab === t ? "#c9a96e" : "#7a6e58", fontWeight: tab === t ? 600 : 400 } }, t))),
      element("div", { className: "flex items-center gap-3" },
        element("button", { type: "button", onClick: onOpenPublic, className: "text-xs px-3 py-1.5 rounded border", style: { borderColor: "#2a2418", color: "#a09080" } }, "Public Site"),
        element("button", { type: "button", onClick: onLogout, className: "text-xs px-3 py-1.5 rounded border", style: { borderColor: "#2a2418", color: "#c9a96e" } }, `Sign Out (${agentName.split(" ")[0]})`))),
    element("div", { className: "flex lg:hidden gap-2 px-6 pt-4 overflow-x-auto" },
      tabs.map((t) => element("button", { type: "button", key: t, onClick: () => setTab(t), className: "px-3 py-1.5 rounded text-xs font-medium border flex-shrink-0", style: { borderColor: tab === t ? "#c9a96e" : "#2a2418", background: tab === t ? "#c9a96e" : "#111111", color: tab === t ? "#0a0a0a" : "#7a6e58" } }, t))),

    element("main", { className: "flex-1 p-6 max-w-5xl mx-auto w-full" },
      rbacNotice && element("div", { className: "mb-5 px-4 py-3 rounded-lg border flex items-center justify-between gap-3 text-xs", style: { background: "#1a0a0a", borderColor: "#3a1515", color: "#f87171" } },
        element("span", null, rbacNotice),
        element("button", { type: "button", onClick: onDismissNotice }, "\u2715")),
      loadErr && element("div", { className: "mb-5 px-4 py-3 rounded-lg border text-xs", style: { background: "#2a1215", borderColor: "#63292d", color: "#f87171" } }, loadErr),

      tab === "Browse & Acquire" && element(fragment, null,
        element("div", { className: "h-1 rounded mb-6 overflow-hidden", style: { background: "#1a1a1a" } },
          element("div", { className: "h-full transition-all duration-500", style: { background: "#c9a96e", width: `${((stepIdx + 1) / STEP_ORDER.length) * 100}%` } })),

        step === "catalogue" && element("div", null,
          element(StepHeader, { step: 1, total: 6, title: "Browse Catalogue", sub: "Select an available residence to begin inquiry or reservation" }),
          element("div", { className: "flex gap-3 mb-5 flex-wrap" },
            element("input", { placeholder: "Search properties\u2026", value: search, onChange: (e) => setSearch(e.target.value), className: "flex-1 min-w-48 px-4 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } }),
            havenTypeFilterOptions(properties).map((t) => element("button", { type: "button", key: t, onClick: () => setTypeFilter(t), className: "px-3 py-2 rounded text-xs font-medium border", style: { borderColor: typeFilter === t ? "#c9a96e" : "#2a2418", background: typeFilter === t ? "#c9a96e" : "#111111", color: typeFilter === t ? "#0a0a0a" : "#7a6e58" } }, t)),
            element("select", { value: classFilter, "aria-label": "Filter by property class", onChange: (e) => setClassFilter(e.target.value), className: "px-3 py-2 rounded text-xs border outline-none", style: { borderColor: "#2a2418", background: "#111111", color: "#f0e6c8" } },
              ["All", "1st Class", "2nd Class", "3rd Class", "Unclassified"].map((c) => element("option", { key: c, value: c }, c === "All" ? "All Classes" : c)))),
          loading ? element("p", { className: "text-sm py-12 text-center", style: { color: "#7a6e58" } }, "Loading available properties\u2026")
          : filtered.length === 0 ? element("p", { className: "text-sm py-12 text-center", style: { color: "#7a6e58" } }, "No properties found.")
          : element("div", { className: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" },
            filtered.map((p) => element("div", { key: p.id, className: "rounded-lg border overflow-hidden flex flex-col", style: { background: "#111111", borderColor: "#2a2418" } },
              element("div", { className: "relative", style: { height: 180, background: "#1a1a1a" } },
                element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-80" }),
                element("div", { className: "absolute top-3 left-3 flex items-center gap-1.5" },
                  element(ClassificationBadge, { property: p, descriptions: classifications })),
                element("div", { className: "absolute top-3 right-3" }, element(StatusBadge, { status: p.status }))),
              element("div", { className: "p-4 flex-1 flex flex-col" },
                element("p", { className: "font-semibold text-sm", style: { color: "#f0e6c8" } }, p.title),
                element("p", { className: "text-xs truncate mt-0.5 mb-2", style: { color: "#7a6e58" } }, p.address),
                element("p", { className: "text-base font-semibold mb-3", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
                element("div", { className: "mt-auto flex gap-2" },
                  element("button", { type: "button", onClick: () => setBlueprintProp(p), className: "px-3 py-2 rounded text-xs border", style: { borderColor: "#2a2418", color: "#c9a96e" } }, "Blueprint"),
                  element("button", {
                    type: "button",
                    disabled: p.status !== "Available",
                    onClick: () => { setSelectedProperty(p); setActiveInquiry(null); setStep("communicate"); },
                    className: "flex-1 py-2 rounded text-xs font-semibold",
                    style: { background: p.status === "Available" ? "#c9a96e" : "#1e1e1e", color: p.status === "Available" ? "#0a0a0a" : "#7a6e58", cursor: p.status === "Available" ? "pointer" : "not-allowed" }
                  }, p.status === "Available" ? "Inquire & Reserve \u2192" : `Currently ${p.status}`))))))),

        step === "communicate" && selectedProperty && element("div", null,
          element(StepHeader, { step: 2, total: 6, title: "Communicate with Agent", sub: `Direct inquiry & live messaging for ${selectedProperty.title}` }),
          element("button", { type: "button", onClick: () => setStep("catalogue"), className: "text-xs mb-5", style: { color: "#7a6e58" } }, "\u2190 Back to catalogue"),
          element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
            element(PropertySummaryCard, { p: selectedProperty, showPrice: true }),
            element("div", { className: "flex flex-col gap-4" },
              activeInquiry ? element(fragment, null,
                element(MessagingPanel, { inquiry: activeInquiry, currentUser }),
                element("button", { type: "button", onClick: () => setStep("reserve"), className: "w-full py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Proceed to 48-Hour Reservation \u2192"))
              : element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
                element(InquiryForm, {
                  agentName: selectedAgent?.full_name || selectedProperty.agent,
                  agentId: selectedAgent?.id || selectedProperty.agentId || null,
                  agents,
                  propertyId: selectedProperty.id, propertyTitle: selectedProperty.title,
                  defaultName: currentUser?.name || "", defaultEmail: currentUser?.email || "",
                  onSend: (created) => { setActiveInquiry(created); setInquiries((prev) => [created, ...prev]); }
                }))))),

        step === "reserve" && selectedProperty && element("div", null,
          element(StepHeader, { step: 3, total: 6, title: "Reserve Property", sub: "Submit a 48-hour hold request for agent approval" }),
          element("button", { type: "button", onClick: () => setStep("communicate"), className: "text-xs mb-5", style: { color: "#7a6e58" } }, "\u2190 Back"),
          element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
            element(PropertySummaryCard, { p: selectedProperty, showPrice: true }),
            element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
              element("div", { className: "p-3 rounded mb-4 text-xs leading-relaxed", style: { background: "#1a1500", border: "1px solid #2a2418", color: "#a08050" } }, "Submitting places a 48-hour hold on this residence pending agent approval and down payment verification."),
              element(ReservationForm, {
                property: selectedProperty, data: reservationData, onChange: setReservationData,
                onSubmit: (created) => {
                  setReservations((prev) => [created, ...prev.filter((r) => r.id !== created.id)]);
                  openPayment(created, selectedProperty);
                  loadCustomerData();
                }
              })))),

        paymentUnavailable && element("div", { className: "flex flex-col items-start gap-3" },
          element("p", { role: "alert", style: { color: "#f87171" } }, "This reservation is no longer available for payment."),
          element("button", { type: "button", onClick: backToReservations, className: "text-xs underline", style: { color: "#c9a96e" } }, "Back to Reservations & Payments")),

        step === "payment" && selectedProperty && !paymentUnavailable && element("div", null,
          element(StepHeader, { step: 4, total: 6, title: "Down Payment & Mortgage", sub: "Configure down payment percentage and loan terms" }),
          element("button", { type: "button", onClick: backToReservations, className: "text-xs mb-5", style: { color: "#7a6e58" } }, "\u2190 Back to Reservations & Payments"),
          element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
            element(PropertySummaryCard, { p: selectedProperty, showPrice: true }),
            element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
              element(DownPaymentForm, { property: selectedProperty, data: paymentData, onChange: setPaymentData, onSubmit: () => setStep("payment-mode") })))),

        step === "payment-mode" && selectedProperty && !paymentUnavailable && element("div", null,
          element(StepHeader, { step: 5, total: 6, title: "Mode of Payment", sub: "Submit your payment reference for agent verification" }),
          element("button", { type: "button", onClick: () => setStep("payment"), className: "text-xs mb-5", style: { color: "#7a6e58" } }, "\u2190 Back"),
          element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5" },
            element(PaymentSummaryCard, { p: selectedProperty, paymentData }),
            element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
              element(ModeOfPaymentForm, {
                property: selectedProperty, paymentData, reservation: paymentReservation, data: modeData, onChange: setModeData,
                canSubmit: () => canPayForReservation(paymentReservation, revenues),
                onSubmit: (createdRev) => {
                  setRevenues((prev) => [createdRev, ...prev.filter((r) => r.id !== createdRev.id)]);
                  if (paymentVersion === paymentFlow.version) {
                    setSubmittedRevenue(createdRev);
                    setStep("revenue");
                  }
                  loadCustomerData();
                }
              })))),

        step === "revenue" && selectedProperty && element(RevenueComputation, {
          property: selectedProperty, paymentData, modeData, submittedRevenue,
          onReset: () => {
            setStep("catalogue");
            setSelectedProperty(null);
            paymentFlow.reservationId = null;
            setSubmittedRevenue(null);
            setReservationData({ clientName: currentUser?.name || "", clientEmail: currentUser?.email || "" });
          }
        })),

      tab === "Agent Directory" && element("div", null,
        element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Agent Directory"),
        element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Choose an assigned HAVEN agent for your inquiry or private viewing"),
        element(HavenAgentDirectory, {
          agents,
          selectedAgentId: selectedAgent?.id || null,
          onSelectAgent: (ag) => { setSelectedAgent(ag); setTab("Viewing Appointments"); },
        })),

      tab === "Messages" && element("div", null,
        element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "My Inquiries & Messages"),
        element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Real-time messaging with your listing agents"),
        inquiries.length === 0 ? element("div", { className: "p-10 rounded-lg border text-center text-sm", style: { background: "#111111", borderColor: "#2a2418", color: "#7a6e58" } }, "You haven't sent any inquiries yet. Start from Browse & Acquire.")
        : element("div", { className: "grid grid-cols-1 md:grid-cols-3 gap-5" },
          element("div", { className: "flex flex-col gap-2" }, inquiries.map((inq) => element("button", { type: "button", key: inq.id, onClick: () => setSelectedMsgInquiryId(inq.id), className: "p-3 rounded-lg border text-left", style: { background: selectedMsgInquiry?.id === inq.id ? "#1a1a1a" : "#111111", borderColor: selectedMsgInquiry?.id === inq.id ? "#c9a96e" : "#2a2418" } },
            element("div", { className: "flex items-center justify-between gap-2 mb-1" },
              element("p", { className: "text-sm font-semibold truncate", style: { color: "#f0e6c8" } }, inq.property_title),
              element(StatusBadge, { status: inq.status || "pending" })),
            element("p", { className: "text-xs", style: { color: "#7a6e58" } }, `Agent: ${inq.agent_name}`)))),
          element("div", { className: "md:col-span-2" }, selectedMsgInquiry && element(MessagingPanel, { inquiry: selectedMsgInquiry, currentUser })))),

      tab === "Viewing Appointments" && element(CustomerViewingsTab, {
        properties, agents, selectedAgent, currentUser
      }),

      tab === "Reservations & Payments" && element("div", null,
        element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Reservations & Transaction History"),
        element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Track 48-hour holds, verification status, and download payment acknowledgments"),
        element("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-6" },
          element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
            element("p", { className: "text-xs uppercase tracking-widest mb-4", style: { color: "#c9a96e" } }, `My Reservations (${reservations.length})`),
            reservations.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "No reservations yet.")
            : element("div", { className: "flex flex-col gap-3" }, reservations.map((r) => {
              const property = properties.find((p) => p.id === r.property_id);
              return element("div", { key: r.id, className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
                element("div", { className: "flex items-center justify-between gap-2 mb-1" },
                  element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, r.property_title),
                  element(StatusBadge, { status: r.status })),
                element("p", { className: "text-xs", style: { color: "#7a6e58" } }, `Viewing Date: ${r.viewing_date} \u00B7 Agent: ${r.agent_name}`),
                r.status === "pending" && element("div", { className: "flex items-center justify-between mt-2" },
                  element("span", { className: "text-xs", style: { color: "#c9a96e" } }, timeRemaining(r.hold_expires_at)),
                  element("button", { type: "button", onClick: async () => { await HAVEN_API.updateReservationStatus(r.id, "cancelled"); loadCustomerData(); }, className: "text-xs underline", style: { color: "#f87171" } }, "Cancel Hold")),
                property && canPayForReservation(r, revenues) && element("button", { type: "button", onClick: () => openPayment(r, property), className: "mt-3 px-3 py-2 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Continue Payment"));
            }))),
          element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
            element("p", { className: "text-xs uppercase tracking-widest mb-4", style: { color: "#c9a96e" } }, `My Payments (${revenues.length})`),
            revenues.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "No payment submissions yet.")
            : element("div", { className: "flex flex-col gap-3" }, revenues.map((tx) => element("div", { key: tx.id, className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
              element("div", { className: "flex items-center justify-between gap-2 mb-1" },
                element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, tx.property_title),
                element(StatusBadge, { status: tx.verified ? "verified" : (tx.status || "pending") })),
              element("p", { className: "text-xs mb-2", style: { color: "#7a6e58" } }, `${tx.mode_type} \u00B7 Ref: ${tx.ref_no} \u00B7 DP: ${fmtPeso(tx.down_payment)}`),
              element("button", { type: "button", onClick: () => downloadPaymentReceipt(tx), className: "text-xs px-3 py-1.5 rounded border", style: { borderColor: "#2a2418", color: "#c9a96e" } }, "Download Payment Acknowledgment")))))))),
    blueprintProp && element(BlueprintViewerModal, { property: blueprintProp, onClose: () => setBlueprintProp(null) }));
}

function CustomerViewingsTab({ properties, agents, selectedAgent, currentUser }) {
  const [propId, setPropId] = useState(() => (properties[0] && String(properties[0].id)) || "");
  const [agentId, setAgentId] = useState(() => selectedAgent?.id || (agents && agents[0] && agents[0].id) || "");
  const [slots, setSlots] = useState([]);
  const [dateTime, setDateTime] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");
  const [notifyNote, setNotifyNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [ratingAppt, setRatingAppt] = useState(null);
  const [reschedAppt, setReschedAppt] = useState(null);
  const [reschedTime, setReschedTime] = useState("");
  const [reschedReason, setReschedReason] = useState("");
  const [viewingData, setViewingData] = useState({ status: "loading" });
  const [viewingRequest] = useState(() => ({ version: 0 }));

  async function loadViewings() {
    const version = ++viewingRequest.version;
    setViewingData({ status: "loading" });
    try {
      const viewings = await HAVEN_API.fetchViewings();
      const [myReviews, notificationLogs] = await Promise.all([
        HAVEN_EXT_API.fetchMyReviews().catch(() => []),
        HAVEN_EXT_API.fetchNotificationLogs(viewings.map((v) => v.id)).catch(() => []),
      ]);
      if (version === viewingRequest.version) setViewingData({ status: "ready", viewings, myReviews, notificationLogs });
    } catch {
      if (version === viewingRequest.version) setViewingData({ status: "error" });
    }
  }

  useEffect(() => {
    loadViewings();
    const unsubscribe = HAVEN_API.subscribe('cust-viewings', 'viewing_appointments', null, loadViewings);
    return () => { unsubscribe(); viewingRequest.version++; };
  }, []);

  useEffect(() => {
    if (selectedAgent?.id) setAgentId(selectedAgent.id);
  }, [selectedAgent?.id]);

  useEffect(() => {
    if (!agentId) { setSlots([]); return; }
    HAVEN_EXT_API.fetchAgentAvailability(agentId).then((rows) => {
      const now = Date.now();
      setSlots((rows || []).filter((s) => s.is_available && new Date(s.slot_start).getTime() > now));
    });
  }, [agentId]);

  async function handleBook(e) {
    e.preventDefault(); setErr(""); setNotifyNote("");
    const prop = properties.find((p) => String(p.id) === String(propId)) || properties[0];
    const ag = (agents || []).find((a) => a.id === agentId) || null;
    const iso = havenManilaInputToIso(dateTime);
    if (!prop || !iso || !phone.trim()) { setErr("Please choose a property, future date/time (Asia/Manila), and phone number."); return; }
    if (new Date(iso) <= new Date()) { setErr("Appointments cannot be scheduled in the past (Asia/Manila)."); return; }
    setSaving(true);
    try {
      const created = await HAVEN_API.createViewing({
        property_id: prop.id,
        property_title: prop.title,
        agent_id: ag?.id || prop.agentId || null,
        agent_name: ag?.full_name || prop.agent,
        client_name: currentUser?.name || "Client",
        client_email: currentUser?.email || "",
        client_phone: phone.trim(),
        scheduled_at: iso,
        notes: notes.trim()
      });
      setDateTime(""); setNotes("");
      const nRes = await HAVEN_EXT_API.triggerNotification(created.id, 'booking_acknowledgement');
      setNotifyNote(`Booking saved. Notification — Email: ${nRes?.email?.status || 'unavailable'}, SMS: ${nRes?.sms?.status || 'unavailable'}`);
      await loadViewings();
    } catch (ex) { setErr(ex.message || "Could not schedule viewing."); }
    finally { setSaving(false); }
  }

  async function handleRescheduleSubmit(e) {
    e.preventDefault();
    if (!reschedAppt) return;
    const iso = havenManilaInputToIso(reschedTime);
    if (!iso || new Date(iso) <= new Date()) {
      setErr("Requested reschedule time must be in the future (Asia/Manila).");
      return;
    }
    setSaving(true); setErr("");
    try {
      await HAVEN_EXT_API.requestReschedule(reschedAppt.id, iso, reschedReason);
      await HAVEN_EXT_API.triggerNotification(reschedAppt.id, 'reschedule_requested');
      setReschedAppt(null); setReschedTime(""); setReschedReason("");
      await loadViewings();
    } catch (ex) { setErr(ex.message || "Could not request reschedule."); }
    finally { setSaving(false); }
  }

  const { status: viewingStatus, viewings = [], myReviews = [], notificationLogs = [] } = viewingData;
  return element("div", null,
    element("h2", { className: "text-2xl mb-1", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Viewing Appointments"),
    element("p", { className: "text-sm mb-6", style: { color: "#7a6e58" } }, "Schedule private property tours in Asia/Manila time, track notifications, and rate completed viewings"),
    notifyNote && element("div", { className: "mb-4 p-3 rounded border text-xs", style: { background: "#141414", borderColor: "#5c4b2c", color: "#c9a96e" } }, notifyNote),
    element("div", { className: "grid grid-cols-1 lg:grid-cols-2 gap-6" },
      element("form", { onSubmit: handleBook, className: "rounded-lg border p-5 flex flex-col gap-3", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs uppercase tracking-widest mb-1", style: { color: "#c9a96e" } }, "Schedule Private Viewing (Asia/Manila)"),
        element("select", { value: propId || (properties[0] && String(properties[0].id)) || "", onChange: (e) => setPropId(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } },
          properties.map((p) => element("option", { key: p.id, value: String(p.id) }, `${p.title} (${p.status})`))),
        agents && agents.length > 0 && element("select", { value: agentId, "aria-label": "Select Agent", onChange: (e) => setAgentId(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } },
          agents.map((a) => element("option", { key: a.id, value: a.id }, `${a.full_name}${Number(a.review_count) > 0 ? ` (\u2605 ${Number(a.avg_rating).toFixed(1)})` : ''}`))),
        slots.length > 0 && element("div", null,
          element("p", { className: "text-xs mb-1.5", style: { color: "#7a6e58" } }, "Available Agent Windows (click to select):"),
          element("div", { className: "flex flex-wrap gap-1.5" },
            slots.map((s) => {
              const localVal = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(s.slot_start)).replace(' ', 'T');
              return element("button", { key: s.id, type: "button", onClick: () => setDateTime(localVal), className: "px-2.5 py-1 rounded text-xs border", style: { borderColor: dateTime === localVal ? "#c9a96e" : "#2a2418", background: dateTime === localVal ? "#2a1f0a" : "#1a1a1a", color: "#f0e6c8" } }, havenFormatManila(s.slot_start));
            }))),
        element("input", { type: "datetime-local", min: havenManilaNowInputMin(), value: dateTime, onChange: (e) => setDateTime(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8", colorScheme: "dark" } }),
        element("input", { type: "tel", placeholder: "Contact Phone (+63 917 555 0140)", value: phone, onChange: (e) => setPhone(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }),
        element("textarea", { rows: 2, placeholder: "Preferences or questions for the agent\u2026", value: notes, onChange: (e) => setNotes(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border resize-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }),
        err && element("p", { className: "text-xs text-red-400" }, err),
        element("button", { type: "submit", disabled: saving, className: "w-full py-2.5 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, saving ? "Scheduling\u2026" : "Request Viewing Appointment")),
      element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs uppercase tracking-widest mb-4", style: { color: "#c9a96e" } }, viewingStatus === "ready" ? `My Appointments (${viewings.length})` : "My Appointments"),
        viewingStatus === "loading" ? element("p", { role: "status", className: "text-xs", style: { color: "#a09080" } }, "Loading appointments\u2026")
        : viewingStatus === "error" ? element("div", { className: "flex flex-col items-start gap-2" },
          element("p", { role: "alert", className: "text-xs", style: { color: "#f87171" } }, "Could not load your appointments."),
          element("button", { type: "button", onClick: loadViewings, className: "text-xs underline", style: { color: "#c9a96e" } }, "Retry"))
        : viewings.length === 0 ? element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "No appointments scheduled yet.")
        : element("div", { className: "flex flex-col gap-3" }, viewings.map((v) => {
            const existingReview = (myReviews || []).find((r) => r.appointment_id === v.id);
            const logs = (notificationLogs || []).filter((l) => l.appointment_id === v.id);
            return element("div", { key: v.id, className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
              element("div", { className: "flex items-center justify-between gap-2 mb-1" },
                element("p", { className: "text-sm font-semibold", style: { color: "#f0e6c8" } }, v.property_title),
                element(StatusBadge, { status: v.status })),
              element("p", { className: "text-xs", style: { color: "#7a6e58" } }, `${havenFormatManila(v.scheduled_at)} \u00B7 Agent: ${v.agent_name}`),
              v.reschedule_requested_at && element("p", { className: "text-xs mt-1", style: { color: "#fbbf24" } }, `Reschedule requested: ${havenFormatManila(v.reschedule_requested_at)}`),
              logs.length > 0 && element("p", { className: "text-xs mt-1", style: { color: "#a09080" } },
                `Notifications: ${logs.slice(0, 2).map((l) => `${l.channel.toUpperCase()} ${l.status}`).join(' \u00B7 ')}`),
              element("div", { className: "flex flex-wrap gap-3 mt-2" },
                (v.status === "scheduled" || v.status === "confirmed") && element(fragment, null,
                  element("button", { type: "button", onClick: () => { setReschedAppt(v); setReschedTime(""); setReschedReason(""); }, className: "text-xs underline", style: { color: "#c9a96e" } }, "Request Reschedule"),
                  element("button", { type: "button", onClick: async () => { await HAVEN_API.updateViewingStatus(v.id, "cancelled"); await HAVEN_EXT_API.triggerNotification(v.id, 'cancellation'); loadViewings(); }, className: "text-xs underline", style: { color: "#f87171" } }, "Cancel Appointment")),
                v.status === "completed" && v.agent_id && !existingReview && element("button", { type: "button", onClick: () => setRatingAppt(v), className: "px-2.5 py-1 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Rate Agent"),
                existingReview && element("span", { className: "text-xs", style: { color: "#6fcf97" } }, `Rated \u2605 ${existingReview.rating}/5`)));
          })))),
    reschedAppt && element("div", { className: "fixed inset-0 z-50 flex items-center justify-center p-4", style: { background: "rgba(0,0,0,0.8)" }, onClick: (e) => e.target === e.currentTarget && setReschedAppt(null) },
      element("form", { onSubmit: handleRescheduleSubmit, className: "w-full max-w-md rounded-xl border p-6 flex flex-col gap-3", style: { background: "#111111", borderColor: "#2a2418" } },
        element("h3", { className: "text-lg", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, "Request Reschedule (Asia/Manila)"),
        element("input", { type: "datetime-local", min: havenManilaNowInputMin(), value: reschedTime, onChange: (e) => setReschedTime(e.target.value), className: "w-full px-3 py-2 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8", colorScheme: "dark" } }),
        element("input", { type: "text", placeholder: "Reason (optional)", value: reschedReason, onChange: (e) => setReschedReason(e.target.value), className: "w-full px-3 py-2 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }),
        element("div", { className: "flex gap-2 justify-end" },
          element("button", { type: "button", onClick: () => setReschedAppt(null), className: "px-3 py-2 rounded text-xs border", style: { borderColor: "#2a2418", color: "#7a6e58" } }, "Cancel"),
          element("button", { type: "submit", disabled: saving, className: "px-4 py-2 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Submit Request")))),
    ratingAppt && element(AgentRatingModal, { appointment: ratingAppt, onClose: () => setRatingAppt(null), onSubmitted: () => { setRatingAppt(null); loadViewings(); } }));
}

// ─── Flow Sub-components ──────────────────────────────────────────────────────
function StepHeader({ step, total, title, sub }) {
  return element("div", { className: "mb-6" },
    element("p", { className: "text-xs tracking-widest uppercase mb-1", style: { color: "#c9a96e" } }, `Step ${step} of ${total}`),
    element("h2", { style: { fontFamily: "'DM Serif Display', serif", color: "#f0e6c8", fontSize: 24, fontWeight: 300 } }, title),
    element("p", { className: "text-sm mt-0.5", style: { color: "#7a6e58" } }, sub));
}

function InquiryForm({ agentName, agentId, agents, propertyId, propertyTitle, defaultName, defaultEmail, onSend }) {
  const [selectedAgentId, setSelectedAgentId] = useState(agentId || "");
  const [form, setForm] = useState({ name: defaultName || "", email: defaultEmail || "", phone: "", message: `I am interested in ${propertyTitle}. Could we schedule a viewing?` });
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const chosenAgent = (agents || []).find((a) => a.id === selectedAgentId);
  const effectiveAgentName = chosenAgent ? chosenAgent.full_name : agentName;
  async function handleSend(e) {
    e.preventDefault(); setErr("");
    if (!form.name.trim() || !isValidEmail(form.email) || !form.phone.trim() || !form.message.trim()) {
      setErr("Please enter your name, a valid email, phone number, and message."); return;
    }
    setLoading(true);
    try {
      const created = await HAVEN_API.createInquiry({
        property_id: propertyId,
        property_title: propertyTitle,
        agent_id: chosenAgent?.id || agentId || null,
        agent_name: effectiveAgentName,
        name: form.name.trim(), email: form.email.trim(), phone: form.phone.trim(), message: form.message.trim()
      });
      onSend(created);
    } catch (error) { setErr((error && error.message) || "Failed to send inquiry."); }
    finally { setLoading(false); }
  }
  return element("form", { onSubmit: handleSend, className: "flex flex-col gap-3" },
    element("p", { className: "text-xs tracking-widest uppercase mb-1", style: { color: "#c9a96e" } }, `Send Inquiry to ${effectiveAgentName}`),
    agents && agents.length > 0 && element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Preferred Agent"),
      element("select", { value: selectedAgentId, onChange: (e) => setSelectedAgentId(e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } },
        element("option", { value: "" }, `Default (${agentName})`),
        agents.map((a) => element("option", { key: a.id, value: a.id }, a.full_name)))),
    [
      { label: "Your Name", key: "name", type: "text", ph: "Maria Santos" },
      { label: "Email", key: "email", type: "email", ph: "maria@email.com" },
      { label: "Phone", key: "phone", type: "tel", ph: "+63 917 555 0140" },
    ].map(({ label, key, type, ph }) => element("div", { key },
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, label),
      element("input", { type, placeholder: ph, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }))),
    element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Message"),
      element("textarea", { rows: 3, value: form.message, onChange: (e) => setForm({ ...form, message: e.target.value }), className: "w-full px-3 py-2.5 rounded text-sm border outline-none resize-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
    err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
    element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, loading ? "Sending\u2026" : "Send Inquiry"));
}

function PropertySummaryCard({ p, showPrice }) {
  return element("div", { className: "rounded-lg border overflow-hidden", style: { background: "#111111", borderColor: "#2a2418" } },
    element("div", { style: { height: 160, background: "#1a1a1a" } },
      element("img", { src: p.img, alt: p.title, className: "w-full h-full object-cover opacity-80" })),
    element("div", { className: "p-4" },
      element("p", { className: "font-semibold text-sm mb-0.5", style: { color: "#f0e6c8" } }, p.title),
      element("p", { className: "text-xs mb-3", style: { color: "#7a6e58" } }, p.address),
      showPrice && element("p", { className: "text-xl font-semibold mb-2", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, p.price),
      element("div", { className: "flex gap-4 text-xs", style: { color: "#5a5248" } },
        element("span", null, `${p.beds} Beds`),
        element("span", null, `${p.baths} Baths`),
        element("span", null, `${Number(p.sqft || 0).toLocaleString()} ft\u00B2`)),
      element("div", { className: "mt-3 pt-3 border-t flex items-center gap-2", style: { borderColor: "#2a2418" } },
        element("div", null,
          element("p", { className: "text-xs font-medium", style: { color: "#f0e6c8" } }, p.agent),
          element("p", { className: "text-xs", style: { color: "#7a6e58" } }, "Listing Agent")))));
}

function ReservationForm({ property, data, onChange, onSubmit }) {
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  async function handleSubmit(e) {
    e.preventDefault(); setErr("");
    if (!String(data.clientName || "").trim() || !isValidEmail(data.clientEmail) || !String(data.clientPhone || "").trim() || !data.viewingDate) {
      setErr("Please fill in client name, a valid email, phone number, and preferred viewing date."); return;
    }
    setLoading(true);
    try {
      const created = await HAVEN_API.createReservation({
        property_id: property.id, property_title: property.title, agent_name: property.agent,
        client_name: data.clientName.trim(), client_email: data.clientEmail.trim(),
        client_phone: data.clientPhone.trim(), viewing_date: data.viewingDate, notes: (data.notes || "").trim()
      });
      onSubmit(created);
    } catch (error) { setErr((error && error.message) || "Could not create reservation."); }
    finally { setLoading(false); }
  }
  const set = (k, v) => onChange({ ...data, [k]: v });
  return element("form", { onSubmit: handleSubmit, className: "flex flex-col gap-3" },
    [
      { label: "Client Full Name", key: "clientName", type: "text", ph: "Juan dela Cruz" },
      { label: "Client Email", key: "clientEmail", type: "email", ph: "jdelacruz@gmail.com" },
      { label: "Client Phone", key: "clientPhone", type: "tel", ph: "+63 917 555 0282" },
    ].map(({ label, key, type, ph }) => element("div", { key },
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, label),
      element("input", { type, placeholder: ph, value: data[key] || "", onChange: (e) => set(key, e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }))),
    element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Preferred Viewing Date"),
      element("input", { type: "date", value: data.viewingDate || "", onChange: (e) => set("viewingDate", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8", colorScheme: "dark" } })),
    element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Notes"),
      element("textarea", { rows: 2, placeholder: "Any notes for the agent\u2026", value: data.notes || "", onChange: (e) => set("notes", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none resize-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
    err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
    element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, loading ? "Saving Hold\u2026" : "Submit 48-Hour Reservation \u2192"));
}

function DownPaymentForm({ property, data, onChange, onSubmit }) {
  const set = (k, v) => onChange({ ...data, [k]: v });
  const m = computeMortgage(property.priceRaw, data.dpPercent, data.interestRate, data.termYears);
  return element("form", { onSubmit: (e) => { e.preventDefault(); onSubmit(); }, className: "flex flex-col gap-4" },
    element("div", { className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
      element("p", { className: "text-xs mb-1", style: { color: "#7a6e58" } }, "Property Price"),
      element("p", { className: "text-lg font-semibold", style: { fontFamily: "'DM Serif Display', serif", color: "#c9a96e" } }, property.price)),
    element("div", { className: "grid grid-cols-3 gap-2" }, [10, 15, 20].map((p) => element("button", { type: "button", key: p, onClick: () => set("dpPercent", String(p)), className: "py-3 rounded border text-sm font-semibold", style: { borderColor: Math.round(m.dpPct * 100) === p ? "#c9a96e" : "#2a2418", background: Math.round(m.dpPct * 100) === p ? "#2a1f0a" : "#1a1a1a", color: Math.round(m.dpPct * 100) === p ? "#c9a96e" : "#7a6e58" } }, `${p}%`))),
    element("div", { className: "grid grid-cols-2 gap-3" },
      element("div", { className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#c9a96e50" } },
        element("p", { className: "text-xs mb-1", style: { color: "#7a6e58" } }, "Down Payment Due"),
        element("p", { className: "text-sm font-bold", style: { color: "#c9a96e" } }, fmtPeso(m.dp))),
      element("div", { className: "p-3 rounded border", style: { background: "#1a1a1a", borderColor: "#2a2418" } },
        element("p", { className: "text-xs mb-1", style: { color: "#7a6e58" } }, "Est. Monthly Amort."),
        element("p", { className: "text-sm font-bold", style: { color: "#f0e6c8" } }, fmtPeso(m.monthlyAmort)))),
    element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Interest Rate (% p.a.)"),
      element("input", { type: "number", min: "1", max: "25", step: "0.25", value: data.interestRate || "6.5", onChange: (e) => set("interestRate", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
    element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Loan Term (years)"),
      element("select", { value: data.termYears || "20", onChange: (e) => set("termYears", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } },
        [5, 10, 15, 20, 25, 30].map((y) => element("option", { key: y, value: String(y) }, `${y} years`)))),
    element("button", { type: "submit", className: "w-full py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Proceed to Mode of Payment \u2192"));
}

function PaymentSummaryCard({ p, paymentData }) {
  const m = computeMortgage(p.priceRaw, paymentData.dpPercent, paymentData.interestRate, paymentData.termYears);
  return element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
    element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Payment Summary"),
    element("p", { className: "font-semibold text-sm mb-1", style: { color: "#f0e6c8" } }, p.title),
    element("p", { className: "text-xs mb-4", style: { color: "#7a6e58" } }, p.address),
    [
      { label: "Property Price", value: p.price },
      { label: "Down Payment", value: fmtPeso(m.dp), highlight: true },
      { label: "Loan Principal", value: fmtPeso(m.loan) },
      { label: "Monthly Amortization", value: fmtPeso(m.monthlyAmort) },
      { label: "Total Contract Revenue", value: fmtPeso(m.totalRevenue), highlight: true },
    ].map(({ label, value, highlight }) => element("div", { key: label, className: "flex justify-between items-center py-2 border-b", style: { borderColor: "#1e1e1e" } },
      element("span", { className: "text-xs", style: { color: "#7a6e58" } }, label),
      element("span", { className: "text-xs font-semibold", style: { color: highlight ? "#c9a96e" : "#f0e6c8" } }, value))));
}

function ModeOfPaymentForm({ property, paymentData, reservation, data, onChange, canSubmit, onSubmit }) {
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const set = (k, v) => onChange({ ...data, [k]: v });
  const modes = ["Bank Transfer", "Cash", "Cheque", "Online (GCash/Maya)"];

  async function handleSubmit(e) {
    e.preventDefault(); setErr("");
    if (loading) return;
    if (!canSubmit()) {
      setErr("This reservation is no longer available for payment."); return;
    }
    if ((data.modeType === "Bank Transfer" || data.modeType === "Cheque") && (!String(data.bankName || "").trim() || !String(data.accountNo || "").trim() || !String(data.accountName || "").trim())) {
      setErr("Please enter Bank Name, Account Number, and Account Name."); return;
    }
    if (data.modeType === "Online (GCash/Maya)" && !String(data.ewalletNo || "").trim()) {
      setErr("Please enter your Mobile Number / E-wallet."); return;
    }
    if (!String(data.refNo || "").trim() || data.refNo.trim().length < 3) {
      setErr("Please enter a valid Reference / OR Number (at least 3 characters)."); return;
    }
    setLoading(true);
    try {
      const m = computeMortgage(property.priceRaw, paymentData.dpPercent, paymentData.interestRate, paymentData.termYears);
      const created = await HAVEN_API.createRevenue({
        property_id: property.id,
        reservation_id: reservation.id,
        property_title: property.title,
        client_name: reservation.client_name,
        mode_type: data.modeType,
        ref_no: data.refNo.trim(),
        down_payment: Number(m.dp.toFixed(2)),
        total_revenue: Number(m.totalRevenue.toFixed(2)),
        dp_percent: Number((m.dpPct * 100).toFixed(2)),
        interest_rate: Number((m.annualRate * 100).toFixed(2)),
        term_years: m.termYears,
        monthly_amort: Number(m.monthlyAmort.toFixed(2)),
        total_interest: Number(m.totalInterest.toFixed(2)),
      });
      onSubmit(created);
    } catch (error) { setErr((error && error.message) || "Failed to record payment in Supabase."); }
    finally { setLoading(false); }
  }

  return element("form", { onSubmit: handleSubmit, className: "flex flex-col gap-4" },
    element("div", { className: "grid grid-cols-2 gap-2" }, modes.map((m) => element("button", { type: "button", key: m, onClick: () => set("modeType", m), className: "py-3 px-3 rounded border text-xs font-medium text-left", style: { borderColor: data.modeType === m ? "#c9a96e" : "#2a2418", background: data.modeType === m ? "#2a1f0a" : "#1a1a1a", color: data.modeType === m ? "#c9a96e" : "#7a6e58" } }, m))),
    (data.modeType === "Bank Transfer" || data.modeType === "Cheque") && [
      { label: "Bank Name", key: "bankName", ph: "BDO / BPI / Metrobank" },
      { label: "Account Number", key: "accountNo", ph: "1234-5678-9012" },
      { label: "Account Name", key: "accountName", ph: "HAVEN REAL ESTATE GROUP" },
    ].map(({ label, key, ph }) => element("div", { key },
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, label),
      element("input", { type: "text", placeholder: ph, value: data[key] || "", onChange: (e) => set(key, e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } }))),
    data.modeType === "Online (GCash/Maya)" && element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Mobile Number / E-wallet"),
      element("input", { type: "text", placeholder: "+63 917 555 0000", value: data.ewalletNo || "", onChange: (e) => set("ewalletNo", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
    element("div", null,
      element("label", { className: "block text-xs mb-1", style: { color: "#7a6e58" } }, "Reference / OR Number"),
      element("input", { type: "text", placeholder: "REF-20261214-0001", value: data.refNo || "", onChange: (e) => set("refNo", e.target.value), className: "w-full px-3 py-2.5 rounded text-sm border outline-none", style: { borderColor: "#2a2418", background: "#1a1a1a", color: "#f0e6c8" } })),
    err && element("p", { className: "text-xs px-3 py-2 rounded", style: { color: "#f87171", background: "#1a0a0a", border: "1px solid #3a1515" } }, err),
    element("button", { type: "submit", disabled: loading, className: "w-full py-3 rounded text-sm font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, loading ? "Submitting Payment\u2026" : "Submit Payment for Verification \u2192"));
}

function RevenueComputation({ property, paymentData, modeData, submittedRevenue, onReset }) {
  const m = computeMortgage(property.priceRaw, paymentData.dpPercent, paymentData.interestRate, paymentData.termYears);
  const isVerified = submittedRevenue?.verified === true;
  const receiptObj = submittedRevenue || {
    property_title: property.title, client_name: "Client",
    mode_type: modeData.modeType, ref_no: modeData.refNo, down_payment: m.dp, total_revenue: m.totalRevenue,
    verified: false, status: "pending", created_at: new Date().toISOString()
  };

  return element("div", null,
    element(StepHeader, { step: 6, total: 6, title: "Payment Acknowledgment & Amortization", sub: "Provisional summary pending agent verification" }),
    element("div", { className: "flex items-center justify-between gap-4 p-4 rounded-lg border mb-6 flex-wrap", style: { background: isVerified ? "#0d2a1a" : "#2a1f0a", borderColor: isVerified ? "#1a4a2a" : "#c9a96e50" } },
      element("div", null,
        element("p", { className: "text-sm font-semibold", style: { color: isVerified ? "#6fcf97" : "#c9a96e" } }, isVerified ? "Payment Verified by Agent" : "Payment Submitted \u2014 Pending Agent Verification"),
        element("p", { className: "text-xs mt-0.5", style: { color: "#a09080" } }, `${property.title} \u00B7 ${modeData.modeType} \u00B7 Ref: ${modeData.refNo || "N/A"}`)),
      element("button", { type: "button", onClick: () => downloadPaymentReceipt(receiptObj), className: "px-4 py-2 rounded text-xs font-semibold", style: { background: "#c9a96e", color: "#0a0a0a" } }, "Download Acknowledgment")),
    element("div", { className: "grid grid-cols-1 md:grid-cols-2 gap-5 mb-5" },
      element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Transaction Details"),
        [
          { label: "Property", value: property.title },
          { label: "Client", value: receiptObj.client_name || "\u2014" },
          { label: "Mode of Payment", value: modeData.modeType },
          { label: "Reference No.", value: modeData.refNo || "\u2014" },
          { label: "Verification Status", value: isVerified ? "Verified" : "Pending Verification" },
        ].map(({ label, value }) => element("div", { key: label, className: "flex justify-between py-2 border-b", style: { borderColor: "#1e1e1e" } },
          element("span", { className: "text-xs", style: { color: "#7a6e58" } }, label),
          element("span", { className: "text-xs font-medium", style: { color: "#f0e6c8" } }, value)))),
      element("div", { className: "rounded-lg border p-5", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs tracking-widest uppercase mb-4", style: { color: "#c9a96e" } }, "Mortgage & Revenue Breakdown"),
        [
          { label: "Property Price", value: fmtPeso(m.price) },
          { label: `Down Payment (${Math.round(m.dpPct * 100)}%)`, value: fmtPeso(m.dp) },
          { label: "Loan Principal", value: fmtPeso(m.loan) },
          { label: "Monthly Amortization", value: fmtPeso(m.monthlyAmort) },
          { label: "Total Interest", value: fmtPeso(m.totalInterest) },
          { label: "Total Contract Value", value: fmtPeso(m.totalRevenue) },
        ].map(({ label, value }) => element("div", { key: label, className: "flex justify-between py-2 border-b", style: { borderColor: "#1e1e1e" } },
          element("span", { className: "text-xs", style: { color: "#7a6e58" } }, label),
          element("span", { className: "text-xs font-semibold", style: { color: "#c9a96e" } }, value))))),
    element("div", { className: "rounded-lg border overflow-hidden mb-6", style: { borderColor: "#2a2418" } },
      element("div", { className: "px-5 py-3 border-b", style: { background: "#111111", borderColor: "#2a2418" } },
        element("p", { className: "text-xs tracking-widest uppercase", style: { color: "#c9a96e" } }, "Amortization Schedule (First 12 Months)")),
      element("div", { className: "overflow-x-auto", style: { background: "#0f0f0f" } },
        element("table", { className: "w-full text-xs", style: { minWidth: 480 } },
          element("thead", null,
            element("tr", { style: { borderBottom: "1px solid #2a2418" } }, ["Month", "Payment", "Principal", "Interest", "Balance"].map((h) => element("th", { key: h, className: "px-4 py-2.5 text-left font-medium", style: { color: "#7a6e58" } }, h)))),
          element("tbody", null, m.schedule.map((row) => element("tr", { key: row.month, style: { borderBottom: "1px solid #1a1a1a" } },
            element("td", { className: "px-4 py-2.5", style: { color: "#5a5248" } }, row.month),
            element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#c9a96e" } }, fmtPeso(m.monthlyAmort)),
            element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#f0e6c8" } }, fmtPeso(row.principal)),
            element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#a08050" } }, fmtPeso(row.interest)),
            element("td", { className: "px-4 py-2.5 font-mono", style: { color: "#7a6e58" } }, fmtPeso(row.balance)))))))),
    element("button", { type: "button", onClick: onReset, className: "px-6 py-3 rounded text-sm font-semibold border", style: { borderColor: "#2a2418", color: "#c9a96e" } }, "\u2190 Browse More Properties"));
}

function ResetPasswordPage({ available, onBack }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function updatePassword(event) {
    event.preventDefault();
    if (loading || recoverySaving) return;
    setError('');
    if (!available || !passwordRecoveryReady) { setError('This reset link is invalid or expired. Request a new reset link.'); return; }
    if (password.length < 8) { setError('Use at least 8 characters for your new password.'); return; }
    if (password !== confirmation) { setError('The passwords do not match.'); return; }
    const flowRevision = authFlowRevision;
    setLoading(true); recoverySaving = true;
    try {
      const client = reqClient();
      const { data, error: sessionError } = await client.auth.getUser();
      if (sessionError || !data?.user) throw new Error('This reset link is invalid or expired. Request a new reset link.');
      if (flowRevision !== authFlowRevision || !passwordRecoveryReady) throw new Error('Password update was cancelled. Open the reset link again.');
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw new Error(updateError.message || 'Your password could not be updated.');
      passwordRecoveryReady = false;
      currentUser = null; user = '';
      const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
      if (signOutError) throw new Error('Your password was updated, but sign-out failed. Please sign out before continuing.');
      authNotice = 'Password updated. Sign in with your new password.';
      authNoticeTone = 'success';
      navigate('login', { keepAuthNotice: true });
    } catch (ex) {
      setError(ex.message || 'Your password could not be updated.');
    } finally {
      recoverySaving = false; setLoading(false);
    }
  }
  return element('main', { className: 'min-h-screen flex items-center justify-center p-6', style: { background: '#0a0a0a', color: '#f0e6c8' } },
    element('section', { className: 'w-full max-w-sm rounded-lg border p-6', style: { background: '#111111', borderColor: '#2a2418' } },
      element(BrandMark, { subtitle: 'Account Recovery' }),
      element('h1', { className: 'text-2xl mt-6 mb-3', style: { fontFamily: "'DM Serif Display', serif", color: '#c9a96e' } }, 'Choose a new password'),
      available ? element('form', { onSubmit: updatePassword, className: 'flex flex-col gap-4' },
        element('p', { className: 'text-sm', style: { color: '#a09080' } }, 'Use at least 8 characters. You will sign in again after saving.'),
        element('label', { htmlFor: 'recovery-password', className: 'text-sm' }, 'New password'),
        element('input', { id: 'recovery-password', name: 'new-password', type: 'password', autoComplete: 'new-password', disabled: loading, value: password, onChange: e => setPassword(e.target.value), className: 'w-full px-3 py-3 rounded border', style: { background: '#1a1a1a', borderColor: '#2a2418', color: '#f0e6c8' } }),
        element('label', { htmlFor: 'recovery-confirmation', className: 'text-sm' }, 'Confirm new password'),
        element('input', { id: 'recovery-confirmation', name: 'confirm-password', type: 'password', autoComplete: 'new-password', disabled: loading, value: confirmation, onChange: e => setConfirmation(e.target.value), className: 'w-full px-3 py-3 rounded border', style: { background: '#1a1a1a', borderColor: '#2a2418', color: '#f0e6c8' } }),
        error && element('p', { role: 'alert', className: 'text-sm', style: { color: '#f87171' } }, error),
        element('button', { type: 'submit', disabled: loading, className: 'w-full px-3 py-3 rounded font-semibold', style: { background: '#c9a96e', color: '#0a0a0a' } }, loading ? 'Updating password…' : 'Update password'))
      : element('p', { role: 'alert', className: 'text-sm mb-4', style: { color: '#f87171' } }, authNotice || 'This reset link is invalid or expired. Return to sign in and request a new reset link.'),
      element('button', { type: 'button', disabled: loading, onClick: onBack, className: 'mt-6 text-sm', style: { color: '#c9a96e' } }, 'Back to Sign In')));
}

async function denyHavenSession(message, roleHint) {
  ++authRevision;
  currentUser = null; user = ''; passwordRecoveryReady = false;
  authNotice = message || 'Your session could not be verified. Please sign in again.';
  authNoticeTone = 'error';
  if (route === 'reset-password') render();
  else navigate(loginRouteForRole(roleHint), { keepAuthNotice: true });
  try { await reqClient().auth.signOut({ scope: 'local' }); } catch {}
}

async function restoreHavenSession(session, options = {}) {
  const revision = ++authRevision;
  const flowRevision = authFlowRevision;
  const roleHint = currentUser?.role || LOGIN_ROLES[route];
  const isCurrent = () => revision === authRevision && flowRevision === authFlowRevision && !loginInFlight;
  try {
    const { data, error } = await reqClient().auth.getUser(session?.access_token);
    if (!isCurrent()) return;
    if (error || !data?.user || data.user.id !== session?.user?.id) throw new Error('Your session has expired. Please sign in again.');
    if (route === 'reset-password') {
      passwordRecoveryReady = true; currentUser = null; user = ''; authNotice = '';
      syncPortalUrl(route); render(); return;
    }
    const profile = await HAVEN_API.getProfileForUser(data.user);
    if (!isCurrent()) return;
    const selectedRole = LOGIN_ROLES[route];
    if (selectedRole && profile.role !== selectedRole) throw new Error('This account is not authorized for the ' + ROLE_LABELS[selectedRole] + ' portal. Use your assigned portal.');
    currentUser = profile; user = profile.name;
    if (options.initial || isProtectedRoute(route)) {
      const target = routeForRole(profile.role);
      if (route !== target) { navigate(target); return; }
    }
    render();
  } catch (error) {
    if (isCurrent()) await denyHavenSession(error.message, roleHint);
  }
}

// Subscribe before reading the initial session so recovery events are not missed.
// Auth callbacks stay synchronous; network work happens after the callback returns.
(async function initHavenAuth() {
  render();
  const client = window.getHavenSupabaseClient && window.getHavenSupabaseClient();
  if (!client) {
    authBooting = false; authNotice = 'Authentication is temporarily unavailable. Please try again later.';
    render(); return;
  }
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY' && session?.user) {
      ++authRevision; ++authFlowRevision;
      currentUser = null; user = ''; passwordRecoveryReady = false;
      route = 'reset-password'; syncPortalUrl(route);
      if (!authBooting) setTimeout(() => { restoreHavenSession(session); }, 0);
      return;
    }
    if (event === 'SIGNED_OUT') {
      const previousRole = currentUser?.role;
      ++authRevision; ++authFlowRevision;
      currentUser = null; user = ''; passwordRecoveryReady = false;
      if (isProtectedRoute(route)) {
        authNotice = 'Your session has ended. Please sign in again.';
        authNoticeTone = 'error';
        navigate(loginRouteForRole(previousRole), { keepAuthNotice: true });
      } else render();
      return;
    }
    if (authBooting || loginInFlight || recoverySaving || isLoginRoute(route)) return;
    if (['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) {
      if (!session?.user) { setTimeout(() => denyHavenSession('Your session has expired. Please sign in again.', currentUser?.role), 0); return; }
      const revision = authRevision, flowRevision = authFlowRevision;
      setTimeout(() => {
        if (revision === authRevision && flowRevision === authFlowRevision) restoreHavenSession(session);
      }, 0);
    }
  });
  const initialRevision = authRevision;
  try {
    const { data, error } = await client.auth.getSession();
    if (authRevision !== initialRevision && route !== 'reset-password') return;
    if (error) throw new Error('Your session could not be loaded. Please sign in again.');
    if (data?.session?.user) await restoreHavenSession(data.session, { initial: true });
    else if (route === 'reset-password') authNotice = 'This reset link is invalid or expired. Return to sign in and request a new reset link.';
  } catch (error) {
    await denyHavenSession(error.message, LOGIN_ROLES[route]);
  } finally {
    authBooting = false; render();
  }
  let checkingSession = false;
  window.addEventListener('focus', async () => {
    if (checkingSession || authBooting || loginInFlight || recoverySaving || !currentUser || !isProtectedRoute(route)) return;
    checkingSession = true;
    const revision = authRevision, flowRevision = authFlowRevision;
    try {
      const { data, error } = await client.auth.getSession();
      if (revision !== authRevision || flowRevision !== authFlowRevision) return;
      if (error || !data?.session?.user) await denyHavenSession('Your session has expired. Please sign in again.', currentUser?.role);
      else await restoreHavenSession(data.session);
    } catch {
      if (revision === authRevision && flowRevision === authFlowRevision) await denyHavenSession('Your session could not be verified. Please sign in again.', currentUser?.role);
    } finally { checkingSession = false; }
  });
})();

