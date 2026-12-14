'use strict';

// Executes the actual public scripts in a DOM, with an in-memory Supabase transport.
// This deliberately does not emulate RLS: SQL authorization is tested separately.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');

const repoRoot = path.resolve(__dirname, '../..');
const TEST_PASSWORD = 'Haven-Test-Only_2026!';
const profiles = {
  customer: { id: '11111111-1111-4111-8111-111111111111', email: 'customer@example.invalid', full_name: 'Test Customer', role: 'customer', created_at: '2026-01-01T00:00:00Z' },
  agent: { id: '22222222-2222-4222-8222-222222222222', email: 'agent@example.invalid', full_name: 'Test Agent', role: 'agent', created_at: '2026-01-02T00:00:00Z' },
  admin: { id: '33333333-3333-4333-8333-333333333333', email: 'admin@example.invalid', full_name: 'Test Admin', role: 'admin', created_at: '2026-01-03T00:00:00Z' },
};

const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
const sessionFor = profile => ({
  access_token: 'isolated-test-access-token',
  refresh_token: 'isolated-test-refresh-token',
  user: { id: profile.id, email: profile.email, user_metadata: { full_name: profile.full_name } },
});
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const DEFAULT_OVERVIEW = {
  profiles: { total: 3, customer: 1, agent: 1, admin: 1 },
  properties: { total: 4, available: 2, reserved: 1, sold: 1, listed_value: 15000000 },
  inquiries: { total: 2, pending: 1 },
  reservations: { pending: 1, confirmed: 1 },
  payments: { pending: 1, verified: 1, rejected: 0, verified_down_payment: 750000, pending_down_payment: 250000 },
  viewings: { requested: 1, confirmed: 1 },
  generated_at: '2026-12-14T00:00:00Z',
};

