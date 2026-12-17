import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useVault } from '../../hooks/useVault';
import { recoverVault, rotateRecoveryKey, validatePassphrase, WeakPassphraseError } from '../../crypto/keyManagement';
import type { VaultEnvelope } from '../../crypto/crypto.types';
import { vaultService } from '../../services/vaultService';
import { ApiError } from '../../services/api';
import { PassphraseField, RecoveryConfirmation, VaultFooter, VaultFrame, VaultStatusNotice,
  passphraseGuidance, recoveryWarning, useVaultStatus, useVaultTask } from '../../components/vault/VaultFrame';

export function VaultRecoveryPage() {
  const [params] = useSearchParams();
  const rotate = params.get('mode') === 'rotate';
  return <RecoveryForm key={rotate ? 'rotate' : 'recover'} rotate={rotate} />;
}

function RecoveryForm({ rotate }: { rotate: boolean }) {
  const { user } = useAuth();
  const vault = useVault();
  const navigate = useNavigate();
  const { status, error: statusError, retry } = useVaultStatus();
  const startTask = useVaultTask();
  const [recovery, setRecovery] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [stage, setStage] = useState<{
    envelope: VaultEnvelope; revision: number; recoveryKey: string; key: CryptoKey; ticket: number;
  } | null>(null);
  useEffect(() => {
    if (status && !status.exists) navigate('/vault/setup', { replace: true });
  }, [status, navigate]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!user || pending) return;
    if (!rotate && (!validatePassphrase(passphrase) || passphrase !== confirm)) {
      setError(passphrase !== confirm ? 'Passphrases do not match.' : passphraseGuidance); return;
    }
    const signal = startTask();
    const ticket = vault.beginUnlock();
    setPending(true); setError('');
    try {
      const stored = await vaultService.envelope(signal);
      if (rotate) {
        const result = await rotateRecoveryKey(user.id, stored, recovery);
        if (!signal.aborted) setStage({ ...result, revision: stored.revision, ticket });
      } else {
        const result = await recoverVault(user.id, stored, recovery, passphrase, signal);
        if (signal.aborted) return;
        if (!vault.isCurrentTicket(ticket)) return;
        await vaultService.update(user.id, result.envelope, stored.revision, signal);
        if (signal.aborted) return;
        const unlocked = await vault.unlock(result.key, user.id, ticket);
        if (signal.aborted) return;
        navigate(unlocked ? '/bookshelf' : '/vault/unlock', { replace: true });
      }
      setRecovery(''); setPassphrase(''); setConfirm('');
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof WeakPassphraseError
        ? 'Choose a longer, less predictable passphrase, such as several unrelated words.'
        : cause instanceof ApiError && cause.code === 'REVISION_CONFLICT'
          ? 'Your diary key changed. Please try again.' : 'Unable to recover the diary. Check your recovery key and try again.');
    } finally { if (!signal.aborted) setPending(false); }
  }

  async function saveRotation() {
    if (!stage || !user || pending) return;
    if (!vault.isCurrentTicket(stage.ticket)) { setStage(null); setError('Your session changed. Start rotation again.'); return; }
    const signal = startTask();
    setPending(true); setError('');
    try {
      await vaultService.update(user.id, stage.envelope, stage.revision, signal);
      if (signal.aborted) return;
      const unlocked = await vault.unlock(stage.key, user.id, stage.ticket);
      if (signal.aborted) return;
      setStage(null);
      navigate(unlocked ? '/bookshelf' : '/vault/unlock', { replace: true });
    } catch (cause) {
      if (signal.aborted) return;
      if (cause instanceof ApiError && cause.code === 'REVISION_CONFLICT') {
        setStage(null); setError('Your diary key changed. Start rotation again.');
      } else setError('Unable to save the new key. Keep it safe and try again.');
    } finally { if (!signal.aborted) setPending(false); }
  }

  return (
    <VaultFrame title={stage ? 'Save your new recovery key' : rotate ? 'Rotate recovery key' : 'Recover your diary'}>
      {!status || !status.exists ? <VaultStatusNotice error={statusError} retry={retry} /> : stage ? (
        <RecoveryConfirmation recoveryKey={stage.recoveryKey} onConfirm={() => { void saveRotation(); }}
          onCancel={() => { setStage(null); setError(''); }} pending={pending} />
      ) : (
        <form className="vault-form" onSubmit={submit}>
          <p>{rotate ? 'Enter your current recovery key to replace it. The old key remains valid until you confirm the new one.'
            : 'Use your saved recovery key to choose a new passphrase. Your existing encrypted content will keep its key.'}</p>
          <PassphraseField label="Current recovery key" value={recovery} onChange={setRecovery} disabled={pending} />
          {!rotate && <>
            <p>{passphraseGuidance}</p>
            <PassphraseField label="New diary passphrase" value={passphrase} onChange={setPassphrase} autoComplete="new-password" disabled={pending} />
            <PassphraseField label="Confirm new passphrase" value={confirm} onChange={setConfirm} autoComplete="new-password" disabled={pending} />
          </>}
          <p>{recoveryWarning}</p>
          <button className="submit-button" disabled={pending}>{pending ? 'Preparing…' : rotate ? 'Prepare new recovery key' : 'Set new passphrase'}</button>
          <Link to={rotate ? '/vault/recover' : '/vault/recover?mode=rotate'}>
            {rotate ? 'Recover with a new passphrase' : 'Rotate recovery key'}
          </Link>
          <Link to="/vault/unlock">Back to unlock</Link>
        </form>
      )}
      {error && <p className="vault-error" role="alert">{error}</p>}
      <VaultFooter />
    </VaultFrame>
  );
}
