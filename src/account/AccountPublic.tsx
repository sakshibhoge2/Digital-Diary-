import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { accountMutation, accountService } from './service';
import { ApiError } from '../services/api';
import './account.css';

export function AccountPublic({ mode }: { mode: 'forgot' | 'action' }) {
  const [link] = useState(() => {
    const p = new URLSearchParams(window.location.hash.slice(1));
    return { type: p.get('type'), token: p.get('token') ?? '' };
  });
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const [emailStatus, setEmailStatus] = useState<'checking' | 'available' | 'unconfigured' | 'error'>('checking');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (mode !== 'forgot') return;
    const controller = new AbortController();
    setEmailStatus('checking');
    accountService.emailStatus(controller.signal).then(({ emailConfigured }) => {
      if (!controller.signal.aborted) setEmailStatus(emailConfigured === true ? 'available' : 'unconfigured');
    }).catch(() => { if (!controller.signal.aborted) setEmailStatus('error'); });
    return () => controller.abort();
  }, [mode, attempt]);
  // Remove the bearer token from the address bar after capturing it in memory.
  useEffect(() => {
    if (mode === 'action' && window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [mode]);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setError(''); setBusy(true);
    try {
      if (mode === 'forgot') {
        await accountMutation('/forgot-password', { email });
        setMessage('If the address belongs to an account and email is configured, a reset link will be sent.');
      } else if (link.type === 'reset') {
        if (password !== confirm || Array.from(password).length < 15) throw new Error('Use matching passwords of at least 15 characters.');
        await accountMutation('/reset-password', { token: link.token, password, confirmPassword: confirm });
        setPassword(''); setConfirm(''); setMessage('Login password updated. Your vault passphrase and recovery key are unchanged.');
      } else if (link.type === 'verify' || link.type === 'change') {
        await accountMutation('/verify-email' + (link.type === 'change' ? '?change=1' : ''), { token: link.token });
        setMessage('Email address verified.');
      } else throw new Error('This link is invalid or expired.');
    } catch (e) { setError(e instanceof ApiError || e instanceof Error ? e.message : 'Please try again.'); }
    finally { setBusy(false); }
  }
  const valid = mode === 'forgot' ? emailStatus === 'available'
    : (['reset', 'verify', 'change'].includes(link.type ?? '') && !!link.token);
  return <main className="account-public"><section className="account-paper">
    <p className="account-eyebrow">Dear Diary</p>
    <h1>{mode === 'forgot' ? 'Forgot password' : link.type === 'reset' ? 'Reset login password' : 'Verify email'}</h1>
    <p>{mode === 'forgot' || link.type === 'reset'
      ? 'Your vault passphrase or recovery key is still required to open encrypted memories.' : 'Confirm this email address to continue.'}</p>
    {mode === 'forgot' && emailStatus === 'checking' && <p role="status">Checking email recovery availability…</p>}
    {mode === 'forgot' && emailStatus === 'unconfigured' && <p role="status">Email password recovery is unavailable on this deployment. You can change your login password while signed in. Your vault recovery key works after signing in.</p>}
    {mode === 'forgot' && emailStatus === 'error' && <p role="alert">Unable to check email recovery availability. <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>}
    {mode === 'action' && !valid && <p role="alert">This link is invalid or expired.</p>}
    {valid && !message && <form onSubmit={submit}>
      {mode === 'forgot' && <label>Email address<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
      {mode === 'action' && link.type === 'reset' && <>
        <label>New login password<input type="password" required minLength={15} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <label>Confirm password<input type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
      </>}
      <button disabled={busy}>{mode === 'forgot' ? 'Request reset link' : link.type === 'reset' ? 'Reset password' : 'Confirm email'}</button>
    </form>}
    {error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    <Link to="/login">Back to sign in</Link>
  </section></main>;
}
