import { useState } from 'react';
import { ArrowRight, Headset, LockKeyhole, Mail } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Login() {
  const [email, setEmail] = useState('admin@myconnect.demo');
  const [password, setPassword] = useState('Connect@123');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try { await login(email, password); navigate('/', { replace: true }); }
    catch (err) { setError(err.response?.data?.message || 'Unable to sign in. Check that the API is running.'); }
    finally { setBusy(false); }
  }
  return <div className="login-page"><section className="login-visual"><div className="login-brand"><span className="brand-mark">M</span><strong>MY CONNECT</strong></div><div className="login-message"><div className="eyebrow"><span /> THE CUSTOMER CONNECTION PLATFORM</div><h1>Every conversation,<br /><em>closer to a result.</em></h1><p>One workspace for your teams, your customers, and every opportunity in between.</p><div className="login-stats"><div><strong>One</strong><span>connected workspace</span></div><i /><div><strong>Real-time</strong><span>team insights</span></div><i /><div><strong>Secure</strong><span>by design</span></div></div></div><div className="visual-foot">© 2026 MY CONNECT <span>BUILT FOR BETTER CONVERSATIONS</span></div></section><section className="login-panel"><div className="login-form-wrap"><div className="mobile-login-brand"><span className="brand-mark">M</span><strong>MY CONNECT</strong></div><div className="login-icon"><Headset size={23} /></div><h2>Welcome back</h2><p className="muted">Sign in to your MY CONNECT workspace.</p><form onSubmit={submit} className="login-form"><label>Work email<div className="input-icon"><Mail size={17} /><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></div></label><label>Password<div className="input-icon"><LockKeyhole size={17} /><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div></label><div className="form-meta"><label className="checkbox-label"><input type="checkbox" defaultChecked /> Remember me</label><a href="/forgot-password">Forgot password?</a></div>{error && <div className="form-error">{error}</div>}<button className="primary-btn login-submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}<ArrowRight size={17} /></button></form><div className="demo-box"><strong>Demo workspace</strong><p>Super Admin · admin@myconnect.demo</p><p>Password · Connect@123</p><span>Additional branch, team-lead and agent accounts are listed in README.</span></div><div className="login-security"><LockKeyhole size={14} /> Your workspace is protected with secure authentication</div><p className="login-security"><Link to="/register">Set up a new workspace</Link> · first admin only</p></div></section></div>;
}
