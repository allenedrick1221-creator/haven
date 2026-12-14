'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, profiles, sessionFor, deferred, TEST_PASSWORD } = require('./helpers/haven-app.cjs');

// These run the real application scripts and DOM event handlers. Supabase is an
// in-memory stub, so passing tests do NOT certify hosted Auth, RLS, or email delivery.
async function withApp(t, options = {}) {
  const app = await createApp(options);
  t.after(() => app.close());
  return app;
}

const portalMarker = {
  customer: 'Browse Catalogue',
  agent: 'Property Catalog',
  admin: 'Administration',
};
function assertNoProtectedPortal(app) {
  for (const marker of Object.values(portalMarker)) assert.ok(!app.text().includes(marker), 'Protected portal should be absent: ' + marker);
}

for (const role of ['customer', 'agent', 'admin']) {
  test(role + ': direct login URL renders the correct portal and registration access', async t => {
    const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=' + role });
    assert.equal(app.query('h1').textContent, role[0].toUpperCase() + role.slice(1) + ' Login');
    assert.equal(Boolean(app.button('Create an account')), role === 'customer');
    assert.ok(app.query('input[type="email"]'));
    assert.ok(app.query('input[type="password"]'));
    assertNoProtectedPortal(app);
  });

  test(role + ': valid credentials and database role reach only the assigned dashboard', async t => {
    const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=' + role, loginRole: role });
    await app.signIn(role);
    await app.until(() => app.text().includes(portalMarker[role]), role + ' portal');
    assert.equal(app.logs.signIns.length, 1);
    assert.equal(app.logs.signOuts.length, 0);
    assert.equal(app.evaluate('currentUser.role'), role);
    for (const other of Object.keys(portalMarker).filter(item => item !== role)) assert.ok(!app.text().includes(portalMarker[other]));
    assert.deepEqual(app.logs.domErrors, []);
  });
}

test('missing, invalid email, and short password never reach the Auth transport', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=agent', loginRole: 'agent' });
  app.submit();
  await app.settle();
  assert.match(app.text(), /enter your email and password/i);
  await app.fill('input[type="email"]', 'not-an-email');
  await app.fill('input[type="password"]', TEST_PASSWORD);
  app.submit();
  await app.settle();
  assert.match(app.text(), /valid email/i);
  await app.fill('input[type="email"]', profiles.agent.email);
  await app.fill('input[type="password"]', 'abc');
  app.submit();
  await app.settle();
  assert.match(app.text(), /at least 6 characters/i);
  assert.equal(app.logs.signIns.length, 0);
});

test('a rejected credential stays signed out and displays the server error', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=agent', loginRole: 'agent', signInError: 'Invalid login credentials' });
  await app.signIn('agent');
  assert.match(app.text(), /Invalid login credentials/);
  assertNoProtectedPortal(app);
  assert.equal(app.evaluate('currentUser'), null);
});

test('every wrong-role pairing signs the session out before opening a dashboard', async t => {
  for (const selected of ['customer', 'agent', 'admin']) {
    for (const assigned of ['customer', 'agent', 'admin'].filter(role => role !== selected)) {
      await t.test(assigned + ' account at ' + selected + ' login', async inner => {
        const app = await withApp(inner, { url: 'https://haven.example.invalid/?portal=' + selected, loginRole: assigned });
        await app.signIn(assigned);
        assertNoProtectedPortal(app);
        assert.equal(app.evaluate('currentUser'), null);
        assert.ok(app.logs.signOuts.length >= 1);
        assert.match(app.text(), /not authorized|assigned portal|does not have.*access/i);
      });
    }
  }
});

