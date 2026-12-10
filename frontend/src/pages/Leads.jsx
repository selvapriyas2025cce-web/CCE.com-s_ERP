import { useCallback, useEffect, useState } from 'react';
import { FileUp, Plus, Search, X } from 'lucide-react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';

const statuses = ['New', 'Contacted', 'Interested', 'Not Interested', 'Follow-up', 'Converted'];
export default function Leads() {
  const { user } = useAuth();
  const [leads, setLeads] = useState([]);
  const [users, setUsers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [modal, setModal] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const { data } = await api.get('/leads', { params: { q: query || undefined, status: status || undefined } }); setLeads(data.data); }, [query, status]);
  useEffect(() => { load().catch((err) => setError(err.response?.data?.message || 'Could not load leads')); }, [load]);
  useEffect(() => {
    if (user.role !== 'employee') api.get('/users').then(({ data }) => setUsers(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load employee list'));
    if (user.role === 'super_admin') api.get('/branches').then(({ data }) => { setBranches(data.data); setSelectedBranch(data.data[0]?._id || ''); }).catch((err) => setError(err.response?.data?.message || 'Unable to load branches'));
  }, [user.role]);
  async function create(event) {
    event.preventDefault(); setBusy(true); setError('');
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try { await api.post('/leads', form); setModal(false); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Could not create lead'); }
    finally { setBusy(false); }
  }
  async function update(id, fields) {
    try { await api.patch(`/leads/${id}`, fields); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Could not update lead'); }
  }
  async function importFile(event) {
    const file = event.target.files?.[0]; if (!file) return;
    const form = new FormData(); form.append('file', file);
    if (user.role === 'super_admin') form.append('branch', selectedBranch);
    try { const { data } = await api.post('/leads/import', form); setError(''); window.alert(`${data.data.imported} leads imported · ${data.data.skipped} rows skipped`); await load(); }
    catch (err) { setError(err.response?.data?.message || 'Lead import failed'); }
    finally { event.target.value = ''; }
  }
  return <div className="page-content"><div className="page-heading"><div><div className="eyebrow"><span /> CUSTOMER RELATIONSHIPS</div><h1>{user.role === 'employee' ? 'My leads' : 'Leads & opportunities'}</h1><p className="muted">Manage customer conversations, ownership, and next steps.</p></div><div className="heading-actions">{user.role !== 'employee' && <label className="secondary-btn file-button"><FileUp size={16} /> Import leads<input type="file" accept=".xlsx,.csv" onChange={importFile} /></label>}<button className="primary-btn" onClick={() => setModal(true)}><Plus size={17} /> Add lead</button></div></div>
    {error && <div className="alert-error">{error}<button onClick={() => setError('')}><X size={15} /></button></div>}
    <div className="panel data-panel"><div className="toolbar"><div className="search-box"><Search size={17} /><input placeholder="Search name, phone, company…" value={query} onChange={(e) => setQuery(e.target.value)} /></div><select className="select-control" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{statuses.map((item) => <option key={item}>{item}</option>)}</select>{user.role === 'super_admin' && <select className="select-control" aria-label="Branch for lead import" value={selectedBranch} onChange={(event) => setSelectedBranch(event.target.value)}><option value="">Select import branch</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}</select>}<span className="result-count">{leads.length} records</span></div>
      <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Company</th><th>Phone</th><th>Owner</th>{user.role !== 'employee' && <th>Assign to</th>}<th>Status</th><th>Updated</th></tr></thead><tbody>{leads.map((lead) => <tr key={lead._id}><td><div className="person-cell"><div className="mini-avatar">{lead.customer?.name?.[0] || 'C'}</div><span><strong>{lead.customer?.name}</strong><small>{lead.customer?.email || 'Customer lead'}</small></span></div></td><td>{lead.customer?.company || '—'}</td><td>{lead.customer?.phone}</td><td>{lead.assignedTo?.name || 'Unassigned'}</td>{user.role !== 'employee' && <td><select className="select-control" aria-label={`Assign ${lead.customer?.name || 'lead'}`} value={lead.assignedTo?._id || ''} onChange={(event) => update(lead._id, { assignedTo: event.target.value || null })}><option value="">Unassigned</option>{users.filter((item) => item.role === 'employee' && (user.role !== 'super_admin' || String(item.branch?._id || item.branch) === String(lead.branch?._id))).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></td>}<td><select className={`status-select ${lead.status?.toLowerCase().replaceAll(' ', '-')}`} value={lead.status} onChange={(e) => update(lead._id, { status: e.target.value })}>{statuses.map((item) => <option key={item}>{item}</option>)}</select></td><td>{new Date(lead.updatedAt).toLocaleDateString()}</td></tr>)}</tbody></table></div>
      {!leads.length && <div className="empty-state"><div className="empty-icon"><Search size={21} /></div><strong>No matching leads</strong><span>Try a different search or create a new customer lead.</span></div>}</div>
    {modal && <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setModal(false)}><form className="modal-card" onSubmit={create}><div className="modal-head"><div><h2>Create a lead</h2><p>Add a customer and create their first opportunity.</p></div><button type="button" className="icon-btn" onClick={() => setModal(false)}><X size={18} /></button></div><div className="form-grid"><label>Customer name *<input name="name" required placeholder="e.g. Priya Sharma" /></label><label>Phone number *<input name="phone" required placeholder="+91 98765 43210" /></label><label>Email<input name="email" type="email" placeholder="name@company.com" /></label><label>Company<input name="company" placeholder="Company name" /></label>{user.role === 'super_admin' && <label>Branch *<select name="branch" required value={selectedBranch} onChange={(event) => setSelectedBranch(event.target.value)}><option value="">Select a branch</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}</select></label>}<label>Initial status<select name="status" defaultValue="New">{statuses.map((item) => <option key={item}>{item}</option>)}</select></label>{user.role !== 'employee' && <label>Assign to<select name="assignedTo" defaultValue=""><option value="">Unassigned</option>{users.filter((item) => item.role === 'employee' && (user.role !== 'super_admin' || String(item.branch?._id) === selectedBranch)).map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}</select></label>}<label className="form-wide">Notes<textarea name="notes" rows="3" placeholder="Add context for the first conversation" /></label></div><div className="modal-actions"><button type="button" className="secondary-btn" onClick={() => setModal(false)}>Cancel</button><button className="primary-btn" disabled={busy}>{busy ? 'Saving…' : 'Create lead'}</button></div></form></div>}
  </div>;
}
