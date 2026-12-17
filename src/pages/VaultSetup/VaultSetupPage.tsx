import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useVault } from '../../hooks/useVault';
import { createVault, validatePassphrase, WeakPassphraseError } from '../../crypto/keyManagement';
import { vaultService } from '../../services/vaultService';
import { ApiError } from '../../services/api';
import { PassphraseField, RecoveryConfirmation, VaultFooter, VaultFrame, VaultStatusNotice,
  passphraseGuidance, recoveryWarning, useVaultStatus, useVaultTask } from '../../components/vault/VaultFrame';

export function VaultSetupPage() {
  const { user } = useAuth();
  const vault = useVault();
  const navigate = useNavigate();
  const { status, error: statusError, retry } = useVaultStatus();
  const startTask = useVaultTask();
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [stage, setStage] = useState<(Awaited<ReturnType<typeof createVault>> & { ticket: number }) | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (status?.exists) navigate(vault.isUnlocked ? '/bookshelf' : '/vault/unlock', { replace: true });
  }, [status, vault.isUnlocked, navigate]);

  async function prepare(event: FormEvent) {
    event.preventDefault();
    if (!user || pending) return;
    if (!validatePassphrase(passphrase)) { setError(passphraseGuidance); return; }
    if (passphrase !== confirm) { setError('Passphrases do not match.'); return; }
    const signal = startTask();
    const ticket = vault.beginUnlock();
    setError(''); setPending(true);
    try {
      const result = await createVault(user.id, passphrase, signal);
      if (!signal.aborted) { setStage({ ...result, ticket }); setPassphrase(''); setConfirm(''); }
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof WeakPassphraseError
        ? 'Choose a longer, less predictable passphrase, such as several unrelated words.'
        : 'Unable to prepare your diary key. Use a secure browser connection and try again.');
    } finally { if (!signal.aborted) setPending(false); }
  }
  async function save() {
    if (!stage || !user || pending) return;
    if (!vault.isCurrentTicket(stage.ticket)) { setStage(null); setError('Your session changed. Start setup again.'); return; }
    const signal = startTask();
    setPending(true); setError('');
    try {
      await vaultService.setup(user.id, stage.envelope, signal);
      if (signal.aborted) return;
      const unlocked = await vault.unlock(stage.key, user.id, stage.ticket);
      if (signal.aborted) return;
      setStage(null);
      navigate(unlocked ? '/bookshelf' : '/vault/unlock', { replace: true });
    } catch (cause) {
      if (signal.aborted) return;
      if (cause instanceof ApiError && cause.code === 'VAULT_EXISTS') {
        setStage(null); navigate('/vault/unlock', { replace: true });
      } else setError('Unable to save the diary key. Please try again.');
    } finally { if (!signal.aborted) setPending(false); }
  }
  return (
    <VaultFrame title={stage ? 'Save your recovery key' : 'Create your private diary key'}>
      {!status || status.exists ? <VaultStatusNotice error={statusError} retry={retry} /> : stage ? (
        <RecoveryConfirmation recoveryKey={stage.recoveryKey} onConfirm={() => { void save(); }}
          onCancel={() => { setStage(null); setError(''); }} pending={pending} />
      ) : (
        <form className="vault-form" onSubmit={prepare}>
          <p>Your diary is encrypted on this device. Your account password and diary passphrase are separate.</p>
          <p>{passphraseGuidance}</p>
          <PassphraseField label="Diary passphrase" value={passphrase} onChange={setPassphrase} autoComplete="new-password" disabled={pending} />
          <PassphraseField label="Confirm diary passphrase" value={confirm} onChange={setConfirm} autoComplete="new-password" disabled={pending} />
          <p>{recoveryWarning}</p>
          <button className="submit-button" disabled={pending}>{pending ? 'Preparing your key…' : 'Prepare recovery key'}</button>
        </form>
      )}
      {error && <p className="vault-error" role="alert">{error}</p>}
      <VaultFooter />
    </VaultFrame>
  );
}