for (const problem of ['missing', 'query error', 'mismatched identity', 'unsupported role']) {
  test('profile ' + problem + ' fails closed instead of falling back to Customer', async t => {
    const options = { loginRole: 'customer' };
    if (problem === 'missing') options.profileResult = null;
    if (problem === 'query error') options.profileError = 'Profile permission denied';
    if (problem === 'mismatched identity') options.profileResult = { ...profiles.customer, id: profiles.agent.id };
    if (problem === 'unsupported role') options.profileResult = { ...profiles.customer, role: 'owner' };
    const app = await withApp(t, options);
    await app.signIn();
    assertNoProtectedPortal(app);
    assert.equal(app.evaluate('currentUser'), null);
    assert.ok(app.logs.signOuts.length >= 1);
    assert.match(app.text(), /profile|role|verify|account|access/i);
  });
}

test('two submissions before rerender start only one authentication request', async t => {
  const gate = deferred();
  const app = await withApp(t, { loginRole: 'customer', signInResponse: () => gate.promise });
  await app.fill('input[type="email"]', profiles.customer.email);
  await app.fill('input[type="password"]', TEST_PASSWORD);
  const form = app.query('form');
  app.submit(form);
  app.submit(form);
  await app.settle();
  assert.equal(app.logs.signIns.length, 1, 'Duplicate submits must not create two sessions');
  assertNoProtectedPortal(app);
  const session = sessionFor(profiles.customer);
  app.emit('SIGNED_IN', session);
  gate.resolve({ data: { user: session.user, session }, error: null });
  await app.until(() => app.text().includes(portalMarker.customer), 'customer sign-in to complete');
});

test('leaving a login page while authentication is pending does not restore portal access', async t => {
  const gate = deferred();
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=agent', loginRole: 'agent', signInResponse: () => gate.promise });
  await app.fill('input[type="email"]', profiles.agent.email);
  await app.fill('input[type="password"]', TEST_PASSWORD);
  app.submit();
  await app.settle();
  await app.click('← Public Showcase');
  const session = sessionFor(profiles.agent);
  app.emit('SIGNED_IN', session);
  gate.resolve({ data: { user: session.user, session }, error: null });
  await app.settle();
  assertNoProtectedPortal(app);
  assert.equal(app.evaluate('currentUser'), null);
  assert.ok(app.logs.signOuts.length >= 1);
});

test('restored sessions are checked by the Auth server before profile access', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/', initialSession: sessionFor(profiles.admin) });
  await app.until(() => app.text().includes(portalMarker.admin), 'restored admin dashboard');
  assert.ok(app.logs.getUsers.length >= 1, 'Restoration must validate the session with getUser');
  assert.equal(app.logs.signIns.length, 0);
});

test('an expired restored session cannot display protected content', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=admin', initialSession: sessionFor(profiles.admin), getUserError: 'JWT expired' });
  assertNoProtectedPortal(app);
  assert.equal(app.evaluate('currentUser'), null);
  assert.ok(app.logs.signOuts.length >= 1);
});

test('a restored session for a different explicit portal is rejected', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=admin', initialSession: sessionFor(profiles.agent) });
  assertNoProtectedPortal(app);
  assert.ok(app.logs.signOuts.length >= 1);
  assert.match(app.query('h1').textContent, /Admin Login/);
});

test('a late bootstrap response cannot resurrect a signed-out session', async t => {
  const gate = deferred();
  const app = await withApp(t, { url: 'https://haven.example.invalid/', initialSession: sessionFor(profiles.admin), getSessionResponse: () => gate.promise, autoWait: false });
  app.emit('SIGNED_OUT', null);
  gate.resolve({ data: { session: sessionFor(profiles.admin) }, error: null });
  await app.settle();
  assertNoProtectedPortal(app);
  assert.equal(app.evaluate('currentUser'), null);
});

test('profile revalidation errors remove an already-open Admin portal', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=admin', loginRole: 'admin' });
  await app.signIn('admin');
  await app.until(() => app.text().includes(portalMarker.admin), 'initial admin dashboard');
  app.state.profileError = 'Profile lookup temporarily unavailable';
  app.emit('TOKEN_REFRESHED');
  await app.settle();
  assertNoProtectedPortal(app);
  assert.equal(app.evaluate('currentUser'), null);
  assert.ok(app.logs.signOuts.length >= 1);
});

