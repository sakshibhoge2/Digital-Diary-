import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, LockKeyhole } from 'lucide-react';
import { diaryAssets } from '../../assets/images/diaryAssets';
import { downloadRecoveryKey, parseRecoveryKey } from '../../crypto/recovery';
import { vaultService } from '../../services/vaultService';

export function VaultFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="vault-desk" style={{ backgroundImage: 'url("' + diaryAssets.background + '")' }}>
      <section className="vault-paper" style={{ backgroundImage: 'url("' + diaryAssets.paper + '")' }}>
        <div className="vault-mark" aria-hidden="true"><LockKeyhole size={26} /></div>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

export function PassphraseField({ label, value, onChange, autoComplete = 'off', disabled = false }: {
  label: string; value: string; onChange: (value: string) => void;
  autoComplete?: 'off' | 'new-password' | 'current-password'; disabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return (
    <div className="vault-field">
      <label htmlFor={id}>{label}</label>
      <span className="vault-input">
        <input id={id} type={visible ? 'text' : 'password'} value={value} autoComplete={autoComplete} maxLength={1024}
          onChange={(event) => onChange(event.target.value)} disabled={disabled} required />
        <button type="button" className="visibility-toggle" aria-label={(visible ? 'Hide ' : 'Show ') + label}
          onClick={() => setVisible(!visible)} disabled={disabled}>
          {visible ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      </span>
    </div>
  );
}

export function RecoveryConfirmation({ recoveryKey, onConfirm, onCancel, pending }: {
  recoveryKey: string; onConfirm: () => void; onCancel: () => void; pending: boolean;
}) {
  const [typed, setTyped] = useState('');
  const [saved, setSaved] = useState(false);
  const [feedback, setFeedback] = useState('');
  let matches = false;
  try {
    const a = parseRecoveryKey(typed);
    const b = parseRecoveryKey(recoveryKey);
    try { matches = a.every((value, index) => value === b[index]); }
    finally { a.fill(0); b.fill(0); }
  } catch { /* Confirmation is incomplete. */ }
  async function copy() {
    try { await navigator.clipboard.writeText(recoveryKey); setFeedback('Recovery key copied.'); }
    catch { setFeedback('Copy is unavailable. Use Download or write the key down.'); }
  }
  return (
    <form className="vault-form" onSubmit={(event) => { event.preventDefault(); if (matches && saved) onConfirm(); }}>
      <p><KeyRound size={18} aria-hidden="true" /> Keep this key private and store it somewhere safe.</p>
      <output className="recovery-key">{recoveryKey}</output>
      <div className="vault-actions">
        <button type="button" onClick={() => { void copy(); }}>Copy key</button>
        <button type="button" onClick={() => downloadRecoveryKey(recoveryKey)}>Download key</button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
      <label className="vault-field">
        <span>Re-enter your recovery key</span>
        <input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" spellCheck={false} required />
      </label>
      <label className="vault-check"><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
        I have saved the recovery key somewhere safe.</label>
      <button className="submit-button" disabled={!matches || !saved || pending}>{pending ? 'Saving…' : 'Confirm and continue'}</button>
      <button className="vault-link" type="button" onClick={onCancel} disabled={pending}>Cancel</button>
    </form>
  );
}

export function VaultFooter() {
  return <div className="vault-footer"><Link to="/">Return to the desk</Link></div>;
}

export function useVaultStatus() {
  const [status, setStatus] = useState<{ exists: boolean } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setStatus(null); setError('');
    vaultService.status(controller.signal).then((result) => {
      if (!controller.signal.aborted && typeof result.exists === 'boolean') setStatus(result);
      else if (!controller.signal.aborted) setError('Unable to check your diary key.');
    }).catch(() => { if (!controller.signal.aborted) setError('Unable to check your diary key.'); });
    return () => controller.abort();
  }, [attempt]);
  return { status, error, retry: () => setAttempt((n) => n + 1) };
}

export function VaultStatusNotice({ error, retry }: { error: string; retry: () => void }) {
  return error ? <div role="alert"><p>{error}</p><button type="button" onClick={retry}>Try again</button></div>
    : <p role="status">Checking your diary key…</p>;
}

export function useVaultTask() {
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => { task.current?.abort(); }, []);
  return () => {
    task.current?.abort();
    task.current = new AbortController();
    return task.current.signal;
  };
}

export const passphraseGuidance = 'Choose a long, unique passphrase of at least 15 characters, different from your account password.';
export const recoveryWarning = 'If you lose both your diary passphrase and recovery key, your encrypted content cannot be recovered.';
