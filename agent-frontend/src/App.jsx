import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertCircle, ArrowDownUp, BarChart3, Bell, Check, ChevronDown,
  ChevronLeft, ChevronRight, CircleHelp, Clock3, Inbox, LayoutDashboard,
  LogOut, Menu, MessageSquare, RefreshCw, Search, Send, ShieldCheck,
  Ticket, Users, X, Zap
} from 'lucide-react';
import {
  api,
  setActiveOrganization
} from './lib/api';

import OrganizationSwitcher from './components/OrganizationSwitcher';
import { supabaseConfigured } from './lib/supabase';

import {
  getCurrentSession,
  signInWithEmail,
  signOutUser,
  subscribeToAuthChanges
} from './lib/auth';
import { dateShort, dateTime, initials, n, slaState, titleCase } from './lib/format';

const STATUSES = ['open', 'in_progress', 'pending', 'resolved', 'closed'];
const PRIORITIES = ['urgent', 'high', 'medium', 'low'];

function App() {
  const [session, setSession] = useState(null);
  const [context, setContext] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [activeOrganizationId, setActiveOrganizationId] = useState(
    localStorage.getItem('agent_active_organization') || ''
  );
  const [switchingOrganization, setSwitchingOrganization] = useState(false);
  const [booting, setBooting] = useState(true);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [error, setError] = useState('');
  const [view, setView] = useState('overview');
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [noticeCount, setNoticeCount] = useState(0);

  const token = session?.access_token;
  const role = context?.organization?.role || 'support_agent';
  const isManager = ['owner', 'admin'].includes(role);

  const switchOrganization = async (organizationId) => {
  if (!organizationId || organizationId === activeOrganizationId) {
    return;
  }

  setSwitchingOrganization(true);
  setError('');

  try {
    // Verify the requested organization through the backend.
    await loadContext(session, organizationId);

    // Clear organization-specific UI state.
    setSelectedTicket(null);
    setView('overview');
    setNoticeCount(0);

  } catch (error) {
    setError(error.message || 'Unable to switch organization.');
  } finally {
    setSwitchingOrganization(false);
  }
};

  const loadContext = useCallback(async (
  activeSession,
  requestedOrganizationId = null
) => {
  if (!activeSession?.access_token) return;

  const token = activeSession.access_token;

  // Discover organizations first.
  const membershipResult = await api.organizations(token);

  const availableOrganizations =
    membershipResult.organizations || [];

  setOrganizations(availableOrganizations);

  if (!availableOrganizations.length) {
    setContext(null);
    setActiveOrganizationId('');
    localStorage.removeItem('agent_active_organization');

    throw new Error(
      'Your account does not belong to an active organization.'
    );
  }

  // Prefer explicitly requested organization.
  // Otherwise restore the previous selection if membership still exists.
  // Finally, fall back to the first available organization.
  const savedOrganizationId =
    requestedOrganizationId ||
    localStorage.getItem('agent_active_organization');

  const selectedOrganization =
    availableOrganizations.find(
      organization =>
        organization.organization_id === savedOrganizationId
    ) || availableOrganizations[0];

  const organizationId = selectedOrganization.organization_id;

  setActiveOrganization(organizationId);
  setActiveOrganizationId(organizationId);

  localStorage.setItem(
    'agent_active_organization',
    organizationId
  );

  // Backend independently verifies this membership.
  const result = await api.context(token, organizationId);

  setContext(result);

  return result;
}, []);

  useEffect(() => {
    if (!supabaseConfigured) {
      setBooting(false);
      return undefined;
    }

    let alive = true;

    // Auth events update the session only. Context loading is handled by the
    // restoration/sign-in flows below, preventing duplicate API requests.
    const unsubscribe = subscribeToAuthChanges((event, nextSession) => {
      if (!alive) return;

      setSession(nextSession || null);

      if (event === 'SIGNED_OUT' || !nextSession) {
        setContext(null);
        setOrganizations([]);
        setSelectedTicket(null);
        setNoticeCount(0);
        setActiveOrganization(null);
        setActiveOrganizationId('');
        localStorage.removeItem('agent_active_organization');
        setView('overview');
      }
    });

    const restoreSession = async () => {
      try {
        const restoredSession = await getCurrentSession();
        if (!alive) return;

        setSession(restoredSession || null);

        if (restoredSession?.access_token) {
          await loadContext(restoredSession);
        }
      } catch (restoreError) {
        if (alive) {
          setError(restoreError.message || 'Unable to restore your session.');
          setContext(null);
        }
      } finally {
        if (alive) setBooting(false);
      }
    };

    restoreSession();

    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [loadContext]);

  useEffect(() => {
    if (!token) return;
    api.unreadCount(token).then((r) => setNoticeCount(Number(r.unreadCount ?? r.count ?? 0))).catch(() => {});
  }, [token]);

  const signIn = async (event) => {
    event.preventDefault();
    setError('');
    setLoginBusy(true);

    try {
      const result = await signInWithEmail(loginEmail, loginPassword);
      const signedInSession = result?.session || result?.data?.session || null;

      if (!signedInSession?.access_token) {
        throw new Error('Authentication succeeded, but no active session was returned.');
      }

      setSession(signedInSession);
      await loadContext(signedInSession);
      setLoginPassword('');
    } catch (signInError) {
      setError(signInError.message || 'Unable to sign in.');
    } finally {
      setLoginBusy(false);
    }
  };

  const signOut = async () => {
    setError('');

    try {
      await signOutUser();
    } catch (signOutError) {
      setError(signOutError.message || 'Unable to sign out.');
    } finally {
      setSession(null);
      setContext(null);
      setOrganizations([]);
      setSelectedTicket(null);
      setNoticeCount(0);
      setActiveOrganization(null);
      setActiveOrganizationId('');
      setView('overview');
      localStorage.removeItem('agent_active_organization');
    }
  };

  const refresh = async () => {
    if (!token) return;
    setRefreshing(true); setError('');
    try {
      await loadContext(session);
      const r = await api.unreadCount(token);
      setNoticeCount(Number(r.unreadCount ?? r.count ?? 0));
    } catch (e) { setError(e.message); }
    finally { setRefreshing(false); }
  };

  if (booting) return <div className="center-screen"><div className="loader" /><span>Loading workspace…</span></div>;
  if (!supabaseConfigured) return <SetupScreen />;
  if (!session) return <LoginScreen email={loginEmail} password={loginPassword} setEmail={setLoginEmail} setPassword={setLoginPassword} onSubmit={signIn} busy={loginBusy} error={error} />;
  if (!context) return <div className="center-screen"><div className="error-card"><AlertCircle /> <h2>Organization access unavailable</h2><p>{error || 'Could not resolve your organization membership.'}</p><button className="btn primary" onClick={refresh}>Retry</button><button className="btn ghost" onClick={signOut}>Sign out</button></div></div>;

  const openTicket = (ticket) => { setSelectedTicket(ticket); setView('ticket'); setSidebarOpen(false); };
  const go = (next) => { setView(next); setSelectedTicket(null); setSidebarOpen(false); };

  return <div className="app-shell">
    <aside className={`sidebar ${sidebarOpen ? 'show' : ''}`}>
      <div className="brand"><div className="brand-mark"><Zap size={19} /></div><div><strong>omnichannel</strong><small>SUPPORT CLOUD</small></div><button className="icon-btn mobile-close" onClick={() => setSidebarOpen(false)}><X size={18}/></button></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav>
        <NavItem icon={<LayoutDashboard />} label="Overview" active={view === 'overview'} onClick={() => go('overview')} />
        <NavItem icon={<Inbox />} label="Ticket inbox" active={view === 'inbox' || view === 'ticket'} onClick={() => go('inbox')} />
        {isManager && <NavItem icon={<BarChart3 />} label="Analytics" active={view === 'analytics'} onClick={() => go('analytics')} />}
        <NavItem icon={<Bell />} label="Notifications" badge={noticeCount} active={view === 'notifications'} onClick={() => go('notifications')} />
      </nav>
      <div className="sidebar-bottom">
        <div className="secure-note"><ShieldCheck size={16}/><span>Tenant-scoped workspace<br/><small>Access controlled by your role</small></span></div>
        <button className="profile-row" onClick={signOut}><div className="avatar">{initials(context.user?.email || 'Agent')}</div><div className="profile-meta"><b>{context.user?.email || 'Signed-in agent'}</b><small>{titleCase(role)}</small></div><LogOut size={16}/></button>
      </div>
    </aside>
    {sidebarOpen && <button className="scrim" onClick={() => setSidebarOpen(false)} aria-label="Close navigation" />}
    <main className="main-area">
      <header className="topbar">
        <div className="topbar-left"><button className="icon-btn menu-btn" onClick={() => setSidebarOpen(true)}><Menu/></button><div className="breadcrumb">Workspace <span>/</span> <b>{view === 'ticket' ? 'Ticket details' : titleCase(view)}</b></div></div>
        <div className="topbar-actions"><div className="live-pill"><i/> Systems connected</div><button className="icon-btn" onClick={refresh} title="Refresh"><RefreshCw size={17} className={refreshing ? 'spin' : ''}/></button><button className="icon-btn notification-top" onClick={() => go('notifications')} title="Notifications"><Bell size={18}/>{noticeCount > 0 && <i/>}</button><div className="top-avatar">{initials(context.user?.email || 'A')}</div></div>
        <OrganizationSwitcher
  organizations={organizations}
  activeOrganizationId={activeOrganizationId}
  onChange={switchOrganization}
  disabled={switchingOrganization}
/>
      </header>
      {error && <div className="global-error"><AlertCircle size={16}/>{error}<button onClick={() => setError('')}><X size={15}/></button></div>}
      <div className="page-wrap">
        {view === 'overview' && <Overview token={token} role={role} onOpenTicket={openTicket} onNavigate={go} />}
        {view === 'inbox' && <InboxPage token={token} role={role} onOpenTicket={openTicket} />}
        {view === 'ticket' && selectedTicket && <TicketPage token={token} ticket={selectedTicket} role={role} onBack={() => go('inbox')} onChanged={(updated) => setSelectedTicket(updated)} />}
        {view === 'analytics' && <AnalyticsPage token={token} />}
        {view === 'notifications' && <NotificationsPage token={token} onOpenTicket={(t) => openTicket(t)} onCount={setNoticeCount} />}
      </div>
    </main>
  </div>;
}

function SetupScreen() {
  return <div className="center-screen"><div className="setup-card"><div className="brand-mark"><Zap/></div><h1>Configure your workspace</h1><p>Copy <code>.env.example</code> to <code>.env</code>, set your Supabase project URL, anon key, and backend API URL, then restart Vite. Your organizations are discovered automatically after sign-in.</p><div className="setup-list"><span>1. VITE_SUPABASE_URL</span><span>2. VITE_SUPABASE_ANON_KEY</span><span>3. VITE_API_BASE_URL</span></div></div></div>;
}

function LoginScreen({ email, password, setEmail, setPassword, onSubmit, busy, error }) {
  return <div className="login-layout"><div className="login-aside"><div className="brand light"><div className="brand-mark"><Zap/></div><div><strong>omnichannel</strong><small>SUPPORT CLOUD</small></div></div><div className="login-pitch"><div className="eyebrow">CUSTOMER SUPPORT, CONNECTED</div><h1>Every conversation.<br/><em>One workspace.</em></h1><p>Manage customer issues, collaborate with your team, and keep every ticket moving.</p><div className="login-stats"><div><b>Unified</b><span>ticket operations</span></div><div><b>AI-ready</b><span>support workflows</span></div><div><b>Secure</b><span>tenant isolation</span></div></div></div><div className="login-footer">OMNICHANNEL AI · AGENT WORKSPACE</div></div><div className="login-form-side"><form className="login-card" onSubmit={onSubmit}><div className="eyebrow">WELCOME BACK</div><h2>Sign in to your workspace</h2><p>Use your existing Supabase account credentials.</p><label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username" required placeholder="you@company.com"/></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required placeholder="Enter your password"/></label>{error && <div className="inline-error"><AlertCircle size={15}/>{error}</div>}<button className="btn primary full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'} <ChevronRight size={17}/></button><div className="login-footnote"><ShieldCheck size={14}/> Secured by Supabase authentication</div></form></div></div>;
}

function NavItem({ icon, label, active, badge, onClick }) {
  return <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}><span className="nav-icon">{icon}</span><span>{label}</span>{badge > 0 && <b className="nav-badge">{badge > 99 ? '99+' : badge}</b>}</button>;
}

