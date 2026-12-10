import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, Bell, Building2, Check, Clock3, PhoneCall, Plus, Search, Settings as SettingsIcon, ShieldCheck, UserRound, Users, X } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, downloadReport } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';

function PageTitle({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><div className="eyebrow"><span /> {eyebrow}</div><h1>{title}</h1><p className="muted">{description}</p></div>{action}</div>;
}
function ErrorNotice({ error, clear }) { return error ? <div className="alert-error">{error}<button onClick={clear}><X size={15} /></button></div> : null; }

export function Employees() {
  const { user } = useAuth();
  const [users, setUsers] = useState([]);
  const [teams, setTeams] = useState([]);
  const [branches, setBranches] = useState([]);
  const [modal, setModal] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const admin = ['super_admin', 'branch_admin'].includes(user.role);
  const load = useCallback(async () => {
    const [userResult, teamResult] = await Promise.all([api.get('/users'), api.get('/teams')]);
    setUsers(userResult.data.data); setTeams(teamResult.data.data);
  }, []);
  useEffect(() => { load().catch((err) => setError(err.response?.data?.message || 'Unable to load employees')); if (user.role === 'super_admin') api.get('/branches').then(({ data }) => setBranches(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load branches')); }, [load, user.role]);
  async function create(event) {
    event.preventDefault(); setLoading(true);
    try { await api.post('/users', Object.fromEntries(new FormData(event.currentTarget))); setModal(false); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to create user'); }
    finally { setLoading(false); }
  }
  async function toggleActive(person) {
    try { await api.patch(`/users/${person._id}`, { active: !person.active }); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to update employee'); }
  }
  return <div className="page-content"><PageTitle eyebrow="PEOPLE & ACCESS" title={user.role === 'team_leader' ? 'Your team' : 'Employees'} description="Manage workspace access, teams, and employee extensions." action={admin && <button className="primary-btn" onClick={() => setModal(true)}><Plus size={17} /> Add employee</button>} /><ErrorNotice error={error} clear={() => setError('')} /><div className="panel data-panel"><div className="toolbar"><div className="toolbar-label"><Users size={17} /> {users.length} workspace members</div><span className="result-count">Extensions generated automatically</span></div><div className="table-scroll"><table><thead><tr><th>Employee</th><th>Role</th><th>Branch</th><th>Team</th><th>Extension</th><th>Status</th>{admin && <th>Action</th>}</tr></thead><tbody>{users.map((person) => <tr key={person._id}><td><div className="person-cell"><div className="mini-avatar">{person.name?.[0]}</div><span><strong>{person.name}</strong><small>{person.email}</small></span></div></td><td><span className="role-label">{person.role.replaceAll('_', ' ')}</span></td><td>{person.branch?.name || 'Organisation'}</td><td>{person.team?.name || '—'}</td><td>{person.extension || '—'}</td><td><span className={`status-pill ${person.active ? 'active' : 'inactive'}`}>{person.active ? 'Active' : 'Inactive'}</span></td>{admin && <td><button className="table-action" onClick={() => toggleActive(person)}>{person.active ? 'Deactivate' : 'Activate'}</button></td>}</tr>)}</tbody></table></div>{!users.length && <div className="empty-state"><div className="empty-icon"><Users size={20} /></div><strong>No team members</strong><span>Users in your workspace will appear here.</span></div>}</div>
    {modal && <div className="modal-backdrop"><form className="modal-card" onSubmit={create}><div className="modal-head"><div><h2>Add a team member</h2><p>Create a secure login for your workspace.</p></div><button type="button" className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button></div><div className="form-grid"><label>Full name *<input name="name" required /></label><label>Work email *<input name="email" type="email" required /></label><label>Temporary password *<input name="password" type="password" minLength="8" required /></label><label>Role *<select name="role" defaultValue="employee"><option value="employee">Employee</option>{user.role === 'super_admin' && <><option value="team_leader">Team leader</option><option value="branch_admin">Branch admin</option></>}</select></label>{user.role === 'super_admin' && <label>Branch<select name="branch" required>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}</select></label>}<label>Team<select name="team" defaultValue=""><option value="">No team</option>{teams.map((team) => <option key={team._id} value={team._id}>{team.name}</option>)}</select></label><label>Phone<input name="phone" /></label></div><div className="modal-actions"><button type="button" className="secondary-btn" onClick={() => setModal(false)}>Cancel</button><button className="primary-btn" disabled={loading}>{loading ? 'Creating…' : 'Create account'}</button></div></form></div>}
  </div>;
}

export function Branches() {
  const [branches, setBranches] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => { const { data } = await api.get('/branches'); setBranches(data.data); }, []);
  useEffect(() => { load().catch((err) => setError(err.response?.data?.message || 'Unable to load branches')); api.get('/users', { params: { role: 'branch_admin' } }).then(({ data }) => setAdmins(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load branch administrators')); }, [load]);
  async function save(event) {
    event.preventDefault(); const values = Object.fromEntries(new FormData(event.currentTarget));
    if (!values.admin) values.admin = null;
    try { if (editing) await api.patch(`/branches/${editing._id}`, values); else await api.post('/branches', values); setModal(false); setEditing(null); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to save branch'); }
  }
  async function remove(branch) {
    if (!window.confirm(`Delete ${branch.name}? This only works if its users and leads have been removed.`)) return;
    try { await api.delete(`/branches/${branch._id}`); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to delete branch'); }
  }
  return <div className="page-content"><PageTitle eyebrow="ORGANISATION" title="Branch management" description="Manage locations, administrators, and branch contact information." action={<button className="primary-btn" onClick={() => { setEditing(null); setModal(true); }}><Plus size={17} /> Add branch</button>} /><ErrorNotice error={error} clear={() => setError('')} /><div className="branch-grid">{branches.map((branch, index) => <article className="panel branch-card" key={branch._id}><div className="branch-card-top"><div className={`branch-symbol branch-color-${index % 3}`}><Building2 size={20} /></div><div className="branch-actions"><button className="table-action" onClick={() => { setEditing(branch); setModal(true); }}>Edit</button><button className="table-action danger-link" onClick={() => remove(branch)}>Delete</button></div></div><h2>{branch.name}</h2><p>{branch.location || 'Location not set'}</p><div className="branch-divider" /><div className="branch-contact"><span><small>Branch administrator</small><strong>{branch.admin?.name || 'Not assigned'}</strong></span><span><small>Contact</small><strong>{branch.email || branch.phone || 'Not set'}</strong></span></div><span className={`status-pill ${branch.active ? 'active' : 'inactive'}`}>{branch.active ? 'Operational' : 'Inactive'}</span></article>)}{!branches.length && <div className="panel empty-state"><Building2 size={22} /><strong>No branches configured</strong><span>Create your first branch to get started.</span></div>}</div>{modal && <div className="modal-backdrop"><form className="modal-card" onSubmit={save}><div className="modal-head"><div><h2>{editing ? 'Edit branch' : 'Add branch'}</h2><p>Branch data is available only to authorised users.</p></div><button type="button" className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button></div><div className="form-grid"><label>Branch name *<input name="name" required defaultValue={editing?.name} /></label><label>Location<input name="location" defaultValue={editing?.location} /></label><label>Contact email<input name="email" type="email" defaultValue={editing?.email} /></label><label>Contact phone<input name="phone" defaultValue={editing?.phone} /></label><label>Status<select name="active" defaultValue={String(editing?.active ?? true)}><option value="true">Active</option><option value="false">Inactive</option></select></label><label>Branch admin<select name="admin" defaultValue={editing?.admin?._id || ''}><option value="">Not assigned</option>{admins.filter((admin) => String(admin.branch?._id || admin.branch) === String(editing?._id)).map((admin) => <option key={admin._id} value={admin._id}>{admin.name}</option>)}</select></label></div><div className="modal-actions"><button type="button" className="secondary-btn" onClick={() => setModal(false)}>Cancel</button><button className="primary-btn">Save branch</button></div></form></div>}</div>;
}

export function Teams() {
  const { user } = useAuth();
  const [teams, setTeams] = useState([]);
  const [branches, setBranches] = useState([]);
  const [users, setUsers] = useState([]);
  const [name, setName] = useState('');
  const [branch, setBranch] = useState('');
  const [error, setError] = useState('');
  const admin = ['super_admin', 'branch_admin'].includes(user.role);
  const load = useCallback(async () => { const { data } = await api.get('/teams'); setTeams(data.data); }, []);
  useEffect(() => { load().catch((err) => setError(err.response?.data?.message || 'Unable to load teams')); if (user.role === 'super_admin') api.get('/branches').then(({ data }) => setBranches(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load branches')); if (admin) api.get('/users').then(({ data }) => setUsers(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load team members')); }, [load, user.role, admin]);
  async function create(event) {
    event.preventDefault();
    try { await api.post('/teams', { name, branch: branch || undefined }); setName(''); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to create team'); }
  }
  return <div className="page-content"><PageTitle eyebrow="PEOPLE & ACCESS" title="Teams" description="Group your agents and create clear team ownership." /><ErrorNotice error={error} clear={() => setError('')} /><div className="branch-grid">{teams.map((team, index) => <article className="panel team-card" key={team._id}><div className={`branch-symbol branch-color-${index % 3}`}><Users size={19} /></div><h2>{team.name}</h2><p>{team.branch?.name || 'Branch workspace'}</p><div className="branch-divider" /><div className="team-members"><UserRound size={16} /><span>Team lead</span><strong>{team.leader?.name || 'Not assigned'}</strong></div><div className="team-members"><Users size={16} /><span>Team members</span><strong>{users.filter((person) => String(person.team?._id || person.team) === team._id).length}</strong></div></article>)}{!teams.length && <div className="panel empty-state"><Users size={22} /><strong>No teams yet</strong><span>Create a team to organise employee workflows.</span></div>}</div>{admin && <form className="panel inline-create" onSubmit={create}><div className="inline-create-icon"><Plus size={19} /></div><div className="inline-create-label"><strong>Create a team</strong><span>Add a team to this workspace</span></div><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Team name" required />{user.role === 'super_admin' && <select value={branch} onChange={(e) => setBranch(e.target.value)} required><option value="">Select a branch</option>{branches.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select>}<button className="primary-btn">Create team</button></form>}</div>;
}

export function Calls() {
  const [calls, setCalls] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/calls').then(({ data }) => setCalls(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load call history')); }, []);
  const duration = (seconds) => seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '—';
  return <div className="page-content"><PageTitle eyebrow="VOICE WORKSPACE" title="Call history" description="A complete activity log of calls handled in your workspace." /><ErrorNotice error={error} clear={() => setError('')} /><div className="panel data-panel"><div className="toolbar"><div className="toolbar-label"><PhoneCall size={17} /> {calls.length} calls</div><span className="result-count">Latest activity first</span></div><div className="table-scroll"><table><thead><tr><th>Customer / number</th><th>Agent</th><th>Direction</th><th>Date & time</th><th>Duration</th><th>Status</th></tr></thead><tbody>{calls.map((call) => <tr key={call._id}><td><div className="person-cell"><div className="mini-avatar">{call.customer?.name?.[0] || '☎'}</div><span><strong>{call.customer?.name || call.to || call.from || 'Unknown'}</strong><small>{call.customer?.phone || 'Manual call'}</small></span></div></td><td>{call.employee?.name || '—'}</td><td><span className="direction-pill">{call.direction}</span></td><td>{new Date(call.createdAt).toLocaleString()}</td><td>{duration(call.durationSeconds)}</td><td><span className={`status-pill ${call.status}`}>{call.status}</span></td></tr>)}</tbody></table></div>{!calls.length && <div className="empty-state"><PhoneCall size={21} /><strong>No call history</strong><span>Calls handled by your workspace appear here.</span></div>}</div></div>;
}

export function Customers() {
  const [customers, setCustomers] = useState([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/customers', { params: { q: query || undefined } })
      .then(({ data }) => setCustomers(data.data))
      .catch((err) => setError(err.response?.data?.message || 'Unable to load customers'));
  }, [query]);
  return <div className="page-content">
    <PageTitle eyebrow="CUSTOMER DIRECTORY" title="Customers" description="Search and review customer records visible in your workspace." />
    <ErrorNotice error={error} clear={() => setError('')} />
    <div className="panel data-panel">
      <div className="toolbar">
        <div className="search-box"><Search size={17} /><input placeholder="Search name, phone, email, or company…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
        <span className="result-count">{customers.length} customers</span>
      </div>
      <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Company</th><th>Phone</th><th>Email</th><th>Added</th></tr></thead><tbody>{customers.map((customer) => <tr key={customer._id}><td><div className="person-cell"><div className="mini-avatar">{customer.name?.[0] || 'C'}</div><span><strong>{customer.name}</strong></span></div></td><td>{customer.company || '—'}</td><td>{customer.phone}</td><td>{customer.email || '—'}</td><td>{new Date(customer.createdAt).toLocaleDateString()}</td></tr>)}</tbody></table></div>
      {!customers.length && <div className="empty-state"><Users size={21} /><strong>No customers found</strong><span>Try a different search or add a lead.</span></div>}
    </div>
  </div>;
}

export function FollowUps() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [leads, setLeads] = useState([]);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const load = useCallback(async () => { const { data } = await api.get('/follow-ups'); setItems(data.data); }, []);
  useEffect(() => { load().catch((err) => setError(err.response?.data?.message || 'Unable to load follow-ups')); api.get('/leads').then(({ data }) => setLeads(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load leads for follow-ups')); }, [load]);
  async function create(event) {
    event.preventDefault();
    try { await api.post('/follow-ups', Object.fromEntries(new FormData(event.currentTarget))); setShowForm(false); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to create follow-up'); }
  }
  async function complete(item) {
    try { await api.patch(`/follow-ups/${item._id}`, { status: item.status === 'completed' ? 'pending' : 'completed' }); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Unable to update follow-up'); }
  }
  const pending = items.filter((item) => item.status === 'pending');
  const done = items.filter((item) => item.status === 'completed');
  return <div className="page-content"><PageTitle eyebrow="CUSTOMER CARE" title="Follow-ups" description="Keep promises visible and make sure no customer is left waiting." action={<button className="primary-btn" onClick={() => setShowForm(!showForm)}><Plus size={17} /> Schedule follow-up</button>} /><ErrorNotice error={error} clear={() => setError('')} />{showForm && <form className="panel followup-form" onSubmit={create}><label>Lead<select name="lead" required defaultValue=""><option value="">Select a lead</option>{leads.map((lead) => <option key={lead._id} value={lead._id}>{lead.customer?.name} · {lead.customer?.phone}</option>)}</select></label><label>Date & time<input name="dueAt" type="datetime-local" required /></label><label>Reminder note<input name="note" placeholder="What should happen next?" /></label><button className="primary-btn">Save follow-up</button></form>}<div className="followup-stats"><div className="panel followup-stat"><div className="metric-icon amber"><Clock3 size={18} /></div><span>Pending follow-ups</span><strong>{pending.length}</strong></div><div className="panel followup-stat"><div className="metric-icon green"><Check size={18} /></div><span>Completed</span><strong>{done.length}</strong></div></div><div className="panel data-panel"><div className="panel-heading"><div><h2>Upcoming reminders</h2><p>Ordered by the next scheduled date</p></div></div>{items.length ? <div className="followup-list">{items.map((item) => <article className={`followup-row ${item.status}`} key={item._id}><button className={`check-button ${item.status}`} aria-label={item.status === 'completed' ? 'Reopen follow-up' : 'Complete follow-up'} onClick={() => complete(item)}>{item.status === 'completed' && <Check size={15} />}</button><div className="followup-main"><strong>{item.lead?.customer?.name || 'Customer follow-up'}</strong><span>{item.note || 'No note added'} · {item.assignedTo?.name || user.name}</span></div><div className="followup-date"><strong>{new Date(item.dueAt).toLocaleDateString()}</strong><span>{new Date(item.dueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div><span className={`status-pill ${item.status}`}>{item.status}</span></article>)}</div> : <div className="empty-state"><Clock3 size={21} /><strong>No follow-ups scheduled</strong><span>Create reminders to keep customer conversations moving.</span></div>}</div></div>;
}

export function Notifications() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const load = useCallback(async () => { const { data } = await api.get('/notifications'); setItems(data.data); }, []);
  useEffect(() => { load().catch((err) => setError(err.response?.data?.message || 'Unable to load notifications')); }, [load]);
  async function markRead(item) { try { await api.patch(`/notifications/${item._id}/read`); await load(); } catch (err) { setError(err.response?.data?.message || 'Unable to update notification'); } }
  return <div className="page-content"><PageTitle eyebrow="WORKSPACE UPDATES" title="Notifications" description="Lead assignments, reminders, and activity updates for your account." /><ErrorNotice error={error} clear={() => setError('')} /><div className="panel notification-list">{items.map((item) => <article key={item._id} className={`notification-row ${item.readAt ? 'read' : ''}`}><div className="notification-icon"><Bell size={17} /></div><div><strong>{item.message}</strong><span>{item.type.replaceAll('_', ' ')} · {new Date(item.createdAt).toLocaleString()}</span></div>{!item.readAt && <button className="table-action" onClick={() => markRead(item)}>Mark read</button>}</article>)}{!items.length && <div className="empty-state"><Bell size={21} /><strong>You’re all caught up</strong><span>New assignments and activity will show up here.</span></div>}</div></div>;
}

export function Reports() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [calls, setCalls] = useState([]);
  const [branches, setBranches] = useState([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [branch, setBranch] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const params = { from: from || undefined, to: to || undefined, branch: branch || undefined };
    const [report, history] = await Promise.all([api.get('/reports', { params }), api.get('/calls', { params })]);
    setData(report.data.data); setCalls(history.data.data);
  }, [from, to, branch]);
  useEffect(() => { load().catch((err) => setError(err.response?.data?.message || 'Unable to load reports')); }, [load]);
  useEffect(() => { if (user.role === 'super_admin') api.get('/branches').then(({ data }) => setBranches(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load branches')); }, [user.role]);
  const chartData = calls.reduce((acc, call) => {
    const day = new Date(call.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const row = acc.find((item) => item.day === day);
    if (row) row.calls += 1; else acc.push({ day, calls: 1 });
    return acc;
  }, []).slice(-10);
  const stats = data?.stats;
  const dateParams = { from: from || undefined, to: to || undefined, branch: branch || undefined };
  return <div className="page-content"><PageTitle eyebrow="INSIGHTS & PERFORMANCE" title="Reports & analytics" description="Performance indicators calculated from your workspace data." action={<div className="heading-actions"><button className="secondary-btn" onClick={() => downloadReport(dateParams, 'csv').catch((err) => setError(err.response?.data?.message || 'Could not export CSV report'))}><ArrowDownToLine size={16} /> Export CSV</button><button className="secondary-btn" onClick={() => downloadReport(dateParams, 'xlsx').catch((err) => setError(err.response?.data?.message || 'Could not export Excel report'))}><ArrowDownToLine size={16} /> Export Excel</button></div>} /><ErrorNotice error={error} clear={() => setError('')} /><div className="report-filters"><label>From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>{user.role === 'super_admin' && <label>Branch<select value={branch} onChange={(event) => setBranch(event.target.value)}><option value="">All branches</option>{branches.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>}<span>Reporting period</span></div><div className="report-metrics">{[['Total calls', stats?.total], ['Answered', stats?.answered], ['Missed', stats?.missed], ['Failed', stats?.failed], ['Lead conversion', `${stats?.conversionRate ?? 0}%`], ['Avg. duration', `${Math.floor((stats?.averageDurationSeconds || 0) / 60)}m ${(stats?.averageDurationSeconds || 0) % 60}s`]].map(([label, value]) => <div className="panel report-metric" key={label}><span>{label}</span><strong>{value ?? '—'}</strong></div>)}</div><div className="report-chart-grid"><div className="panel report-chart"><div className="panel-heading"><div><h2>Calls by day</h2><p>Saved call history during the selected period</p></div></div><div className="chart-area">{chartData.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={chartData}><CartesianGrid stroke="#eef0f5" vertical={false} /><XAxis dataKey="day" axisLine={false} tickLine={false} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} /><Tooltip /><Bar dataKey="calls" fill="#5c54e8" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer> : <div className="empty-chart">Call analytics appear after calls have been handled.</div>}</div></div><div className="panel report-chart"><div className="panel-heading"><div><h2>Employee performance</h2><p>Calls and answered calls per employee</p></div></div><div className="chart-area">{data?.employeePerformance?.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={data.employeePerformance} layout="vertical" margin={{ left: 10, right: 12 }}><CartesianGrid stroke="#eef0f5" horizontal={false} /><XAxis type="number" allowDecimals={false} /><YAxis dataKey="name" type="category" width={95} tick={{ fontSize: 9 }} /><Tooltip /><Bar dataKey="calls" fill="#5c54e8" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer> : <div className="empty-chart">No employee call activity for this period.</div>}</div></div>{user.role === 'super_admin' && <div className="panel report-chart"><div className="panel-heading"><div><h2>Branch performance</h2><p>Calls handled by each branch</p></div></div><div className="chart-area">{data?.branchPerformance?.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={data.branchPerformance}><CartesianGrid stroke="#eef0f5" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 9 }} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="calls" fill="#46b385" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer> : <div className="empty-chart">No branch call activity for this period.</div>}</div></div>}<div className="panel followup-report"><div className="panel-heading"><div><h2>Follow-up outcomes</h2><p>Reminders due in the selected date range</p></div></div><div className="followup-report-stats"><div><span className="health-dot orange-dot" /> Pending<strong>{data?.followUps?.pending ?? 0}</strong></div><div><span className="health-dot green-dot" /> Completed<strong>{data?.followUps?.completed ?? 0}</strong></div></div><div className="conversion-note"><span>Converted leads</span><strong>{stats?.convertedLeads ?? 0} / {stats?.totalLeads ?? 0}</strong></div></div></div></div>;
}

export function Recordings() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/recordings').then(({ data }) => setItems(data.data)).catch((err) => setError(err.response?.status === 403 ? 'Recording access is restricted to authorised administrators.' : err.response?.data?.message || 'Unable to load recordings')); }, []);
  return <div className="page-content"><PageTitle eyebrow="GOVERNANCE" title="Call recordings" description="Mock recording metadata for calls covered by automatic recording policies." /><ErrorNotice error={error} clear={() => setError('')} /><div className="recording-notice"><ShieldCheck size={20} /><div><strong>Restricted administrator access</strong><span>Employees cannot access recordings. Audio storage is not enabled in the demo telephony provider.</span></div></div><div className="panel data-panel"><div className="table-scroll"><table><thead><tr><th>Call reference</th><th>Agent</th><th>Call date</th><th>Duration</th><th>Recording</th></tr></thead><tbody>{items.map((item) => <tr key={item._id}><td>{item.call?._id || item._id}</td><td>{item.employee?.name || '—'}</td><td>{new Date(item.startedAt || item.createdAt).toLocaleString()}</td><td>{item.durationSeconds || 0}s</td><td><span className="status-pill active">Metadata only</span></td></tr>)}</tbody></table></div>{!items.length && !error && <div className="empty-state"><PhoneCall size={21} /><strong>No recording metadata yet</strong><span>Eligible completed calls will create a mock recording record.</span></div>}</div></div>;
}

export function Settings() {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  useEffect(() => { api.get('/telephony').then(({ data }) => setConfig(data.data || {})).catch((err) => setError(err.response?.data?.message || 'Unable to load telephony settings')); }, []);
  async function save(event) {
    event.preventDefault(); setError(''); setSuccess('');
    try { const { data } = await api.put('/telephony', Object.fromEntries(new FormData(event.currentTarget))); setConfig(data.data); setSuccess('Central telephony configuration saved. Recording remains enabled.'); }
    catch (err) { setError(err.response?.data?.message || 'Unable to save telephony settings'); }
  }
  return <div className="page-content"><PageTitle eyebrow="ORGANISATION CONTROLS" title="Telephony settings" description="Configure the central voice provider and the two organisation-wide virtual numbers." /><ErrorNotice error={error} clear={() => setError('')} />{success && <div className="alert-success"><Check size={16} />{success}</div>}<div className="settings-layout"><div className="panel settings-form-panel"><div className="panel-heading"><div><h2>Central telephony</h2><p>These settings apply across every branch.</p></div><div className="panel-icon"><SettingsIcon size={18} /></div></div><form key={config?._id || 'telephony'} onSubmit={save} className="settings-form"><label>Provider<select name="provider" defaultValue={config?.provider || 'mock'}><option value="mock">Mock demo provider</option><option value="exotel">Exotel (integration ready)</option><option value="plivo">Plivo (integration ready)</option></select></label><label>Incoming virtual number *<input name="incomingNumber" required defaultValue={config?.incomingNumber} placeholder="+1 800 555 0101" /></label><label>Outgoing virtual number *<input name="outgoingNumber" required defaultValue={config?.outgoingNumber} placeholder="+1 800 555 0102" /></label><label>Provider API key (optional)<input name="apiKey" type="password" autoComplete="new-password" placeholder="Leave blank to keep current key" /></label><label>Provider API secret (optional)<input name="apiSecret" type="password" autoComplete="new-password" placeholder="Leave blank to keep current secret" /></label><div className="recording-toggle"><ShieldCheck size={18} /><div><strong>Automatic call recording</strong><span>Recording is enabled for all eligible calls.</span></div><span className="toggle-on">ON</span></div><button className="primary-btn">Save configuration</button></form></div><aside className="panel policy-panel"><div className="policy-badge"><ShieldCheck size={19} /></div><h2>Centralised by design</h2><p>MY CONNECT uses one telephony provider configuration across your organisation.</p><div className="policy-list"><div><Check size={15} /><span>Exactly one incoming number</span></div><div><Check size={15} /><span>Exactly one outgoing number</span></div><div><Check size={15} /><span>Branches cannot add accounts</span></div><div><Check size={15} /><span>Provider secrets never reach the browser</span></div></div></aside></div></div>;
}

export function Profile() {
  const { user, updateUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [message, setMessage] = useState('');
  async function submit(event) {
    event.preventDefault();
    try {
      const { data } = await api.patch('/profile', { name, phone });
      updateUser(data.data);
      setMessage('Profile updated.');
    }
    catch (err) { setMessage(err.response?.data?.message || 'Could not update profile'); }
  }
  return <div className="page-content"><PageTitle eyebrow="ACCOUNT" title="Your profile" description="Keep your contact details up to date." /><div className="panel profile-panel"><div className="profile-identity"><div className="profile-avatar">{user?.name?.[0]}</div><div><h2>{user?.name}</h2><span>{user?.email}</span></div></div><form onSubmit={submit} className="profile-form"><label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required /></label><label>Work email<input value={user?.email || ''} disabled /></label><label>Phone number<input value={phone} onChange={(e) => setPhone(e.target.value)} /></label><label>Role<input value={user?.role?.replaceAll('_', ' ') || ''} disabled /></label><label>Employee extension<input value={user?.extension || 'Not assigned'} disabled /></label>{message && <div className="profile-message">{message}</div>}<button className="primary-btn">Save profile</button></form></div></div>;
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) { event.preventDefault(); setError(''); try { await api.post('/auth/forgot-password', { email }); setSent(true); } catch (err) { setError(err.response?.data?.message || 'Unable to request a password reset right now'); } }
  return <div className="forgot-page"><div className="forgot-card"><div className="brand"><div className="brand-mark">M</div><strong>MY CONNECT</strong></div><div className="login-icon"><Bell size={22} /></div><h1>Reset your password</h1><p>Enter your work email and we’ll send password reset instructions if the account exists.</p>{error && <div className="alert-error">{error}</div>}{sent ? <div className="alert-success"><Check size={16} /> If that account exists, password reset instructions will be sent.</div> : <form onSubmit={submit} className="settings-form"><label>Work email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label><button className="primary-btn">Send reset instructions</button></form>}<a className="text-link" href="/login">Back to sign in</a></div></div>;
}
