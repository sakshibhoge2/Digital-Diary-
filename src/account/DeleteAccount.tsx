import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useVault } from '../hooks/useVault';
import { useAccountMutation } from './useAccountMutation';
import { clearLocalAccountData } from './localData';
import './account.css';

export function DeleteAccount() {
  const accountMutation = useAccountMutation();
  const { user, forgetSession } = useAuth(), { lock } = useVault(), navigate = useNavigate();
  const [password, setPassword] = useState(''), [typed, setTyped] = useState('');
  const [reauthenticated, setReauthenticated] = useState(false), [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function reauth(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await accountMutation('/reauth', { currentPassword: password }); setPassword(''); setReauthenticated(true); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to verify your password.'); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!user || typed !== 'DELETE MY ACCOUNT' || busy) return;
    setBusy(true); setError('');
    try {
      await accountMutation('/delete', { confirmation: typed });
      lock();
      let localCleanupFailed = false;
      try { await clearLocalAccountData(user.id, true); } catch { localCleanupFailed = true; }
      forgetSession();
      navigate('/account/deleted', { replace: true, state: { localCleanupFailed } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Deletion could not be completed. Sign in again to resume.');
      setReview(false);
    } finally { setBusy(false); }
  }
  return <main className="account-public"><section className="account-paper">
    <p className="account-eyebrow">Account & privacy</p><h1>Delete account</h1>
    <p>Deletion permanently removes your account, vault and encrypted diaries from the application. This cannot be undone.</p>
    {user?.accountState === 'deleting' && <p role="status">A previous deletion was interrupted. Verify your password to resume.</p>}
    {user?.accountState !== 'deleting' && <p><Link to="/settings?tab=backup">Download an encrypted backup first</Link> if you want to keep a copy. Keep its passphrase safe.</p>}
    <p>Infrastructure backups may retain encrypted data according to the hosting provider’s retention policy. The application cannot remove those snapshots immediately.</p>
    {!reauthenticated ? <form onSubmit={reauth}>
      <label>Current login password<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      <button disabled={busy}>Verify password</button>
    </form> : !review ? <form onSubmit={(e) => { e.preventDefault(); if (typed === 'DELETE MY ACCOUNT') setReview(true); }}>
      <label>Type DELETE MY ACCOUNT<input required autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
      <button className="danger" disabled={busy || typed !== 'DELETE MY ACCOUNT'}>Review deletion</button>
    </form> : <div className="account-callout">
      <p>Confirm permanent deletion of this account and all its application data.</p>
      <button className="danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Deleting…' : 'Permanently delete account'}</button>
      <button disabled={busy} onClick={() => setReview(false)}>Go back</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    {user?.accountState !== 'deleting' && <Link to="/settings?tab=delete">Cancel</Link>}
  </section></main>;
}
export function AccountDeleted() {
  const location = useLocation();
  return <main className="account-public"><section className="account-paper">
    <h1>Account deleted</h1><p>Your account data has been removed from the application.</p>
    {(location.state as { localCleanupFailed?: boolean } | null)?.localCleanupFailed &&
      <p role="alert">Some local recovery data could not be cleared. Remove this site’s browser storage if needed.</p>}
    <Link to="/login">Return to sign in</Link>
  </section></main>;
}
