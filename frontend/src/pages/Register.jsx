import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const form = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await register(form.name, form.email, form.password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to create the administrator account');
    } finally {
      setBusy(false);
    }
  }

  return <div className="forgot-page"><div className="forgot-card">
    <div className="brand"><div className="brand-mark">M</div><strong>MY CONNECT</strong></div>
    <h1>Set up your workspace</h1>
    <p>Create the first Super Admin account. After setup, user accounts must be created by a workspace administrator.</p>
    {error && <div className="alert-error" role="alert">{error}</div>}
    <form onSubmit={submit} className="settings-form">
      <label>Full name<input name="name" autoComplete="name" required maxLength="100" /></label>
      <label>Work email<input name="email" type="email" autoComplete="email" required /></label>
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength="12" required /></label>
      <button className="primary-btn" disabled={busy}>{busy ? 'Creating account…' : 'Create administrator account'}</button>
    </form>
    <Link className="text-link" to="/login">Back to sign in</Link>
  </div></div>;
}
