import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useVault } from '../hooks/useVault';
import { decryptText, encryptText } from '../crypto/encryption';
import { changeVaultPassphrase, validatePassphrase } from '../crypto/keyManagement';
import { vaultService } from '../services/vaultService';
import { processPhoto } from '../photos/processPhoto';
import { drafts } from '../writing/drafts';
import { clearLocalAccountData, hasLocalPhoto } from './localData';
import { accountService } from './service';
import { useAccountMutation } from './useAccountMutation';
import { useAccountPreferences } from './PreferencesContext';
import { defaultAccountPreferences, type AccountData, type AccountPreferences, type DeviceSession, type PrivateProfile,
  type StorageUsage, type UnusedAttachment } from './types';
import { coverIds, coverLabels } from '../bookshelf/covers';
import { fonts } from '../writing/typography';

function useAction() {
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [error, setError] = useState('');
  async function run(work: () => Promise<string | void>) {
    if (busy) return;
    setBusy(true); setNotice(''); setError('');
    try { const result = await work(); if (result) setNotice(result); }
    catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); }
    finally { setBusy(false); }
  }
  return { busy, run, feedback: <>{error && <p className="account-error" role="alert">{error}</p>}
    {notice && <p className="account-notice" role="status">{notice}</p>}</> };
}
function Password({ label, value, set, fresh = false }: { label: string; value: string; set: (v: string) => void; fresh?: boolean }) {
  return <label>{label}<input type="password" required autoComplete={fresh ? 'new-password' : 'current-password'}
    value={value} onChange={(e) => set(e.target.value)} /></label>;
}
const deliveryMessage = (v: string) => v === 'sent' ? 'Verification email sent.' :
  v === 'already-verified' ? 'Your email is already verified.' : v === 'unconfigured'
    ? 'Email delivery is not configured.' : 'Email could not be sent. Please try again.';

