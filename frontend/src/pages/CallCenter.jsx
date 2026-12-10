import { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Headphones, Phone, PhoneCall, PhoneOff, Search, X } from 'lucide-react';
import { io } from 'socket.io-client';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';

const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const outcomes = ['Connected', 'No answer', 'Busy', 'Call back requested', 'Wrong number'];
const leadStatuses = ['New', 'Contacted', 'Interested', 'Not Interested', 'Follow-up', 'Converted'];
export default function CallCenter() {
  const { user } = useAuth();
  const [leads, setLeads] = useState([]);
  const [calls, setCalls] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [selected, setSelected] = useState('');
  const [number, setNumber] = useState('');
  const [active, setActive] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [disposition, setDisposition] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState(false);
  const [finding, setFinding] = useState('');
  const endedCallIds = useRef(new Set());
  const refresh = useCallback(async () => {
    const [leadResult, callResult] = await Promise.all([api.get('/leads'), api.get('/calls')]);
    setLeads(leadResult.data.data); setCalls(callResult.data.data);
  }, []);
  useEffect(() => { refresh().catch((err) => setError(err.response?.data?.message || 'Unable to load call centre')); }, [refresh]);
  useEffect(() => {
    if (user?.role === 'super_admin') {
      api.get('/branches').then(({ data }) => setBranches(data.data)).catch((err) => setError(err.response?.data?.message || 'Unable to load branches'));
    }
  }, [user?.role]);
  useEffect(() => {
    const socket = io(import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000', {
      transports: ['websocket'],
      auth: { token: localStorage.getItem('my-connect-token') }
    });
    socket.on('incoming_call', (call) => setActive((current) => current || call));
    socket.on('call:update', (call) => setActive((current) => !current || current._id === call._id ? call : current));
    socket.on('call:ended', (call) => {
      endedCallIds.current.add(call._id);
      setActive((current) => current?._id === call._id ? null : current);
      setEnding(false);
      setDisposition(call);
      refresh().catch((err) => setError(err.response?.data?.message || 'Unable to refresh call history'));
    });
    return () => socket.disconnect();
  }, [refresh]);
  useEffect(() => {
    if (!active?.connectedAt) return undefined;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - new Date(active.connectedAt).getTime()) / 1000)));
    tick(); const timer = setInterval(tick, 1000); return () => clearInterval(timer);
  }, [active]);
  const visibleLeads = leads.filter((lead) => `${lead.customer?.name} ${lead.customer?.phone}`.toLowerCase().includes(finding.toLowerCase()));
  async function start() {
    const lead = leads.find((item) => item._id === selected);
    const phone = lead?.customer?.phone || number;
    if (!phone) { setError('Choose an assigned lead or enter a phone number.'); return; }
    const callBranch = lead?.branch?._id || lead?.branch || branchId;
    if (user?.role === 'super_admin' && !callBranch) { setError('Select a branch for this call.'); return; }
    setBusy(true); setError(''); setEnding(false);
    try {
      const { data } = await api.post('/calls', { phone, leadId: lead?._id, branch: callBranch });
      if (!endedCallIds.current.has(data.data._id)) {
        setActive((current) => current?._id === data.data._id ? current : data.data);
        setElapsed(0);
      }
      await refresh();
    } catch (err) { setError(err.response?.data?.message || 'Could not start call'); }
    finally { setBusy(false); }
  }
  async function end() {
    if (!active) return;
    setBusy(true);
    try { await api.post(`/calls/${active._id}/end`); setEnding(true); }
    catch (err) { setError(err.response?.data?.message || 'Could not end call'); }
    finally { setBusy(false); }
  }
  async function saveDisposition(event) {
    event.preventDefault(); setBusy(true);
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try { await api.post(`/calls/${disposition._id}/disposition`, fields); setDisposition(null); await refresh(); }
    catch (err) { setError(err.response?.data?.message || 'Could not save call disposition'); }
    finally { setBusy(false); }
  }
  const pad = (digit) => setNumber((value) => `${value}${digit}`.slice(0, 18));
  const formatTime = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return <div className="page-content"><div className="page-heading"><div><div className="eyebrow"><span /> VOICE WORKSPACE</div><h1>Call centre</h1><p className="muted">Place provider-backed calls, log outcomes, and keep every follow-up moving.</p></div><div className="call-availability"><span /> Agent phone <strong>{user?.phone || 'Not assigned'}</strong></div></div>{error && <div className="alert-error">{error}<button onClick={() => setError('')}><X size={15} /></button></div>}
    <div className="call-layout"><section className="panel dialer-panel"><div className="dialer-top"><div><span className="dialer-kicker"><span /> LIVE PROVIDER</span><h2>{active ? (active.status === 'answered' ? 'Connected' : active.direction === 'incoming' ? 'Incoming call' : 'Calling customer') : 'Place a call'}</h2><p>{active ? (active.status === 'answered' ? `Call in progress · ${formatTime(elapsed)}` : `Provider status: ${active.providerStatus || active.status}`) : 'Calls ring on your registered phone; live status is synced from the provider.'}</p></div><div className={`call-visual ${active ? 'call-visual-active' : ''}`}><div><PhoneCall size={24} /></div></div></div>
      {user?.role === 'super_admin' && <label className="call-branch-select">Call branch<select value={branchId} onChange={(event) => setBranchId(event.target.value)} disabled={!!active}><option value="">Select a branch</option>{branches.map((branch) => <option key={branch._id} value={branch._id}>{branch.name}</option>)}</select></label>}
      <div className="phone-input"><input aria-label="Phone number" value={number} onChange={(e) => { setNumber(e.target.value); setSelected(''); }} placeholder="+1 (555) 000-0000" /><button className="icon-btn" aria-label="Delete digit" onClick={() => { setNumber((value) => value.slice(0, -1)); setSelected(''); }}><Delete size={18} /></button></div>
      <div className="dial-pad">{digits.map((digit) => <button key={digit} onClick={() => pad(digit)} disabled={!!active}>{digit}<small>{digit === '2' ? 'ABC' : digit === '3' ? 'DEF' : digit === '4' ? 'GHI' : digit === '5' ? 'JKL' : digit === '6' ? 'MNO' : digit === '7' ? 'PQRS' : digit === '8' ? 'TUV' : digit === '9' ? 'WXYZ' : ''}</small></button>)}</div>
      <div className="dial-actions">{!active ? <button className="call-btn" disabled={busy} onClick={start}><Phone size={17} /> {busy ? 'Connecting…' : 'Call'}</button> : <button className="end-btn" disabled={busy || ending || ['completed', 'missed', 'failed', 'rejected'].includes(active.status)} onClick={end}><PhoneOff size={17} /> {busy || ending ? 'Hangup requested…' : 'End call'}</button>}</div>
      <div className="dialer-security"><Headphones size={14} /> Call audio uses the agent’s registered phone; final status comes from signed provider webhooks.</div></section>
      <section className="panel lead-picker"><div className="panel-heading"><div><h2>Assigned leads</h2><p>Choose a customer to get started</p></div><span className="count-badge">{leads.length}</span></div><div className="search-box lead-search"><Search size={16} /><input placeholder="Find a lead…" value={finding} onChange={(e) => setFinding(e.target.value)} /></div><div className="lead-list">{visibleLeads.map((lead) => <button className={`lead-pick ${selected === lead._id ? 'lead-pick-selected' : ''}`} key={lead._id} onClick={() => { setSelected(lead._id); setNumber(lead.customer?.phone || ''); if (lead.branch?._id || lead.branch) setBranchId(lead.branch?._id || lead.branch); }}><div className="mini-avatar">{lead.customer?.name?.[0] || 'C'}</div><span><strong>{lead.customer?.name}</strong><small>{lead.customer?.phone} · {lead.status}</small></span><Phone size={15} /></button>)}{!visibleLeads.length && <div className="empty-mini">No assigned leads to show.</div>}</div><div className="recent-calls"><div className="subheading">RECENT CALLS</div>{calls.slice(0, 4).map((call) => <div className="recent-call" key={call._id}><span className={`recent-call-icon ${call.status}`}><PhoneCall size={14} /></span><span><strong>{call.customer?.name || call.to || 'Manual call'}</strong><small>{new Date(call.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></span><small>{call.durationSeconds ? formatTime(call.durationSeconds) : call.status}</small></div>)}</div></section></div>
    {disposition && <div className="modal-backdrop"><form className="modal-card" onSubmit={saveDisposition}><div className="modal-head"><div><div className="eyebrow"><span /> CALL COMPLETE</div><h2>Log call disposition</h2><p>Capture the outcome before you move on to the next conversation.</p></div><button type="button" className="icon-btn" onClick={() => setDisposition(null)}><X size={18} /></button></div><div className="form-grid"><label>Call outcome *<select name="outcome" required defaultValue="Connected">{outcomes.map((item) => <option key={item}>{item}</option>)}</select></label><label>Customer response<input name="response" placeholder="What did the customer say?" /></label><label>Update lead status<select name="leadStatus" defaultValue="Contacted"><option value="">Keep current status</option>{leadStatuses.map((item) => <option key={item}>{item}</option>)}</select></label><label>Next follow-up<input type="datetime-local" name="nextFollowUpAt" /></label><label className="form-wide">Call remarks<textarea name="remarks" rows="3" placeholder="Add key details from the conversation" /></label></div><div className="modal-actions"><button type="button" className="secondary-btn" onClick={() => setDisposition(null)}>Skip for now</button><button className="primary-btn" disabled={busy}>{busy ? 'Saving…' : 'Save disposition'}</button></div></form></div>}
  </div>;
}
