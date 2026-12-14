// HAVEN administration UI. Data access remains protected by Supabase policies.
const HAVEN_ADMIN_PAGE_SIZE = 12;
const HAVEN_ADMIN_ROLE_LABELS = { customer: 'Customer', agent: 'Agent', admin: 'Admin' };

function havenAdminError(error, fallback) {
  const message = String(error?.message || '');
  if (error?.code === '42501' || error?.code === 'PGRST301') {
    return 'Your administrator access could not be verified. Sign in again or contact the system owner.';
  }
  if (error?.code === 'PGRST202' || /function .* does not exist/i.test(message)) {
    return 'Administration tools are not enabled yet. Contact the system owner to finish setup.';
  }
  if (/own role|self.demot/i.test(message)) return 'You cannot change your own administrator role.';
  if (/last admin|at least one admin/i.test(message)) return 'At least one administrator must remain on this system.';
  if (/profile not found|account not found|user not found/i.test(message)) return 'This account is no longer available. Refresh the account list.';
  return fallback;
}

function havenAdminDate(value, dateOnly = false) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium', ...(dateOnly ? {} : { timeStyle: 'short' }), timeZone: 'Asia/Manila'
  }).format(date) + (dateOnly ? '' : ' PHT');
}

function havenAdminOverviewData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid overview response.');
  const fields = {
    profiles: ['total', 'customer', 'agent', 'admin'],
    properties: ['total', 'available', 'reserved', 'sold', 'listed_value'],
    inquiries: ['total', 'pending'],
    reservations: ['pending', 'confirmed'],
    payments: ['pending', 'verified', 'rejected', 'verified_down_payment', 'pending_down_payment'],
    viewings: ['requested', 'confirmed']
  };
  const result = {};
  for (const [group, keys] of Object.entries(fields)) {
    if (!value[group] || typeof value[group] !== 'object') throw new Error('Incomplete overview response.');
    result[group] = {};
    for (const key of keys) {
      const raw = value[group][key];
      const number = Number(raw);
      if (raw == null || raw === '' || !['string', 'number'].includes(typeof raw) || !Number.isFinite(number) || number < 0) {
        throw new Error('Invalid overview total.');
      }
      result[group][key] = number;
    }
  }
  if (!value.generated_at || Number.isNaN(new Date(value.generated_at).getTime())) throw new Error('Missing overview timestamp.');
  result.generated_at = value.generated_at;
  return result;
}

function HavenAdminStat({ label, value, detail, tone }) {
  return element('div', { className: 'haven-admin-stat' + (tone ? ' haven-admin-stat--' + tone : '') },
    element('p', { className: 'haven-admin-stat-label' }, label),
    element('p', { className: 'haven-admin-stat-value' }, value),
    element('p', { className: 'haven-admin-muted' }, detail));
}

function HavenAdminPortal({ currentUser, onLogout, onOpenPublic }) {
  const [section, setSection] = useState('Overview');
  const [operationTab, setOperationTab] = useState('Catalog');
  const [revision, setRevision] = useState(0);
  if (!currentUser || currentUser.role !== 'admin') {
    return element('main', { className: 'haven-admin-access', role: 'alert' }, 'Administrator access is required.');
  }
  function openOperations(tab) { setOperationTab(tab || 'Catalog'); setSection('Operations'); }
  return element('div', { className: 'haven-admin' },
    element('header', { className: 'haven-admin-header' },
      element('div', { className: 'haven-admin-topbar' },
        element(BrandMark, { subtitle: 'Admin Portal' }),
        element('div', { className: 'haven-admin-header-actions' },
          element('span', { className: 'haven-admin-session', title: currentUser.email }, currentUser.name || currentUser.email),
          element('button', { type: 'button', className: 'haven-admin-button haven-admin-button--quiet', onClick: onOpenPublic }, 'Public Showcase'),
          element('button', { type: 'button', className: 'haven-admin-button', onClick: onLogout }, 'Sign Out')))),
    element('div', { className: 'haven-admin-lead' },
      element('p', { className: 'haven-admin-eyebrow' }, 'HAVEN / ADMINISTRATOR'),
      element('h1', null, 'Administration'),
      element('p', { className: 'haven-admin-muted' }, 'Manage properties, client requests, payments, and account access.')),
    element('nav', { className: 'haven-admin-nav', 'aria-label': 'Administration sections' },
      ['Overview', 'Operations', 'Accounts'].map(name => element('button', {
        key: name, type: 'button', className: 'haven-admin-nav-button' + (section === name ? ' is-active' : ''),
        'aria-pressed': String(section === name), onClick: () => setSection(name)
      }, name))),
    section === 'Overview' && element(HavenAdminOverview, { revision, onOpenOperations: openOperations, onOpenAccounts: () => setSection('Accounts') }),
    section === 'Operations' && element('section', { className: 'haven-admin-operations', 'aria-label': 'Business operations' },
      element(CatalogPage, { agentName: currentUser.name || 'Administrator', currentUser, onLogout, onOpenPublic, embedded: true, portalRole: 'admin', initialTab: operationTab })),
    section === 'Accounts' && element(HavenAdminAccounts, { currentUser, revision, onRoleChanged: () => setRevision(value => value + 1) }));
}