async function profilePhoto(file: File) {
  const image = await processPhoto(file, new AbortController().signal);
  const bytes = new Uint8Array(image.thumbnail);
  const mime = ({ 1: 'image/webp', 2: 'image/png', 3: 'image/jpeg' } as Record<number, string>)[bytes[0]];
  if (!mime) throw new Error('Unsupported profile photograph.');
  const blob = new Blob([bytes.slice(1)], { type: mime });
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' && reader.result.length <= 190000
      ? resolve(reader.result) : reject(new Error('The photograph is too large.'));
    reader.onerror = () => reject(new Error('Unable to read photograph.'));
    reader.readAsDataURL(blob);
  });
}
function privateProfile(value: unknown): value is PrivateProfile {
  if (!value || typeof value !== 'object') return false;
  const p = value as PrivateProfile;
  return Object.keys(p).every((k) => k === 'bio' || k === 'photo') && typeof p.bio === 'string' && p.bio.length <= 500 &&
    typeof p.photo === 'string' && (p.photo === '' || (p.photo.length <= 190000 && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(p.photo)));
}
export function ProfileSection({ data, refresh }: { data: AccountData; refresh: () => void }) {
  const { user, verifySession } = useAuth(), { key } = useVault();
  const [name, setName] = useState(data.profile.fullName), [bio, setBio] = useState(''), [photo, setPhoto] = useState('');
  const [ready, setReady] = useState(false), [readError, setReadError] = useState('');
  const action = useAction();
  useEffect(() => {
    let live = true; setReady(false); setReadError('');
    async function load() {
      if (!user || !key) return;
      const p = data.profile.cipher ? JSON.parse(await decryptText(key, data.profile.cipher, user.id, 'profile', 'account-profile'))
        : { bio: '', photo: '' };
      if (!privateProfile(p)) throw new Error();
      if (live) { setName(data.profile.fullName); setBio(p.bio); setPhoto(p.photo); setReady(true); }
    }
    void load().catch(() => { if (live) setReadError('Your private profile could not be decrypted. Existing data has been preserved.'); });
    return () => { live = false; };
  }, [data.profile, key, user?.id]);
  function save(e: FormEvent) {
    e.preventDefault();
    void action.run(async () => {
      if (!key || !user || !ready) throw new Error('Unlock your vault first.');
      const cipher = await encryptText(key, JSON.stringify({ bio, photo }), user.id, 'profile', 'account-profile');
      await accountService.profile(user.id, name, cipher); refresh();
      void verifySession(new AbortController().signal, user.id);
      return 'Profile saved.';
    });
  }
  return <><p>Private photographs and biographies are encrypted with your vault key.</p>
    {readError && <p role="alert">{readError}</p>}
    <form onSubmit={save}>
      {photo && <img className="account-avatar" src={photo} alt="Profile photograph" />}
      <label>Profile photograph<input type="file" accept="image/jpeg,image/png,image/webp" disabled={!ready || action.busy}
        onChange={(e) => { const file = e.target.files?.[0]; if (file) void action.run(async () => { setPhoto(await profilePhoto(file)); }); }} /></label>
      {photo && <button type="button" onClick={() => setPhoto('')}>Remove photograph</button>}
      <label>Display name<input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Private bio<textarea maxLength={500} rows={4} value={bio} onChange={(e) => setBio(e.target.value)} /></label>
      <button className="account-button" disabled={!ready || action.busy}>Save profile</button>
    </form>
    <p>Registered email · {data.profile.email} {data.profile.verified ? '· Verified' : '· Unverified'}</p>
    <p>Account created · {new Date(data.profile.createdAt).toLocaleDateString()}</p>
    {action.feedback}</>;
}
export function SecuritySection({ data, refresh }: { data: AccountData; refresh: () => void }) {
  const accountMutation = useAccountMutation();
  const [email, setEmail] = useState(''), [emailPassword, setEmailPassword] = useState('');
  const [current, setCurrent] = useState(''), [next, setNext] = useState(''), [confirm, setConfirm] = useState('');
  const action = useAction();
  return <><p>Registered email · {data.profile.email}</p>
    {data.emailConfigured && !data.profile.verified && <button className="account-button" disabled={action.busy} onClick={() => void action.run(async () =>
      deliveryMessage((await accountMutation<{ delivery: string }>('/resend-verification')).delivery))}>Resend verification</button>}
    {!data.emailConfigured && <p role="status">Email verification and email changes are unavailable on this deployment. Verification is optional.</p>}
    {data.emailConfigured && <form onSubmit={(e) => { e.preventDefault(); void action.run(async () => {
      const r = await accountMutation<{ delivery: string }>('/change-email', { email, currentPassword: emailPassword });
      setEmailPassword(''); if (r.delivery === 'sent') setEmail(''); refresh(); return deliveryMessage(r.delivery);
    }); }}>
      <h2>Change email</h2><p>The new address must be verified before it replaces the current one.</p>
      <label>New email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <Password label="Current login password" value={emailPassword} set={setEmailPassword} />
      <button className="account-button" disabled={action.busy}>Send verification</button>
    </form>}
    <form onSubmit={(e) => { e.preventDefault(); void action.run(async () => {
      if (next !== confirm || Array.from(next).length < 15) throw new Error('Use matching passwords of at least 15 characters.');
      await accountMutation('/change-password', { currentPassword: current, password: next, confirmPassword: confirm });
      setCurrent(''); setNext(''); setConfirm(''); return 'Login password changed. Other sessions were signed out.';
    }); }}>
      <h2>Change login password</h2>
      <Password label="Current password" value={current} set={setCurrent} />
      <Password label="New password" value={next} set={setNext} fresh />
      <Password label="Confirm new password" value={confirm} set={setConfirm} fresh />
      <button className="account-button" disabled={action.busy}>Change password</button>
    </form>
    <p>Your login password and vault passphrase are separate. Password reset never unlocks your vault.</p>{action.feedback}</>;
}
export function PrivacySection({ initial, saved }: { initial: AccountPreferences; saved: () => void }) {
  const { save } = useAccountPreferences(), { user } = useAuth(), vault = useVault(), navigate = useNavigate();
  const [prefs, setPrefs] = useState(initial);
  const [current, setCurrent] = useState(''), [next, setNext] = useState(''), [confirm, setConfirm] = useState('');
  const [clearConfirm, setClearConfirm] = useState(false);
  const action = useAction();
  return <>
    <form onSubmit={(e) => { e.preventDefault(); void action.run(async () => { await save(prefs); saved(); return 'Privacy settings saved.'; }); }}>
      <label>Lock vault after<select value={prefs.autoLockMinutes} onChange={(e) => setPrefs({ ...prefs, autoLockMinutes: Number(e.target.value) as AccountPreferences['autoLockMinutes'] })}>
        {[1, 5, 10, 15, 30].map((v) => <option key={v} value={v}>{v} minute{v === 1 ? '' : 's'}</option>)}</select></label>
      <label className="account-check"><input type="checkbox" checked={prefs.lockOnHidden} onChange={(e) => setPrefs({ ...prefs, lockOnHidden: e.target.checked })} /> Lock when tab is hidden</label>
      <label className="account-check"><input type="checkbox" checked={prefs.hidePreviews} onChange={(e) => setPrefs({ ...prefs, hidePreviews: e.target.checked })} /> Hide sensitive previews when tab is hidden</label>
      <p>Locked vaults always discard decrypted previews and search indexes.</p>
      <button className="account-button" disabled={action.busy}>Save privacy settings</button>
    </form>
    <button className="account-button" onClick={() => { vault.lock(); navigate('/vault/unlock', { replace: true }); }}>Lock immediately</button>
    <button type="button" onClick={() => setClearConfirm(!clearConfirm)}>Clear local caches</button>
    {clearConfirm && <div className="account-callout"><p>Lock the vault and clear cached shelf envelopes on this device. Offline drafts and photo outboxes will be kept.</p>
      <button disabled={action.busy} onClick={() => void action.run(async () => {
        if (!user) return; await clearLocalAccountData(user.id, false);
        vault.lock(); navigate('/vault/unlock', { replace: true });
      })}>Confirm cache clearing</button></div>}
    <form onSubmit={(e) => { e.preventDefault(); void action.run(async () => {
      if (!user || !vault.key || !validatePassphrase(next) || next !== confirm) throw new Error('Enter matching vault passphrases of at least 15 characters.');
      const stored = await vaultService.envelope();
      const envelope = await changeVaultPassphrase(user.id, stored, current, next);
      await vaultService.update(user.id, envelope, stored.revision);
      setCurrent(''); setNext(''); setConfirm(''); return 'Vault passphrase changed. Your recovery key remains valid.';
    }); }}>
      <h2>Change vault passphrase</h2>
      <Password label="Current vault passphrase" value={current} set={setCurrent} />
      <Password label="New vault passphrase" value={next} set={setNext} fresh />
      <Password label="Confirm vault passphrase" value={confirm} set={setConfirm} fresh />
      <button className="account-button" disabled={action.busy}>Change vault passphrase</button>
    </form>
    <Link to="/vault/recover?mode=rotate">Rotate recovery key</Link>{action.feedback}</>;
}
export function SessionsSection() {
  const accountMutation = useAccountMutation();
  const [sessions, setSessions] = useState<DeviceSession[]>([]), [loaded, setLoaded] = useState(false);
  const { forgetSession } = useAuth(), { lock } = useVault(), action = useAction();
  async function load() { setSessions((await accountService.sessions()).sessions); setLoaded(true); }
  useEffect(() => { void action.run(load); }, []);
  function revoke(scope: 'one' | 'others' | 'all', handle?: string) {
    if (scope === 'all' && !window.confirm('Sign out every device, including this one?')) return;
    void action.run(async () => {
      const r = await accountMutation<{ signedOut: boolean }>('/sessions/revoke', { scope, ...(handle ? { handle } : {}) });
      if (r.signedOut) { lock(); forgetSession(); return; }
      await load(); return 'Sessions updated.';
    });
  }
  return <><p>Sessions expire after inactivity or at the absolute session limit. Device labels are approximate.</p>
    {!loaded && <p role="status">Loading sessions…</p>}
    <ul className="account-list">{sessions.map((s) => <li key={s.handle}>
      <strong>{s.device} · {s.browser} on {s.os}{s.current ? ' · This device' : ''}</strong>
      <span>Created {new Date(s.createdAt).toLocaleString()}</span><span>Last active {new Date(s.lastSeenAt).toLocaleString()}</span>
      <button disabled={action.busy} onClick={() => revoke('one', s.handle)}>Sign out this session</button>
    </li>)}</ul>
    <button disabled={action.busy} onClick={() => revoke('others')}>Sign out other devices</button>
    <button disabled={action.busy} onClick={() => revoke('all')}>Sign out all devices</button>{action.feedback}</>;
}
export function StorageSection() {
  const accountMutation = useAccountMutation();
  const { user } = useAuth(), [usage, setUsage] = useState<StorageUsage | null>(null);
  const [unused, setUnused] = useState<UnusedAttachment[]>([]), [confirmed, setConfirmed] = useState(false);
  const action = useAction();
  async function load() {
    const [u, a] = await Promise.all([accountService.storage(), accountService.unused()]);
    setUsage(u); setUnused(a.attachments);
  }
  useEffect(() => { void action.run(load); }, []);
  const bytes = (v: number) => new Intl.NumberFormat().format(v) + ' bytes';
  function cleanup(a: UnusedAttachment) {
    void action.run(async () => {
      if (!user || !confirmed) throw new Error('Confirm that all devices are synced first.');
      if (await drafts.hasPending(user.id, a.diaryId) || await hasLocalPhoto(user.id, a.diaryId, a.entryId, a.attachmentId))
        throw new Error('A local recovery draft may need this attachment. Sync it first.');
      await accountMutation('/cleanup-attachment', { diaryId: a.diaryId, entryId: a.entryId, attachmentId: a.attachmentId, confirmed: true });
      await load(); return 'Attachment removed.';
    });
  }
  return <>{usage && <>
    <dl className="account-stats">
      {([['Diaries', usage.diaries], ['Entries', usage.entries], ['Photographs', usage.photographs],
        ['Encrypted entries', bytes(usage.entryBytes)], ['Photographs and attachments', bytes(usage.attachmentBytes)],
        ['Other encrypted data', bytes(usage.otherBytes)], ['Total', bytes(usage.totalBytes)]] as const)
        .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl><p>Stored ciphertext and IV bytes are counted, including unfinished restores. Drawings are inside encrypted entries and cannot be measured separately. Database indexes and record overhead are excluded.</p>
  </>}
    <h2>Unused attachments</h2>
    <p>Only unlinked uploads quarantined for at least 30 days are eligible. Linked files are retained for undo and recovery. Up to 100 eligible files are shown at once.</p>
    {!unused.length && usage && <p>No eligible attachments.</p>}
    {!!unused.length && <label className="account-check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
      All devices are synced and no offline drafts or undo history need these files</label>}
    <ul className="account-list">{unused.map((a) => <li key={a.attachmentId}><span>Attachment {a.attachmentId.slice(0, 8)} · {new Date(a.abandonedAt).toLocaleDateString()}</span>
      <button disabled={!confirmed || action.busy} onClick={() => { if (window.confirm('Permanently remove this quarantined attachment?')) cleanup(a); }}>Remove attachment</button></li>)}</ul>
    {action.feedback}</>;
}
export function BackupSection({ data, open }: { data: AccountData; open: (mode: 'backup' | 'restore', element: HTMLElement) => void }) {
  return <><p>Encrypted backups use their own passphrase. Keep it safe alongside your vault recovery information.</p>
    <p>Last backup prepared · {data.profile.lastBackupAt ? new Date(data.profile.lastBackupAt).toLocaleString() : 'No recorded backup'}</p>
    <p>The browser cannot confirm that a downloaded file was saved or retained.</p>
    <button className="account-button" onClick={(e) => open('backup', e.currentTarget)}>Download encrypted backup</button>
    <button className="account-button" onClick={(e) => open('restore', e.currentTarget)}>Restore backup</button>
    <Link to="/vault/recover?mode=rotate">Rotate recovery key</Link>
    <p>Restoration requires the backup passphrase. Email password reset cannot recover your vault. Keep your recovery key somewhere safe.</p></>;
}
export function PreferencesSection({ initial, saved }: { initial: AccountPreferences; saved: () => void }) {
  const { save } = useAccountPreferences(), [p, setP] = useState(initial);
  const action = useAction();
  const update = <K extends keyof AccountPreferences>(key: K, value: AccountPreferences[K]) => setP({ ...p, [key]: value });
  return <form onSubmit={(e) => { e.preventDefault(); void action.run(async () => { await save(p); saved(); return 'Preferences saved.'; }); }}>
    <p>Appearance and sound defaults apply to new diaries. Each diary keeps its own personalisation.</p>
    <label>Default diary cover<select value={p.defaultCover} onChange={(e) => update('defaultCover', e.target.value as AccountPreferences['defaultCover'])}>
      {coverIds.map((v) => <option key={v} value={v}>{coverLabels[v]}</option>)}</select></label>
    <label>Default writing font<select value={p.defaultFont} onChange={(e) => update('defaultFont', e.target.value as AccountPreferences['defaultFont'])}>
      {fonts.map((v) => <option key={v}>{v}</option>)}</select></label>
    <label>Date format<select value={p.dateFormat} onChange={(e) => update('dateFormat', e.target.value as AccountPreferences['dateFormat'])}>
      {(['long', 'day-first', 'month-first', 'iso'] as const).map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
    <label>Week starts on<select value={p.weekStart} onChange={(e) => update('weekStart', e.target.value as AccountPreferences['weekStart'])}>
      <option value="monday">Monday</option><option value="sunday">Sunday</option></select></label>
    <label>Preferred language for dates and calendars<select value={p.language} onChange={(e) => update('language', e.target.value as AccountPreferences['language'])}>
      <option value="en">English</option><option value="hi">हिन्दी</option></select></label>
    <label className="account-check"><input type="checkbox" checked={p.sound} onChange={(e) => update('sound', e.target.checked)} /> Enable sound for new diaries</label>
    <label className="account-check"><input type="checkbox" checked={p.reducedMotion} onChange={(e) => update('reducedMotion', e.target.checked)} /> Reduce motion</label>
    <button className="account-button" disabled={action.busy}>Save preferences</button>
    <button type="button" onClick={() => setP({ ...defaultAccountPreferences, autoLockMinutes: p.autoLockMinutes,
      lockOnHidden: p.lockOnHidden, hidePreviews: p.hidePreviews })}>Restore preference defaults</button>
    {action.feedback}</form>;
}