test('a server-side role change removes the old privileged portal on revalidation', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=agent', loginRole: 'agent' });
  await app.signIn('agent');
  await app.until(() => app.text().includes(portalMarker.agent), 'initial agent dashboard');
  app.state.profiles.find(row => row.id === profiles.agent.id).role = 'customer';
  app.emit('TOKEN_REFRESHED');
  await app.settle();
  assert.ok(!app.text().includes(portalMarker.agent));
  assert.ok(!app.text().includes(portalMarker.admin));
  assert.notEqual(app.evaluate('currentUser?.role'), 'agent');
});

test('sign-out immediately removes protected content', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=agent', loginRole: 'agent' });
  await app.signIn('agent');
  await app.until(() => app.text().includes(portalMarker.agent), 'agent dashboard');
  await app.click(/^Sign Out/);
  assertNoProtectedPortal(app);
  assert.equal(app.evaluate('currentUser'), null);
  assert.ok(app.button('Agent Login'));
});

test('password-reset emails return to a callback the dedicated recovery screen handles', async t => {
  const app = await withApp(t);
  await app.click('Forgot password?');
  const form = [...app.document.querySelectorAll('form')].find(node => node.textContent.includes('Send Reset Link'));
  await app.fill(form.querySelector('input[type="email"]'), profiles.customer.email);
  const currentForm = [...app.document.querySelectorAll('form')].find(node => node.textContent.includes('Send Reset Link'));
  app.submit(currentForm);
  await app.settle();
  assert.equal(app.logs.resets.length, 1);
  const redirect = new URL(app.logs.resets[0].options.redirectTo);
  assert.equal(redirect.origin, 'https://haven.example.invalid');
  assert.match(app.text(), /Reset Link|reset instructions/i);
  // Supabase's implicit-flow callback includes type=recovery in the fragment.
  // An origin redirect is supported as long as that callback opens the reset UI.
  redirect.hash = 'type=recovery';
  const callbackApp = await withApp(t, { url: redirect.href, initialSession: sessionFor(profiles.customer) });
  await callbackApp.until(() => callbackApp.text().includes('Choose a new password'), 'recovery callback route');
  assertNoProtectedPortal(callbackApp);
});

test('a recovery URL without a verified session cannot update a password', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?auth=recovery' });
  assertNoProtectedPortal(app);
  assert.match(app.text(), /expired|invalid|reset link|recovery|session/i);
  assert.ok(!app.button('Update password') || app.button('Update password').disabled);
  assert.equal(app.logs.updates.length, 0);
});

test('password recovery validates matching fields, updates once, then signs out', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?auth=recovery', initialSession: sessionFor(profiles.customer) });
  app.emit('PASSWORD_RECOVERY');
  await app.until(() => app.text().includes('Choose a new password'), 'password recovery form');
  const passwordFields = () => [...app.document.querySelectorAll('input[type="password"]')];
  await app.fill(passwordFields()[0], TEST_PASSWORD);
  await app.fill(passwordFields()[1], TEST_PASSWORD + 'different');
  app.submit();
  await app.settle();
  assert.equal(app.logs.updates.length, 0);
  assert.match(app.text(), /match/i);
  await app.fill(passwordFields()[1], TEST_PASSWORD);
  app.submit();
  await app.settle();
  assert.equal(app.logs.updates.length, 1);
  assert.ok(app.logs.signOuts.length >= 1);
  assert.equal(app.evaluate('currentUser'), null);
  assertNoProtectedPortal(app);
  assert.match(app.text(), /password.*(updated|changed)|sign in.*new password/i);
});