function HavenAdminOverview({ revision, onOpenOperations, onOpenAccounts }) {
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', data: null });
  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, error: '', data: null });
    (async () => {
      try {
        const { data, error } = await reqClient().rpc('haven_admin_overview');
        if (error) throw error;
        const overview = havenAdminOverviewData(data);
        if (!cancelled) setState({ loading: false, error: '', data: overview });
      } catch (error) {
        if (!cancelled) setState({ loading: false, data: null, error: havenAdminError(error, 'The administration overview is unavailable. Please try again.') });
      }
    })();
    return () => { cancelled = true; };
  }, [revision, refresh]);

  const data = state.data;
  const propertyRows = data ? [
    { label: 'Available', count: data.properties.available, className: 'available' },
    { label: 'Reserved', count: data.properties.reserved, className: 'reserved' },
    { label: 'Sold', count: data.properties.sold, className: 'sold' }
  ] : [];
  const queue = data ? [
    { label: 'Client inquiries awaiting a reply', count: data.inquiries.pending, tab: 'Messages' },
    { label: 'Pending reservation requests', count: data.reservations.pending, tab: 'Reservations & Viewings' },
    { label: 'Payments awaiting verification', count: data.payments.pending, tab: 'Payments & Analytics' },
    { label: 'Viewings awaiting confirmation', count: data.viewings.requested, tab: 'Reservations & Viewings' }
  ] : [];
  return element('main', { className: 'haven-admin-content', 'aria-busy': String(state.loading), 'aria-labelledby': 'haven-admin-overview-title' },
    element('div', { className: 'haven-admin-section-heading' },
      element('div', null,
        element('h2', { id: 'haven-admin-overview-title' }, 'Business overview'),
        element('p', { className: 'haven-admin-muted' }, data ? 'Updated ' + havenAdminDate(data.generated_at) : 'Totals from your business records.')),
      element('button', { type: 'button', className: 'haven-admin-button', disabled: state.loading, onClick: () => setRefresh(value => value + 1) }, state.loading ? 'Refreshing…' : 'Refresh overview')),
    state.loading && element('div', { className: 'haven-admin-empty', role: 'status' }, 'Loading business overview…'),
    state.error && element('div', { className: 'haven-admin-error', role: 'alert' },
      element('p', null, state.error),
      element('button', { type: 'button', className: 'haven-admin-button', onClick: () => setRefresh(value => value + 1) }, 'Try again')),
    data && element(fragment, null,
      element('div', { className: 'haven-admin-stats' },
        element(HavenAdminStat, { label: 'Property listings', value: data.properties.total.toLocaleString('en-PH'), detail: data.properties.available + ' available · ' + data.properties.reserved + ' reserved' }),
        element(HavenAdminStat, { label: 'Verified down payments', value: fmtPeso(data.payments.verified_down_payment), detail: data.payments.verified + ' verified payment records', tone: 'positive' }),
        element(HavenAdminStat, { label: 'Pending down payments', value: fmtPeso(data.payments.pending_down_payment), detail: data.payments.pending + ' submissions awaiting verification' }),
        element(HavenAdminStat, { label: 'Registered accounts', value: data.profiles.total.toLocaleString('en-PH'), detail: data.profiles.customer + ' customers · ' + data.profiles.agent + ' agents · ' + data.profiles.admin + ' admins' })),
      element('div', { className: 'haven-admin-overview-grid' },
        element('section', { className: 'haven-admin-panel', 'aria-labelledby': 'haven-admin-portfolio-title' },
          element('div', { className: 'haven-admin-panel-heading' },
            element('h3', { id: 'haven-admin-portfolio-title' }, 'Property portfolio'),
            element('button', { type: 'button', className: 'haven-admin-text-button', onClick: () => onOpenOperations('Manage Properties') }, 'Manage listings')),
          element('p', { className: 'haven-admin-portfolio-value' }, fmtPeso(data.properties.listed_value)),
          element('p', { className: 'haven-admin-muted' }, 'Asking value of available and reserved listings. Sold properties are excluded.'),
          data.properties.total === 0 && element('p', { className: 'haven-admin-empty-inline' }, 'No property listings yet. Add a property in Operations.'),
          element('div', { className: 'haven-admin-distribution' }, propertyRows.map(row => element('div', { key: row.label, className: 'haven-admin-distribution-row' },
            element('div', { className: 'haven-admin-distribution-label' }, element('span', null, row.label), element('strong', null, row.count.toLocaleString('en-PH'))),
            element('div', { className: 'haven-admin-track', 'aria-hidden': 'true' },
              element('div', { className: 'haven-admin-fill haven-admin-fill--' + row.className, style: { width: (data.properties.total ? Math.min(100, row.count / data.properties.total * 100) : 0) + '%' } }))))),
          element('p', { className: 'haven-admin-footnote' }, 'Down-payment totals reflect payment records, not projected contract revenue.')),
        element('section', { className: 'haven-admin-panel', 'aria-labelledby': 'haven-admin-attention-title' },
          element('div', { className: 'haven-admin-panel-heading' }, element('h3', { id: 'haven-admin-attention-title' }, 'Needs attention')),
          element('ul', { className: 'haven-admin-queue' }, queue.map(item => element('li', { key: item.label },
            element('button', { type: 'button', onClick: () => onOpenOperations(item.tab) },
              element('span', null, item.label), element('strong', { className: 'haven-admin-count' }, item.count.toLocaleString('en-PH')))))),
          element('div', { className: 'haven-admin-next-action' },
            element('p', { className: 'haven-admin-muted' }, 'Review existing users and assign the access they need.'),
            element('button', { type: 'button', className: 'haven-admin-button', onClick: onOpenAccounts }, 'Manage accounts'))))));
}

