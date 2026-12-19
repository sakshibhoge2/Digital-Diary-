import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useVault } from '../../hooks/useVault';
import { unlockVault } from '../../crypto/keyManagement';
import { vaultService } from '../../services/vaultService';
import { PassphraseField, VaultFooter, VaultFrame, VaultStatusNotice, useVaultStatus, useVaultTask } from '../../components/vault/VaultFrame';

export function VaultUnlockPage() {
  const { user } = useAuth();
  const vault = useVault();
  const navigate = useNavigate();
  const location = useLocation();
  const requested: unknown = (location.state as { returnTo?: unknown } | null)?.returnTo;
  const returnTo = typeof requested === 'string' && (/^\/diary\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requested) ||
    /^\/settings(?:\?tab=(?:profile|security|privacy|sessions|storage|backup|preferences|delete))?$/.test(requested))
    ? requested : '/bookshelf';
  const { status, error: statusError, retry } = useVaultStatus();
  const startTask = useVaultTask();
  const [passphrase, setPassphrase] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (vault.isUnlocked) navigate(returnTo, { replace: true });
    else if (status && !status.exists) navigate('/vault/setup', { replace: true });
  }, [vault.isUnlocked, status, navigate, returnTo]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!user || pending) return;
    const signal = startTask();
    const ticket = vault.beginUnlock();
    setPending(true); setError('');
    try {
      const envelope = await vaultService.envelope(signal);
      const key = await unlockVault(user.id, envelope, passphrase, signal);
      if (signal.aborted) return;
      setPassphrase('');
      if (await vault.unlock(key, user.id, ticket)) navigate(returnTo, { replace: true });
      else setError('Your session changed. Please try again.');
    } catch {
      if (!signal.aborted) setError('Unable to unlock your diary. Check your passphrase and try again.');
    } finally { if (!signal.aborted) setPending(false); }
  }
  return (
    <VaultFrame title="Unlock your diary">
      {!status || !status.exists ? <VaultStatusNotice error={statusError} retry={retry} /> : (
        <form className="vault-form" onSubmit={submit}>
          <p>Enter your private diary passphrase to open your encrypted library.</p>
          <PassphraseField label="Diary passphrase" value={passphrase} onChange={setPassphrase} autoComplete="current-password" disabled={pending} />
          <button className="submit-button" disabled={pending}>{pending ? 'Unlocking…' : 'Unlock diary'}</button>
          <Link to="/vault/recover">Recover with a recovery key</Link>
        </form>
      )}
      {error && <p className="vault-error" role="alert">{error}</p>}
      <VaultFooter />
    </VaultFrame>
  );
}