function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function MetricCard({ label, value, detail, icon, tone = 'blue' }) {
  return <div className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><div className="metric-label">{label}</div><div className="metric-value">{n(value)}</div><div className="metric-detail">{detail}</div></div>;
}

function Overview({ token, role, onOpenTicket, onNavigate }) {
  const [overview, setOverview] = useState(null);
  const [queue, setQueue] = useState(null);
  const [workload, setWorkload] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const manager = ['owner','admin'].includes(role);
  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const [q, w, o] = await Promise.all([
        api.queue(token, { page: 1, limit: 6 }),
        manager ? Promise.resolve(null) : api.workload(token),
        manager ? api.overview(token) : Promise.resolve(null)
      ]);
      setQueue(q); setWorkload(w); setOverview(o);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }, [token, manager]);
  useEffect(() => { load(); }, [load]);
  const tickets = queue?.tickets || [];
  const summary = overview?.tickets || workload?.metrics || {};
  const total = manager ? summary.total_tickets : summary.total_assigned_tickets;
  const active = manager ? (Number(summary.open_tickets||0)+Number(summary.in_progress_tickets||0)+Number(summary.pending_tickets||0)) : summary.active_tickets;
  const resolved = manager ? summary.resolved_tickets : summary.resolved_tickets;
  const agents = overview?.agents || [];
  return <>
    <PageHeading eyebrow="YOUR SUPPORT PULSE" title="Good to see you." description="Here’s what’s happening across your support workspace." action={<button className="btn secondary" onClick={load}><RefreshCw size={15}/> Refresh data</button>}/>
    {error && <ErrorPanel message={error} retry={load}/>}
    {busy ? <LoadingPanel/> : <>
      <div className="metric-grid">
        <MetricCard label={manager ? 'Total tickets' : 'Assigned tickets'} value={total} detail="All-time ticket volume" icon={<Ticket/>}/>
        <MetricCard label="Active workload" value={active} detail="Open, in progress and pending" icon={<Activity/>} tone="violet"/>
        <MetricCard label="Urgent tickets" value={manager ? summary.active_urgent_tickets : summary.urgent_tickets} detail="Needs immediate attention" icon={<AlertCircle/>} tone="rose"/>
        <MetricCard label="Resolved tickets" value={resolved} detail="Successfully resolved" icon={<Check/>} tone="green"/>
      </div>
      <div className="content-grid">
        <section className="panel tickets-panel"><div className="panel-head"><div><h3>Priority queue</h3><p>Your most urgent active tickets</p></div><button className="text-btn" onClick={() => onNavigate('inbox')}>View inbox <ChevronRight size={15}/></button></div><TicketTable tickets={tickets} onOpen={onOpenTicket} compact/></section>
        <section className="panel workload-panel"><div className="panel-head"><div><h3>My workload</h3><p>Current assignment capacity</p></div><Users size={18} className="muted"/></div>{workload ? <><div className="workload-number">{n(workload.metrics?.active_tickets)}<small> / {n(workload.agent?.max_active_tickets)}</small></div><div className="progress-track"><div className="progress-fill" style={{width:`${Math.min(100, Number(workload.metrics?.workload_percentage||0))}%`}}/></div><div className="workload-meta"><span>{n(workload.metrics?.remaining_capacity)} slots remaining</span><b>{n(workload.metrics?.workload_percentage)}%</b></div><div className="mini-stats"><div><span>Open</span><b>{n(workload.metrics?.open_tickets)}</b></div><div><span>In progress</span><b>{n(workload.metrics?.in_progress_tickets)}</b></div><div><span>Pending</span><b>{n(workload.metrics?.pending_tickets)}</b></div></div><div className="availability"><i className={workload.agent?.availability_status || 'offline'}/><span>Availability: <b>{titleCase(workload.agent?.availability_status || 'unknown')}</b></span></div></> : <EmptyState text="No support-agent profile is available for this account."/>}</section>
      </div>
      {manager && (
        <section className="panel team-panel">
          <div className="panel-head">
            <div><h3>Team workload</h3><p>Active ticket distribution by agent</p></div>
            <button className="text-btn" onClick={() => onNavigate('analytics')}>Open analytics <ChevronRight size={15}/></button>
          </div>
          <div className="team-list">
            {agents.slice(0, 5).map((a, i) => (
              <div className="team-row" key={a.agent_id}>
                <div className="avatar soft">{initials(`Agent ${i + 1}`)}</div>
                <div className="team-name"><b>Agent {i + 1}</b><small>{(a.skills || []).slice(0, 3).join(' · ') || 'Support team member'}</small></div>
                <div className="team-progress"><div className="progress-track"><div className="progress-fill" style={{ width: `${Math.min(100, a.max_active_tickets ? a.active_tickets / a.max_active_tickets * 100 : 0)}%` }}/></div></div>
                <div className="team-count">{n(a.active_tickets)} active</div>
                <span className={`status-dot ${a.availability_status}`}/>
              </div>
            ))}
            {agents.length === 0 && <EmptyState text="No active support agents found."/>}
          </div>
        </section>
      )}
    </>}
  </>;
}