function HavenAdminAccounts({ currentUser, revision, onRoleChanged }) {
  const [page, setPage] = useState(0);
  const [roleFilter, setRoleFilter] = useState('all');
  const [searchDraft, setSearchDraft] = useState('');
  const [query, setQuery] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState({ loading: true, error: '', rows: [], total: null });
  const [drafts, setDrafts] = useState({});
  const [review, setReview] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [lifecycle] = useState(() => ({ alive: true, saving: false }));
  useEffect(() => () => { lifecycle.alive = false; }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, error: '', rows: [], total: null });
    setDrafts({});
    setReview(null);
    (async () => {
      try {
        if (currentUser?.role !== 'admin') throw { code: '42501' };
        let request = reqClient().from('profiles')
          .select('id,email,full_name,role,created_at', { count: 'exact' })
          .order('created_at', { ascending: false }).order('id', { ascending: true });
        if (roleFilter !== 'all') request = request.eq('role', roleFilter);
        if (query) request = request.ilike('email', '%' + query.replace(/[\\%_]/g, '\\$&') + '%');
        const { data, error, count } = await request.range(page * HAVEN_ADMIN_PAGE_SIZE, (page + 1) * HAVEN_ADMIN_PAGE_SIZE - 1);
        if (error) throw error;
        if (!Array.isArray(data) || !Number.isSafeInteger(count) || count < 0 || data.some(row => !row.id || !HAVEN_ADMIN_ROLE_LABELS[row.role])) {
          throw new Error('Invalid account response.');
        }
        if (cancelled) return;
        const lastPage = Math.max(0, Math.ceil(count / HAVEN_ADMIN_PAGE_SIZE) - 1);
        if (page > lastPage) { setPage(lastPage); return; }
        setState({ loading: false, error: '', rows: data, total: count });
      } catch (error) {
        if (!cancelled) setState({ loading: false, rows: [], total: null, error: havenAdminError(error, 'The account list could not be loaded. Please try again.') });
      }
    })();
    return () => { cancelled = true; };
  }, [page, roleFilter, query, refresh, revision, currentUser.id, currentUser.role]);

  function searchAccounts(event) {
    event.preventDefault();
    if (lifecycle.saving) return;
    setPage(0); setQuery(searchDraft.trim()); setReview(null); setActionError(''); setNotice('');
    if (query === searchDraft.trim() && page === 0) setRefresh(value => value + 1);
  }
  function reviewChange(account) {
    const nextRole = drafts[account.id] || account.role;
    if (lifecycle.saving || account.id === currentUser.id || !HAVEN_ADMIN_ROLE_LABELS[nextRole] || nextRole === account.role) return;
    setActionError(''); setNotice('');
    setReview({ account, nextRole });
  }
  async function confirmChange() {
    if (!review || lifecycle.saving || review.account.id === currentUser.id) return;
    const { account, nextRole } = review;
    if (!HAVEN_ADMIN_ROLE_LABELS[nextRole] || currentUser.role !== 'admin') return;
    lifecycle.saving = true; setSavingId(account.id); setActionError(''); setNotice('');
    try {
      const { data, error } = await reqClient().rpc('haven_set_user_role', { p_user_id: account.id, p_role: nextRole });
      if (error) throw error;
      if (!data || data.id !== account.id || data.role !== nextRole) throw new Error('Role change was not confirmed.');
      if (!lifecycle.alive) return;
      setReview(null);
      setNotice('Access for ' + (data.full_name || data.email || account.email) + ' is now ' + HAVEN_ADMIN_ROLE_LABELS[data.role] + '.');
      setRefresh(value => value + 1);
      if (typeof onRoleChanged === 'function') onRoleChanged();
    } catch (error) {
      if (lifecycle.alive) setActionError(havenAdminError(error, 'The role change could not be confirmed. Refresh the account list before trying again.'));
    } finally {
      lifecycle.saving = false;
      if (lifecycle.alive) setSavingId(null);
    }
  }

  const busy = savingId !== null;
  const first = state.total ? page * HAVEN_ADMIN_PAGE_SIZE + 1 : 0;
  const last = state.total === null ? 0 : Math.min((page + 1) * HAVEN_ADMIN_PAGE_SIZE, state.total);
  const roleDescription = {
    customer: 'Customers can browse properties and manage their own inquiries, reservations, and payment submissions.',
    agent: 'Agents can manage property listings, client requests, viewings, and payment verification.',
    admin: 'Administrators can manage all business operations and change other users’ account roles.'
  };
  return element('main', { className: 'haven-admin-content', 'aria-labelledby': 'haven-admin-accounts-title' },
    element('div', { className: 'haven-admin-section-heading' },
      element('div', null,
        element('h2', { id: 'haven-admin-accounts-title' }, 'Account access'),
        element('p', { className: 'haven-admin-muted' }, 'Review existing accounts before assigning Agent or Admin access.')),
      element('button', { type: 'button', className: 'haven-admin-button', disabled: state.loading || busy, onClick: () => { setRefresh(value => value + 1); setActionError(''); setNotice(''); } }, 'Refresh accounts')),
    element('form', { className: 'haven-admin-filters', onSubmit: searchAccounts },
      element('div', { className: 'haven-admin-field haven-admin-search-field' },
        element('label', { htmlFor: 'haven-admin-account-search' }, 'Search by email'),
        element('input', { id: 'haven-admin-account-search', type: 'search', maxLength: 254, placeholder: 'Enter all or part of an email address', value: searchDraft, disabled: busy, onChange: event => setSearchDraft(event.target.value) })),
      element('div', { className: 'haven-admin-field' },
        element('label', { htmlFor: 'haven-admin-role-filter' }, 'Current role'),
        element('select', { id: 'haven-admin-role-filter', value: roleFilter, disabled: busy, onChange: event => { setRoleFilter(event.target.value); setPage(0); setReview(null); setActionError(''); setNotice(''); } },
          element('option', { value: 'all' }, 'All roles'),
          Object.entries(HAVEN_ADMIN_ROLE_LABELS).map(([value, label]) => element('option', { key: value, value }, label)))),
      element('button', { type: 'submit', className: 'haven-admin-button haven-admin-button--primary', disabled: busy }, 'Search')),
    notice && element('div', { className: 'haven-admin-success', role: 'status', 'aria-live': 'polite' }, notice),
    actionError && element('div', { className: 'haven-admin-error', role: 'alert' }, element('p', null, actionError)),
    review && element('section', { className: 'haven-admin-review', 'aria-labelledby': 'haven-admin-role-review-title' },
      element('h3', { id: 'haven-admin-role-review-title' }, 'Confirm role change'),
      element('p', null, 'Change ' + (review.account.full_name || review.account.email) + ' (' + review.account.email + ') from ' + HAVEN_ADMIN_ROLE_LABELS[review.account.role] + ' to ' + HAVEN_ADMIN_ROLE_LABELS[review.nextRole] + '?'),
      element('p', { className: 'haven-admin-muted' }, roleDescription[review.nextRole]),
      element('div', { className: 'haven-admin-review-actions' },
        element('button', { type: 'button', className: 'haven-admin-button haven-admin-button--primary', disabled: busy, onClick: confirmChange }, busy ? 'Saving role…' : 'Confirm role change'),
        element('button', { type: 'button', className: 'haven-admin-button', disabled: busy, onClick: () => setReview(null) }, 'Cancel change'))),
    element('section', { 'aria-label': 'Account list', 'aria-busy': String(state.loading) },
      state.loading && element('div', { className: 'haven-admin-empty', role: 'status' }, 'Loading accounts…'),
      state.error && element('div', { className: 'haven-admin-error', role: 'alert' },
        element('p', null, state.error),
        element('button', { type: 'button', className: 'haven-admin-button', onClick: () => setRefresh(value => value + 1) }, 'Try again')),
      !state.loading && !state.error && state.rows.length === 0 && element('div', { className: 'haven-admin-empty' }, 'No accounts match these filters.'),
      !state.loading && !state.error && state.rows.length > 0 && element('ul', { className: 'haven-admin-accounts' }, state.rows.map(account => {
        const own = account.id === currentUser.id;
        const nextRole = drafts[account.id] || account.role;
        return element('li', { key: account.id, className: 'haven-admin-account' },
          element('div', { className: 'haven-admin-account-top' },
            element('div', { className: 'haven-admin-account-identity' },
              element('h3', null, account.full_name || 'Unnamed account'),
              element('p', { className: 'haven-admin-account-email' }, account.email),
              element('p', { className: 'haven-admin-muted' }, 'Joined ' + havenAdminDate(account.created_at, true))),
            element('span', { className: 'haven-admin-role haven-admin-role--' + account.role }, HAVEN_ADMIN_ROLE_LABELS[account.role])),
          own ? element('p', { className: 'haven-admin-own-role' }, 'Your account — role changes are protected.')
            : element('div', { className: 'haven-admin-account-controls' },
              element('div', { className: 'haven-admin-field' },
                element('label', { htmlFor: 'haven-admin-role-' + account.id }, 'Assign role'),
                element('select', { id: 'haven-admin-role-' + account.id, 'aria-label': 'Role for ' + account.email, value: nextRole, disabled: busy, onChange: event => { const value = event.target.value; setDrafts(previous => ({ ...previous, [account.id]: value })); setReview(null); setActionError(''); setNotice(''); } },
                  Object.entries(HAVEN_ADMIN_ROLE_LABELS).map(([value, label]) => element('option', { key: value, value }, label)))),
              element('button', { type: 'button', className: 'haven-admin-button', disabled: busy || nextRole === account.role, 'aria-label': 'Review change for ' + account.email, onClick: () => reviewChange(account) }, 'Review change')));
      }))),
    !state.loading && !state.error && state.total !== null && element('div', { className: 'haven-admin-pagination' },
      element('p', { className: 'haven-admin-muted', role: 'status' }, first + '–' + last + ' of ' + state.total.toLocaleString('en-PH') + ' accounts'),
      element('div', { className: 'haven-admin-pagination-buttons' },
        element('button', { type: 'button', className: 'haven-admin-button', disabled: busy || page === 0, onClick: () => { setPage(value => Math.max(0, value - 1)); setActionError(''); setNotice(''); } }, 'Previous'),
        element('button', { type: 'button', className: 'haven-admin-button', disabled: busy || last >= state.total, onClick: () => { setPage(value => value + 1); setActionError(''); setNotice(''); } }, 'Next'))),
    element('p', { className: 'haven-admin-footnote' }, 'New users register as Customers. Assign staff access only to accounts you recognize.'));
}