async function createApp(options = {}) {
  const logs = { signIns: [], signOuts: [], getUsers: [], queries: [], rpcs: [], resets: [], updates: [], subscriptions: [], domErrors: [] };
  const state = {
    profiles: clone(options.profiles || Object.values(profiles)),
    loginRole: options.loginRole || 'customer',
    session: clone(options.initialSession || null),
    profileError: options.profileError || null,
    profileResult: options.profileResult,
    profileResponse: options.profileResponse,
    getSessionResponse: options.getSessionResponse,
    getUserError: options.getUserError || null,
    signInError: options.signInError || null,
    signInResponse: options.signInResponse,
    updateError: options.updateError || null,
    updateResponse: options.updateResponse,
    signOutError: options.signOutError || null,
    rpcErrors: { ...(options.rpcErrors || {}) },
    rpcResponses: { ...(options.rpcResponses || {}) },
    tableErrors: { ...(options.tableErrors || {}) },
    tables: clone(options.tables || {}),
    agents: clone(options.agents || []),
    overview: clone(options.overview || DEFAULT_OVERVIEW),
  };
  const callbacks = new Set();
  const realtime = [];
  let dom;

  function emit(event, session = state.session) {
    state.session = clone(session);
    for (const callback of [...callbacks]) callback(event, clone(session));
  }

  class Query {
    constructor(table) {
      this.table = table;
      this.filters = [];
      this.sorts = [];
      this.fields = '*';
      this.options = {};
      this.bounds = null;
      this.maximum = null;
      this.one = false;
      this.mutation = null;
    }
    select(fields = '*', options = {}) { this.fields = fields; this.options = options; return this; }
    eq(key, value) { this.filters.push(row => row[key] === value); return this; }
    neq(key, value) { this.filters.push(row => row[key] !== value); return this; }
    in(key, values) { this.filters.push(row => values.includes(row[key])); return this; }
    gt(key, value) { this.filters.push(row => row[key] > value); return this; }
    gte(key, value) { this.filters.push(row => row[key] >= value); return this; }
    lt(key, value) { this.filters.push(row => row[key] < value); return this; }
    lte(key, value) { this.filters.push(row => row[key] <= value); return this; }
    is(key, value) { this.filters.push(row => row[key] === value); return this; }
    ilike(key, pattern) {
      const needle = String(pattern).replace(/^%|%$/g, '').replace(/\\([%_\\])/g, '$1').toLowerCase();
      this.filters.push(row => String(row[key] || '').toLowerCase().includes(needle));
      return this;
    }
    order(key, options = {}) { this.sorts.push([key, options.ascending !== false]); return this; }
    range(start, end) { this.bounds = [start, end]; return this; }
    limit(maximum) { this.maximum = maximum; return this; }
    single() { this.one = true; return this; }
    maybeSingle() { this.one = true; return this; }
    update(payload) { this.mutation = ['update', payload]; return this; }
    insert(payload) { this.mutation = ['insert', payload]; return this; }
    delete() { this.mutation = ['delete']; return this; }
    then(resolve, reject) { return this.execute().then(resolve, reject); }
    async execute() {
      logs.queries.push({ table: this.table, fields: this.fields, options: { ...this.options }, bounds: this.bounds, mutation: this.mutation });
      if (state.tableErrors[this.table]) return { data: null, error: { message: state.tableErrors[this.table] } };
      if (this.table === 'profiles' && this.one) {
        if (state.profileResponse) return await state.profileResponse();
        if (state.profileError) return { data: null, error: { message: state.profileError, code: '42501' } };
        if (state.profileResult !== undefined) return { data: clone(state.profileResult), error: null };
      }
      let rows = clone(this.table === 'profiles' ? state.profiles : state.tables[this.table] || []);
      for (const filter of this.filters) rows = rows.filter(filter);
      for (const [key, ascending] of [...this.sorts].reverse()) rows.sort((a, b) => a[key] === b[key] ? 0 : (a[key] > b[key] ? 1 : -1) * (ascending ? 1 : -1));
      const count = rows.length;
      if (this.bounds) rows = rows.slice(this.bounds[0], this.bounds[1] + 1);
      if (this.maximum != null) rows = rows.slice(0, this.maximum);
      if (this.mutation) throw new Error('Unexpected table mutation in UI test: ' + this.table);
      return { data: this.options.head ? null : this.one ? rows[0] || null : rows, error: null, count };
    }
  }

  const client = {
    auth: {
      async getSession() {
        if (state.getSessionResponse) return await state.getSessionResponse();
        return { data: { session: clone(state.session) }, error: null };
      },
      async getUser() {
        logs.getUsers.push(true);
        return state.getUserError
          ? { data: { user: null }, error: { message: state.getUserError } }
          : { data: { user: clone(state.session?.user || null) }, error: null };
      },
      async signInWithPassword(input) {
        // Never include the test password in generated test reports.
        logs.signIns.push({ email: input.email });
        if (state.signInResponse) return await state.signInResponse(input);
        if (state.signInError) return { data: { user: null, session: null }, error: { message: state.signInError } };
        const profile = profiles[state.loginRole] || profiles.customer;
        const session = sessionFor(profile);
        emit('SIGNED_IN', session);
        return { data: { user: session.user, session }, error: null };
      },
      async signOut(options) {
        logs.signOuts.push(options || null);
        if (state.signOutError) return { error: { message: state.signOutError } };
        emit('SIGNED_OUT', null);
        return { error: null };
      },
      onAuthStateChange(callback) {
        callbacks.add(callback);
        return { data: { subscription: { unsubscribe: () => callbacks.delete(callback) } } };
      },
      async resetPasswordForEmail(email, options) {
        logs.resets.push({ email, options });
        return { data: {}, error: null };
      },
      async updateUser(input) {
        logs.updates.push({ passwordProvided: Boolean(input.password) });
        if (state.updateResponse) return await state.updateResponse(input);
        if (state.updateError) return { data: { user: null }, error: { message: state.updateError } };
        emit('USER_UPDATED', state.session);
        return { data: { user: clone(state.session?.user) }, error: null };
      },
    },
    from(table) { return new Query(table); },
    async rpc(name, input) {
      logs.rpcs.push({ name, input: clone(input) });
      if (state.rpcResponses[name]) return await state.rpcResponses[name](input);
      if (state.rpcErrors[name]) return { data: null, error: { message: state.rpcErrors[name] } };
      if (name === 'haven_admin_overview') return { data: clone(state.overview), error: null };
      if (name === 'haven_set_user_role') {
        const profile = state.profiles.find(row => row.id === input.p_user_id);
        if (!profile) return { data: null, error: { message: 'Account not found.' } };
        profile.role = input.p_role;
        return { data: clone(profile), error: null };
      }
      if (name === 'expire_overdue_reservations') return { data: 0, error: null };
      if (name === 'haven_list_agents') return { data: state.agents || [], error: null };
      throw new Error('Unexpected RPC in UI test: ' + name);
    },
    channel(name) {
      const channel = {
        on(type, options, callback) { realtime.push({ name, type, options, callback }); return channel; },
        subscribe() { logs.subscriptions.push(name); return channel; },
      };
      return channel;
    },
    removeChannel() { return Promise.resolve(); },
  };

  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => logs.domErrors.push(error.message));
  dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: options.url || 'https://haven.example.invalid/?portal=customer',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  const { window } = dom;
  window.scrollTo = () => {};
  window.fetch = () => { throw new Error('Live network access is forbidden in isolated UI tests.'); };
  window.getHavenSupabaseClient = () => client;
  const context = dom.getInternalVMContext();
  const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/g)].map(match => match[1]);
  for (const script of scripts) {
    if (/^https?:/.test(script) || script === 'supabase-config.js') continue;
    const filename = path.resolve(repoRoot, script.split('?')[0]);
    if (!filename.startsWith(repoRoot + path.sep)) throw new Error('Unexpected script path');
    vm.runInContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  }

  const app = {
    window, document: window.document, client, logs, state, emit,
    text: () => window.document.getElementById('root').textContent,
    evaluate: source => vm.runInContext(source, context),
    query: selector => window.document.querySelector(selector),
    button(label) {
      return [...window.document.querySelectorAll('button')].find(button => typeof label === 'string' ? button.textContent.trim() === label : label.test(button.textContent.trim()));
    },
    async fill(selector, value) {
      const input = typeof selector === 'string' ? window.document.querySelector(selector) : selector;
      if (!input) throw new Error('Input not found: ' + selector);
      input.value = value;
      input.dispatchEvent(new window.Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      await app.settle();
    },
    async click(label) {
      const button = label && typeof label.click === 'function' ? label
        : [...window.document.querySelectorAll('button')].find(node => !node.disabled && (typeof label === 'string' ? node.textContent.trim() === label : label.test(node.textContent.trim()))) || app.button(label);
      if (!button) throw new Error('Button not found: ' + label);
      button.click();
      await app.settle();
    },
    submit(form = window.document.querySelector('form')) {
      if (!form) throw new Error('Form not found');
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    },
    async signIn(role = state.loginRole) {
      await app.fill('input[type="email"]', profiles[role].email);
      await app.fill('input[type="password"]', TEST_PASSWORD);
      app.submit();
      await app.settle();
    },
    async settle(turns = 6) {
      for (let i = 0; i < turns; i++) await new Promise(resolve => setTimeout(resolve, 0));
    },
    async until(predicate, label = 'condition', turns = 60) {
      for (let i = 0; i < turns; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      throw new Error('Timed out waiting for ' + label + '; current page: ' + app.text().slice(0, 800));
    },
    async close() { await app.settle(); window.close(); },
  };
  if (options.autoWait !== false) await app.settle();
  return app;
}

module.exports = { createApp, profiles, sessionFor, deferred, TEST_PASSWORD, DEFAULT_OVERVIEW };