function InboxPage({ token, role, onOpenTicket }) {
  const [tickets, setTickets] = useState([]);

  const [pagination, setPagination] = useState({
    page: 1,
    total: 0,
    totalPages: 1
  });

  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [page, setPage] = useState(1);

  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  // ===================================================
  // DEBOUNCED SEARCH
  // ===================================================

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);

    return () => clearTimeout(timer);
  }, [search]);

  // ===================================================
  // SERVER-SIDE QUEUE RETRIEVAL
  // ===================================================

  const load = useCallback(async () => {
    setBusy(true);
    setError('');

    try {
      const result = await api.queue(token, {
        status,
        priority,
        search: debouncedSearch,
        page,
        limit: 20
      });

      setTickets(result.tickets || []);

      setPagination(
        result.pagination || {
          page,
          total: 0,
          totalPages: 1
        }
      );

    } catch (e) {
      setError(e.message);
      setTickets([]);

    } finally {
      setBusy(false);
    }

  }, [
    token,
    status,
    priority,
    debouncedSearch,
    page
  ]);

  useEffect(() => {
    load();
  }, [load]);

  // ===================================================
  // RENDER
  // ===================================================

  return (
    <>
      <PageHeading
        eyebrow="CUSTOMER SUPPORT"
        title="Ticket inbox"
        description="Triage, prioritize, and resolve customer issues."
        action={
          <div className="count-chip">
            <Inbox size={15} />
            {n(pagination.total)} tickets
          </div>
        }
      />

      <section className="panel inbox-panel">

        <div className="filters-row">

          <div className="search-box">
            <Search size={16} />

            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tickets, customer, or ID…"
              aria-label="Search tickets"
            />

            {search && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Clear search"
                onClick={() => setSearch('')}
              >
                <X size={15} />
              </button>
            )}
          </div>

          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>

            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {titleCase(s)}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All priorities</option>

            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {titleCase(p)}
              </option>
            ))}
          </select>

          <button
            className="icon-btn bordered"
            onClick={load}
            title="Refresh tickets"
            disabled={busy}
          >
            <RefreshCw
              size={16}
              className={busy ? 'spin' : ''}
            />
          </button>

        </div>

        {debouncedSearch && (
          <div className="search-summary">
            Searching all accessible tickets for:
            {' '}
            <strong>{debouncedSearch}</strong>
          </div>
        )}

        {error && (
          <ErrorPanel
            message={error}
            retry={load}
          />
        )}

        {busy ? (
          <LoadingPanel />
        ) : (
          <TicketTable
            tickets={tickets}
            onOpen={onOpenTicket}
          />
        )}

        <div className="pagination">

          <span>
            Page {pagination.page || page}
            {' '}of{' '}
            {Math.max(1, pagination.totalPages || 1)}
            {' '}·{' '}
            {n(pagination.total)} results
          </span>

          <div>

            <button
              className="icon-btn bordered"
              disabled={busy || page <= 1}
              onClick={() => setPage((p) => p - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft size={16} />
            </button>

            <button
              className="icon-btn bordered"
              disabled={
                busy ||
                page >= (pagination.totalPages || 1)
              }
              onClick={() => setPage((p) => p + 1)}
              aria-label="Next page"
            >
              <ChevronRight size={16} />
            </button>

          </div>

        </div>

      </section>
    </>
  );
}