test('a password-update server error stays visible without reporting success', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?auth=recovery', initialSession: sessionFor(profiles.customer), updateError: 'New password violates password policy' });
  app.emit('PASSWORD_RECOVERY');
  await app.until(() => app.text().includes('Choose a new password'), 'password recovery form');
  await app.fill(app.document.querySelectorAll('input[type="password"]')[0], TEST_PASSWORD);
  await app.fill(app.document.querySelectorAll('input[type="password"]')[1], TEST_PASSWORD);
  app.submit();
  await app.settle();
  assert.match(app.text(), /violates password policy/);
  assert.equal(app.logs.updates.length, 1);
  assert.equal(app.logs.signOuts.length, 0);
  assert.ok(app.button('Update password'));
});

test('Admin overview reads actual API output, and account management protects the current account', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=admin', loginRole: 'admin' });
  await app.signIn('admin');
  await app.until(() => app.text().includes('Business overview'), 'admin overview');
  assert.ok(app.logs.rpcs.some(call => call.name === 'haven_admin_overview'));
  assert.match(app.text(), /750,000/);
  await app.click('Accounts');
  await app.until(() => app.text().includes(profiles.admin.email), 'account list');
  assert.equal(app.query('select[aria-label="Role for ' + profiles.admin.email + '"]'), null);
  assert.ok(app.query('select[aria-label="Role for ' + profiles.customer.email + '"]'));
  assert.ok(app.logs.queries.some(query => query.table === 'profiles' && query.bounds && query.options.count === 'exact'));
});

test('Admin overview errors display a failure state rather than fabricated zero totals', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=admin', loginRole: 'admin', rpcErrors: { haven_admin_overview: 'Permission denied' } });
  await app.signIn('admin');
  await app.until(() => app.text().includes('overview is unavailable'), 'overview error');
  assert.ok(!app.text().includes('750,000'));
  assert.match(app.text(), /try again/i);
});

test('role changes require review and server success before showing an updated account', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=admin', loginRole: 'admin' });
  await app.signIn('admin');
  await app.until(() => app.button('Accounts'), 'admin tabs');
  await app.click('Accounts');
  await app.until(() => app.query('select[aria-label="Role for ' + profiles.customer.email + '"]'), 'customer role selector');
  await app.fill('select[aria-label="Role for ' + profiles.customer.email + '"]', 'agent');
  await app.click('Review change');
  assert.equal(app.logs.rpcs.filter(call => call.name === 'haven_set_user_role').length, 0);
  await app.click('Confirm role change');
  await app.settle();
  const calls = app.logs.rpcs.filter(call => call.name === 'haven_set_user_role');
  assert.deepEqual(calls, [{ name: 'haven_set_user_role', input: { p_user_id: profiles.customer.id, p_role: 'agent' } }]);
  assert.equal(app.state.profiles.find(row => row.id === profiles.customer.id).role, 'agent');
  assert.match(app.query('.haven-admin-success')?.textContent || '', /is now Agent|updated|changed/i);
});

test('denied role updates do not change the displayed account or show success', async t => {
  const app = await withApp(t, { url: 'https://haven.example.invalid/?portal=admin', loginRole: 'admin', rpcErrors: { haven_set_user_role: 'Only administrators can change account roles.' } });
  await app.signIn('admin');
  await app.until(() => app.button('Accounts'), 'admin tabs');
  await app.click('Accounts');
  await app.until(() => app.query('select[aria-label="Role for ' + profiles.customer.email + '"]'), 'customer role selector');
  await app.fill('select[aria-label="Role for ' + profiles.customer.email + '"]', 'agent');
  await app.click('Review change');
  await app.click('Confirm role change');
  await app.settle();
  assert.equal(app.state.profiles.find(row => row.id === profiles.customer.id).role, 'customer');
  assert.match(app.text(), /Only administrators|could not|unable|failed/i);
  assert.ok(!/role (has been |was )?updated|role changed successfully/i.test(app.text()));
});