function TicketTable({ tickets = [], onOpen, compact = false }) {
  if (!tickets.length) return <EmptyState text="No tickets match this view."/>;
  return <div className="table-wrap"><table><thead><tr><th>Ticket</th><th>Customer</th><th>Priority</th><th>Status</th><th>{compact ? 'Updated' : 'Created'}</th><th>SLA</th><th/></tr></thead><tbody>{tickets.map(t=><tr key={t.id} onClick={()=>onOpen(t)} className="click-row"><td><div className="ticket-title">{t.title || 'Untitled ticket'}</div><small className="muted mono">#{String(t.id).slice(0,8)}</small></td><td>{t.customer_identifier || 'Unknown customer'}</td><td><span className={`priority ${t.priority||'medium'}`}><i/>{titleCase(t.priority||'medium')}</span></td><td><span className={`status-pill ${t.status||'open'}`}>{titleCase(t.status||'open')}</span></td><td>{dateShort(compact ? (t.updated_at || t.created_at) : t.created_at)}</td><td><span className={`sla ${slaState(t).replace(' ','-')}`}>{slaState(t)}</span></td><td><ChevronRight size={16} className="muted"/></td></tr>)}</tbody></table></div>;
}

function TicketPage({
  token,
  ticket: initialTicket,
  role,
  onBack,
  onChanged
}) {
  const [ticket, setTicket] = useState(initialTicket);

  const [details, setDetails] = useState(null);

  const [conversation, setConversation] = useState(null);

  const [comments, setComments] = useState([]);

  const [statusHistory, setStatusHistory] = useState([]);

  const [messages, setMessages] = useState([]);

  const [status, setStatus] = useState(
    initialTicket.status || 'open'
  );

  const [busy, setBusy] = useState(true);

  const [conversationBusy, setConversationBusy] = useState(true);

  const [error, setError] = useState('');

  const [conversationError, setConversationError] = useState('');

  const [comment, setComment] = useState('');

  const [saving, setSaving] = useState(false);

  // =================================================
  // LOAD TICKET DETAILS
  // =================================================

  const loadDetails = useCallback(async () => {
    setBusy(true);
    setError('');

    try {
      const result = await api.ticket(
        token,
        initialTicket.id
      );

      const ticketData = result.ticket || result;

      setDetails(result);

      setTicket(ticketData);

      setStatus(ticketData.status || 'open');

      setComments(result.comments || []);

      setStatusHistory(result.statusHistory || []);

    } catch (e) {
      setError(e.message);

    } finally {
      setBusy(false);
    }
  }, [token, initialTicket.id]);

  // =================================================
  // LOAD CONVERSATION
  // =================================================

  const loadConversation = useCallback(async () => {
    setConversationBusy(true);

    setConversationError('');

    try {
      const result = await api.conversation(
        token,
        initialTicket.id,
        100
      );

      setConversation(result.conversation || null);

      setMessages(result.messages || []);

    } catch (e) {
      setConversation(null);

      setMessages([]);

      setConversationError(e.message);

    } finally {
      setConversationBusy(false);
    }
  }, [token, initialTicket.id]);

  // =================================================
  // INITIAL LOAD
  // =================================================

  const load = useCallback(async () => {
    await Promise.all([
      loadDetails(),
      loadConversation()
    ]);
  }, [
    loadDetails,
    loadConversation
  ]);

  useEffect(() => {
    load();
  }, [load]);

  // =================================================
  // UPDATE TICKET STATUS
  // =================================================

  const changeStatus = async () => {
    if (status === ticket.status) {
      return;
    }

    setSaving(true);

    setError('');

    try {
      await api.updateStatus(
        token,
        ticket.id,
        status,
        'Updated from agent workspace'
      );

      await loadDetails();

      onChanged({
        ...ticket,
        status
      });

    } catch (e) {
      setError(e.message);

    } finally {
      setSaving(false);
    }
  };

  // =================================================
  // ADD INTERNAL COMMENT
  // =================================================

  const sendComment = async (e) => {
    e.preventDefault();

    const body = comment.trim();

    if (!body) {
      return;
    }

    setSaving(true);

    setError('');

    try {
      await api.addComment(
        token,
        ticket.id,
        body
      );

      setComment('');

      await loadDetails();

    } catch (e) {
      setError(e.message);

    } finally {
      setSaving(false);
    }
  };

  // =================================================
  // DERIVED DATA
  // =================================================

  const customer =
    conversation?.customer_identifier ||
    ticket.customer_identifier ||
    'Unknown customer';

  const channel =
    conversation?.channel_type ||
    ticket.channel_type ||
    'Unknown';

  // =================================================
  // RENDER
  // =================================================

  return (
    <>
      <div className="detail-top">

        <button
          className="back-btn"
          onClick={onBack}
        >
          <ChevronLeft size={17} />
          Back to inbox
        </button>

        <span className="mono muted">
          TICKET / {String(ticket.id).slice(0, 8)}
        </span>

      </div>

      <PageHeading
        eyebrow="TICKET WORKSPACE"
        title={ticket.title || 'Ticket details'}
        description={`Created ${dateTime(ticket.created_at)} · Customer ${customer}`}
        action={
          <span className={`status-pill ${ticket.status}`}>
            {titleCase(ticket.status)}
          </span>
        }
      />

      {error && (
        <ErrorPanel
          message={error}
          retry={loadDetails}
        />
      )}

      {busy ? (
        <LoadingPanel />
      ) : (
        <div className="detail-grid">

          <div className="detail-main">

            {/* ===================================== */}
            {/* CUSTOMER CONVERSATION */}
            {/* ===================================== */}

            <section className="panel">

              <div className="panel-head">

                <div>
                  <h3>Conversation timeline</h3>

                  <p>
                    Customer and assistant messages linked to this ticket
                  </p>
                </div>

                <MessageSquare
                  size={18}
                  className="muted"
                />

              </div>

              {conversationBusy ? (
                <LoadingPanel />
              ) : conversationError ? (
                <ErrorPanel
                  message={conversationError}
                  retry={loadConversation}
                />
              ) : !conversation ? (
                <EmptyState
                  text="This ticket does not have a linked conversation."
                />
              ) : messages.length === 0 ? (
                <EmptyState
                  text="No messages are available in this conversation."
                />
              ) : (
                <div className="timeline">

                  {messages.map((message) => (

                    <div
                      className={`message-row ${message.sender_type || 'message'}`}
                      key={message.id}
                    >

                      <div className="message-avatar">
                        {initials(message.sender_type || 'C')}
                      </div>

                      <div className="message-body">

                        <div className="message-meta">

                          <b>
                            {titleCase(
                              message.sender_type || 'message'
                            )}
                          </b>

                          <span>
                            {dateTime(message.created_at)}
                          </span>

                        </div>

                        <p>{message.content}</p>

                      </div>

                    </div>

                  ))}

                </div>
              )}

              {conversation && (
                <div className="conversation-footer">

                  <span className="muted">
                    Showing {messages.length} messages
                  </span>

                  <button
                    className="text-btn"
                    onClick={loadConversation}
                    disabled={conversationBusy}
                  >
                    <RefreshCw size={14} />
                    Refresh conversation
                  </button>

                </div>
              )}

            </section>

            {/* ===================================== */}
            {/* INTERNAL NOTES */}
            {/* ===================================== */}

            <section className="panel">

              <div className="panel-head">

                <div>
                  <h3>Internal notes & comments</h3>

                  <p>
                    Private notes for the support team
                  </p>
                </div>

              </div>

              <div className="comment-list">

                {comments.map((item) => (

                  <div
                    className="comment-item"
                    key={item.id}
                  >

                    <div className="comment-avatar">
                      {initials(item.author_type || 'A')}
                    </div>

                    <div>

                      <div className="message-meta">

                        <b>
                          {titleCase(
                            item.author_type || 'agent'
                          )}
                        </b>

                        <span>
                          {dateTime(item.created_at)}
                        </span>

                      </div>

                      <p>{item.body}</p>

                    </div>

                  </div>

                ))}

                {!comments.length && (
                  <p className="muted empty-inline">
                    No internal notes have been added yet.
                  </p>
                )}

              </div>

              <form
                className="comment-form"
                onSubmit={sendComment}
              >

                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Add an internal note…"
                  rows="3"
                  maxLength={10000}
                />

                <button
                  className="btn primary"
                  disabled={saving || !comment.trim()}
                >
                  <Send size={15} />

                  {saving ? 'Saving…' : 'Add note'}
                </button>

              </form>

            </section>

            {/* ===================================== */}
            {/* STATUS HISTORY */}
            {/* ===================================== */}

            <section className="panel">

              <div className="panel-head">

                <div>
                  <h3>Status history</h3>

                  <p>
                    Recorded ticket lifecycle transitions
                  </p>
                </div>

                <History
                  size={18}
                  className="muted"
                />

              </div>

              {statusHistory.length === 0 ? (
                <EmptyState
                  text="No status history is available."
                />
              ) : (
                <div className="history-list">

                  {[...statusHistory].reverse().map((item) => (

                    <div
                      className="history-item"
                      key={item.id}
                    >

                      <div className="history-marker" />

                      <div className="history-content">

                        <div className="message-meta">

                          <b>
                            {titleCase(item.previous_status || 'created')}
                            {' → '}
                            {titleCase(item.new_status)}
                          </b>

                          <span>
                            {dateTime(item.created_at)}
                          </span>

                        </div>

                        {item.note && (
                          <p>{item.note}</p>
                        )}

                      </div>

                    </div>

                  ))}

                </div>
              )}

            </section>

          </div>

          {/* ======================================= */}
          {/* TICKET SIDEBAR */}
          {/* ======================================= */}

          <aside className="detail-side">

            <section className="panel">

              <div className="panel-head">

                <div>
                  <h3>Ticket controls</h3>

                  <p>
                    Ticket information and lifecycle
                  </p>
                </div>

              </div>

              <label className="field-label">

                Status

                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >

                  {STATUSES.map((value) => (

                    <option
                      key={value}
                      value={value}
                    >
                      {titleCase(value)}
                    </option>

                  ))}

                </select>

              </label>

              <button
                className="btn primary full"
                disabled={
                  saving ||
                  status === ticket.status
                }
                onClick={changeStatus}
              >
                {saving ? 'Saving…' : 'Update status'}
              </button>

              <div className="side-divider" />

              <InfoLine
                label="Priority"
                value={titleCase(ticket.priority || 'medium')}
              />

              <InfoLine
                label="Created"
                value={dateTime(ticket.created_at)}
              />

              <InfoLine
                label="Last updated"
                value={dateTime(ticket.updated_at)}
              />

              <InfoLine
                label="SLA state"
                value={slaState(ticket)}
              />

              <InfoLine
                label="Channel"
                value={titleCase(channel)}
              />

              <InfoLine
                label="Assigned agent"
                value={ticket.assigned_agent_id
                  ? String(ticket.assigned_agent_id).slice(0, 8)
                  : 'Unassigned'
                }
              />

            </section>

            {/* ===================================== */}
            {/* CUSTOMER CONTEXT */}
            {/* ===================================== */}

            <section className="panel">

              <div className="panel-head">

                <div>
                  <h3>Customer context</h3>

                  <p>
                    Linked conversation metadata
                  </p>
                </div>

              </div>

              <div className="customer-card">

                <div className="customer-avatar">
                  {initials(customer)}
                </div>

                <b>{customer}</b>

                <small>
                  Customer identifier
                </small>

              </div>

              <InfoLine
                label="Conversation"
                value={
                  conversation?.id
                    ? String(conversation.id).slice(0, 8)
                    : 'Not linked'
                }
              />

              <InfoLine
                label="Conversation status"
                value={titleCase(conversation?.status || '—')}
              />

              <InfoLine
                label="Messages loaded"
                value={messages.length}
              />

            </section>

          </aside>

        </div>
      )}

    </>
  );
}

function InfoLine({label,value}) { return <div className="info-line"><span>{label}</span><b>{value || '—'}</b></div>; }

function AnalyticsPage({ token }) {
  const [data,setData]=useState(null); const [busy,setBusy]=useState(true); const [error,setError]=useState('');
  const load=useCallback(async()=>{setBusy(true);setError('');try{setData(await api.overview(token))}catch(e){setError(e.message)}finally{setBusy(false)}},[token]);
  useEffect(()=>{load()},[load]);
  const t=data?.tickets||{}; const total=Number(t.total_tickets||0);
  const bars=[['Open',t.open_tickets,'open'],['In progress',t.in_progress_tickets,'in_progress'],['Pending',t.pending_tickets,'pending'],['Resolved',t.resolved_tickets,'resolved'],['Closed',t.closed_tickets,'closed']];
  return <><PageHeading eyebrow="OPERATIONAL INTELLIGENCE" title="Support analytics" description="A live snapshot of ticket volume, status distribution, and team capacity." action={<button className="btn secondary" onClick={load}><RefreshCw size={15}/> Refresh</button>}/>{error&&<ErrorPanel message={error} retry={load}/ >}{busy?<LoadingPanel/>:<><div className="metric-grid three"><MetricCard label="Total tickets" value={total} detail="All recorded tickets" icon={<Ticket/>}/><MetricCard label="Active urgent" value={t.active_urgent_tickets} detail="Open urgent tickets" icon={<AlertCircle/>} tone="rose"/><MetricCard label="Resolved" value={t.resolved_tickets} detail="Tickets marked resolved" icon={<Check/>} tone="green"/></div><div className="content-grid analytics-grid"><section className="panel"><div className="panel-head"><div><h3>Ticket status distribution</h3><p>Current status breakdown</p></div><BarChart3 size={18} className="muted"/></div><div className="bar-chart">{bars.map(([label,value,key])=><div className="bar-row" key={key}><span>{label}</span><div className="bar-track"><div className={`bar-fill ${key}`} style={{width:`${total?Math.max(1,Number(value||0)/total*100):0}%`}}/></div><b>{n(value)}</b></div>)}</div><div className="chart-footnote">Percentages are calculated from the live organization ticket summary.</div></section><section className="panel"><div className="panel-head"><div><h3>Agent capacity</h3><p>Active tickets compared with configured limits</p></div><Users size={18} className="muted"/></div><div className="agent-capacity">{(data?.agents||[]).map((a,i)=><div className="capacity-row" key={a.agent_id}><div className="capacity-head"><b>Agent {i+1}</b><span>{n(a.active_tickets)} / {n(a.max_active_tickets)}</span></div><div className="progress-track"><div className="progress-fill" style={{width:`${Math.min(100,a.max_active_tickets? a.active_tickets/a.max_active_tickets*100:0)}%`}}/></div><small>{titleCase(a.availability_status)} · {n(a.resolved_tickets)} resolved</small></div>)}{!(data?.agents||[]).length&&<EmptyState text="No agent capacity records available."/>}</div></section></div><div className="analytics-timestamp">Snapshot generated {dateTime(data?.generatedAt)}</div></>}</>;
}

function NotificationsPage({token,onCount,onOpenTicket}) {
  const [items,setItems]=useState([]);const [busy,setBusy]=useState(true);const [error,setError]=useState('');
  const load=useCallback(async()=>{setBusy(true);setError('');try{const r=await api.notifications(token,{page:1,limit:50});setItems(r.notifications||r.items||[]);onCount(Number(r.unreadCount??items.filter(x=>!x.read_at).length))}catch(e){setError(e.message)}finally{setBusy(false)}},[token,onCount]);
  useEffect(()=>{load()},[load]);
  const markOne=async(id)=>{try{await api.markRead(token,id);setItems(prev=>prev.map(x=>x.id===id?{...x,read_at:new Date().toISOString()}:x));onCount(c=>Math.max(0,c-1))}catch(e){setError(e.message)}};
  const markAll=async()=>{try{await api.markAllRead(token);setItems(prev=>prev.map(x=>({...x,read_at:x.read_at||new Date().toISOString()})));onCount(0)}catch(e){setError(e.message)}};
  return <><PageHeading eyebrow="ACTIVITY CENTER" title="Notifications" description="Stay on top of escalations and important ticket events." action={<button className="btn secondary" onClick={markAll}><Check size={15}/> Mark all read</button>}/>{error&&<ErrorPanel message={error} retry={load}/ >}<section className="panel notification-panel">{busy?<LoadingPanel/>:items.length?items.map(item=><div className={`notification-item ${item.read_at?'read':''}`} key={item.id}><div className="notification-icon"><Bell size={17}/></div><div className="notification-content"><b>{item.title}</b><p>{item.body}</p><small>{dateTime(item.created_at)}</small></div><div className="notification-actions">{!item.read_at&&<button className="text-btn" onClick={()=>markOne(item.id)}>Mark read</button>}</div></div>):<EmptyState text="You're all caught up. No notifications yet."/>}</section></>;
}

function LoadingPanel(){return <div className="loading-panel"><div className="loader"/><span>Loading workspace data…</span></div>}
function EmptyState({text}){return <div className="empty-state"><CircleHelp size={22}/><span>{text}</span></div>}
function ErrorPanel({message,retry}){return <div className="error-panel"><AlertCircle size={17}/><span>{message}</span>{retry&&<button className="text-btn" onClick={retry}>Retry</button>}</div>}

export default App;
