import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useVault } from '../hooks/useVault';
import { useDiaryLibrary } from '../context/DiaryLibraryContext';
import { covers } from '../bookshelf/covers';
import { diaryAssets } from '../assets/images/diaryAssets';
import { createBackup, openBackup, type BackupSession, BACKUP_LIMIT } from './backupFormat';
import { exportRecords, inspectBackup, listExportEntries, restoreBackup, type EntrySummary, type RestorePreview } from './diaryBackup';
import { defaultPdfOptions, selectEntries, type ExportScope, type PdfOptions } from './options';
import './export.css';
import { accountMutation } from '../account/service';

type Mode = 'pdf' | 'print' | 'backup' | 'restore';
const modes: [Mode, string][] = [['pdf', 'Download as PDF'], ['print', 'Print diary'],
  ['backup', 'Encrypted backup'], ['restore', 'Restore backup']];
const scopes: [ExportScope, string][] = [['all', 'Complete diary'], ['individual', 'Individual entry'],
  ['selected', 'Selected entries'], ['range', 'Custom date range'], ['month', 'Specific month'],
  ['year', 'Specific year'], ['favourites', 'Favourite memories']];
const switches = [
  ['cover', 'Personalised cover'], ['ownership', 'Ownership page'], ['signature', 'Signatures'],
  ['contents', 'Table of contents'], ['numbers', 'Page numbers'], ['dates', 'Dates'],
  ['stamps', 'Mood and weather'], ['photos', 'Photographs and captions'], ['drawings', 'Drawings and handwriting'],
  ['decorations', 'Stickers and decorations'], ['bookmarks', 'Bookmarks'],
] as const;

function download(blob: Blob, name: string, urls: Set<string>) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  urls.add(url);
  link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => { URL.revokeObjectURL(url); urls.delete(url); }, 30_000);
}
export function ExportBackupDialog({ diaryId, onClose, returnFocus, initialMode = 'pdf' }: {
  diaryId?: string; onClose: () => void; returnFocus?: HTMLElement | null; initialMode?: Mode;
}) {
  const { user } = useAuth(), { key, lockEpoch } = useVault(), library = useDiaryLibrary();
  const dialog = useRef<HTMLDialogElement>(null), operation = useRef<AbortController | null>(null);
  const alive = useRef(true), printFrame = useRef<HTMLIFrameElement>(null), printUrl = useRef('');
  const downloads = useRef(new Set<string>());
  const [mode, setMode] = useState<Mode>(initialMode);
  const [diary, setDiary] = useState(diaryId ?? library.diaries[0]?.id ?? '');
  const [scope, setScope] = useState<ExportScope>('all');
  const [entries, setEntries] = useState<EntrySummary[]>([]);
  const [entryLoading, setEntryLoading] = useState(false), [entryError, setEntryError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [period, setPeriod] = useState('');
  const [options, setOptions] = useState<PdfOptions>(defaultPdfOptions);
  const [consent, setConsent] = useState(false);
  const [backupScope, setBackupScope] = useState<'single' | 'selected' | 'all'>(diaryId ? 'single' : 'all');
  const [backupIds, setBackupIds] = useState<Set<string>>(() => new Set(diaryId ? [diaryId] : []));
  const [passphrase, setPassphrase] = useState(''), [confirm, setConfirm] = useState('');
  const [file, setFile] = useState<File | null>(null), [session, setSession] = useState<BackupSession | null>(null);
  const [preview, setPreview] = useState<RestorePreview[]>([]), [restoreIds, setRestoreIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState('');
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [prepared, setPrepared] = useState('');
  useEffect(() => {
    alive.current = true;
    const element = dialog.current, previous = returnFocus ?? document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => {
      alive.current = false; operation.current?.abort(); element?.close();
      if (printUrl.current) URL.revokeObjectURL(printUrl.current);
      for (const url of downloads.current) URL.revokeObjectURL(url);
      downloads.current.clear();
      if (previous?.isConnected) previous.focus();
    };
  }, [returnFocus]);
  useEffect(() => {
    const stop = () => {
      operation.current?.abort();
      for (const url of downloads.current) URL.revokeObjectURL(url);
      downloads.current.clear();
      if (printUrl.current) { URL.revokeObjectURL(printUrl.current); printUrl.current = ''; }
    };
    return stop;
  }, [key, user?.id, lockEpoch]);
  useEffect(() => {
    setEntries([]); setSelected(new Set()); setEntryError('');
    if (!key || !user || !diary || (mode !== 'pdf' && mode !== 'print')) { setEntryLoading(false); return; }
    const controller = new AbortController(); setEntryLoading(true);
    listExportEntries(key, user.id, diary, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setEntries(rows);
    }).catch((e: unknown) => {
      if (!controller.signal.aborted) setEntryError(e instanceof Error ? e.message : 'Unable to read diary entries.');
    }).finally(() => { if (!controller.signal.aborted) setEntryLoading(false); });
    return () => controller.abort();
  }, [key, user?.id, diary, mode]);
  const chosen = selectEntries(entries, scope, selected, from, to, period);
  const current = library.diaries.find((d) => d.id === diary);
  const backupSelection = backupScope === 'all' ? library.diaries.map((d) => d.id)
    : backupScope === 'single' ? (diary ? [diary] : []) : [...backupIds];
  function toggle(set: Set<string>, id: string, change: (v: Set<string>) => void) {
    const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); change(next);
  }
  function changeMode(next: Mode) {
    if (busy) return;
    setMode(next); setError(''); setNotice(''); setConsent(false); setPassphrase(''); setConfirm('');
    setSession(null); setPreview([]); setRestoreIds(new Set()); setFile(null);
    if (printUrl.current) { URL.revokeObjectURL(printUrl.current); printUrl.current = ''; setPrepared(''); }
  }
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (operation.current || !key || !user) return;
    const controller = new AbortController(); operation.current = controller;
    setBusy(true); setError(''); setNotice(''); setProgress('Preparing…');
    try { await work(controller.signal); }
    catch (e) {
      if (alive.current) {
        if (controller.signal.aborted) setNotice('Cancelled. Any unfinished restore stays private and can be resumed with the same backup.');
        else setError(e instanceof Error ? e.message : 'The operation could not be completed.');
      }
    } finally {
      if (operation.current === controller) operation.current = null;
      if (alive.current) { setBusy(false); setProgress(''); }
    }
  }
  async function exportPdf() {
    if (!key || !user || !current?.metadata || !consent || (!chosen.length && scope !== 'all')) return;
    await run(async (signal) => {
      const { generatePdf } = await import('./pdfExport');
      const blob = await generatePdf(key, user.id, diary, current.metadata!, chosen, options, signal,
        (n, total) => { if (alive.current) setProgress('Rendering entries ' + n + ' of ' + total); });
      signal.throwIfAborted();
      if (mode === 'print') {
        if (printUrl.current) URL.revokeObjectURL(printUrl.current);
        printUrl.current = URL.createObjectURL(blob); setPrepared(printUrl.current);
        setNotice('Print-ready PDF prepared. Use Print or open it in a new tab.');
      } else { download(blob, 'dear-diary.pdf', downloads.current); setNotice('PDF downloaded. Keep it somewhere private.'); }
      setConsent(false);
    });
  }
  async function exportBackup() {
    if (passphrase !== confirm) { setError('The backup passphrases do not match.'); return; }
    if (Array.from(passphrase).length < 15) { setError('Use at least 15 characters for the backup passphrase.'); return; }
    if (!key || !user || !backupSelection.length || library.offline) return;
    await run(async (signal) => {
      const blob = await createBackup(exportRecords(key, user.id, backupSelection, signal), passphrase, signal,
        (n) => { if (alive.current) setProgress('Encrypting · ' + Math.ceil(n / 1024 / 1024) + ' MB'); });
      signal.throwIfAborted(); download(blob, 'dear-diary.deardiary', downloads.current);
      // This records successful local preparation and download initiation.
      // The browser cannot confirm that the file was saved to disk.
      const recorded = await accountMutation('/backup-completed', undefined, 'POST', user.id).then(() => true, () => false);
      setPassphrase(''); setConfirm(''); setNotice(recorded ? 'Encrypted backup download started.' : 'Download started. The backup time could not be recorded.');
    });
  }
  async function inspect() {
    if (!file || !passphrase) return;
    if (file.size > BACKUP_LIMIT) { setError('This backup exceeds the 256 MB limit.'); return; }
    await run(async (signal) => {
      const unlocked = await openBackup(file, passphrase, signal);
      const rows = await inspectBackup(file, unlocked, signal, (n) => {
        if (alive.current) setProgress('Validating · ' + Math.round(n / file.size * 100) + '%');
      });
      signal.throwIfAborted(); setSession(unlocked); setPreview(rows);
      setRestoreIds(new Set(rows.map((r) => r.id))); setPassphrase('');
      setNotice('Backup authenticated. Choose the diaries to restore as new.');
    });
  }
  async function restore() {
    if (!file || !session || !key || !user || !restoreIds.size) return;
    await run(async (signal) => {
      await restoreBackup(file, session, preview, restoreIds, key, user.id, signal, (n) => {
        if (alive.current) setProgress('Restoring · ' + Math.round(n / file.size * 100) + '%');
      });
      signal.throwIfAborted(); library.reload(); setSession(null); setPreview([]); setFile(null);
      setNotice('Restore complete. The new diaries are on your bookshelf.');
    });
  }
  return <dialog ref={dialog} className="export-dialog" aria-labelledby="export-title"
    style={{ backgroundImage: 'url("' + diaryAssets.paper + '")' }}
    onCancel={(e) => { e.preventDefault(); operation.current?.abort(); onClose(); }}>
    <button className="export-close" aria-label="Close export dialog" onClick={() => { operation.current?.abort(); onClose(); }}><X size={22} /></button>
    <h2 id="export-title">Export &amp; Backup</h2>
    <nav className="export-tabs" aria-label="Export options">
      {modes.map(([m, label]) => <button key={m} type="button" aria-pressed={mode === m} disabled={busy}
        onClick={() => changeMode(m)}>{label}</button>)}
    </nav>
    <div className="export-body">
      {(mode === 'pdf' || mode === 'print') && <>
        <p className="export-warning">A PDF contains decrypted personal information. Anyone with the file can read it.</p>
        <label>Diary<select value={diary} disabled={busy || !!diaryId} onChange={(e) => { setDiary(e.target.value); setConsent(false); }}>
          {library.diaries.map((d) => <option key={d.id} value={d.id}>{d.metadata?.title || 'Unreadable diary'}</option>)}
        </select></label>
        <label>Entries<select value={scope} disabled={busy} onChange={(e) => { setScope(e.target.value as ExportScope); setSelected(new Set()); }}>
          {scopes.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select></label>
        {(scope === 'individual' || scope === 'selected') && <fieldset className="export-list"><legend>Choose entries</legend>
          {entries.map((e) => <label key={e.id}><input type={scope === 'individual' ? 'radio' : 'checkbox'} name="export-entry"
            checked={selected.has(e.id)} onChange={() => scope === 'individual' ? setSelected(new Set([e.id])) : toggle(selected, e.id, setSelected)} />
            {e.date || 'Date unknown'} · {e.title || 'Untitled'}</label>)}
        </fieldset>}
        {scope === 'range' && <div className="export-row"><label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div>}
        {(scope === 'month' || scope === 'year') && <label>{scope === 'month' ? 'Month' : 'Year'}
          <input type={scope === 'month' ? 'month' : 'number'} min={scope === 'year' ? 1 : undefined}
            max={scope === 'year' ? 9999 : undefined} value={period} onChange={(e) => setPeriod(e.target.value)} /></label>}
        <div className="export-row"><label>Style<select value={options.style} onChange={(e) => setOptions({ ...options, style: e.target.value as PdfOptions['style'] })}>
          <option value="original">Original diary</option><option value="elegant">Elegant printable journal</option><option value="minimal">Minimal ink-saving</option>
        </select></label><label>Paper size<select value={options.size} onChange={(e) => setOptions({ ...options, size: e.target.value as PdfOptions['size'] })}>
          <option>A4</option><option>A5</option></select></label></div>
        {mode === 'print' && <div className="export-row"><label><input type="checkbox" checked={options.duplex}
          onChange={(e) => setOptions({ ...options, duplex: e.target.checked })} /> Double-sided preparation</label>
          <label>Binding margin (mm)<input type="number" min="0" max="25" value={options.binding}
            onChange={(e) => setOptions({ ...options, binding: Math.max(0, Math.min(25, Number(e.target.value))) })} /></label></div>}
        <details><summary>Include in export</summary><div className="export-checks">
          {switches.map(([field, label]) => <label key={field}><input type="checkbox" checked={options[field]}
            onChange={(e) => setOptions({ ...options, [field]: e.target.checked })} /> {label}</label>)}
        </div></details>
        <div className="export-preview" aria-label="Live export preview">
          {options.cover && current?.metadata && <div className={'export-preview-page export-preview--cover export-preview--' + options.style}
            style={options.style === 'original' ? { backgroundImage: 'url("' + covers[current.metadata.cover] + '")',
              color: ['ivory', 'rose'].includes(current.metadata.cover) ? '#52301e' : '#f4d497' } : undefined}>
            <strong>{current.metadata.title}</strong>
          </div>}
          <div className={'export-preview-page export-preview--entry export-preview--' + options.style}>
            <strong>{chosen[0]?.title || (entryLoading ? 'Loading entries…' : 'No matching entries')}</strong>
            {options.dates && chosen[0]?.date && <small>{chosen[0].date}</small>}
            <span>{chosen[0]?.excerpt}</span>
          </div>
          <p>Layout preview<br />{chosen.length} {chosen.length === 1 ? 'entry' : 'entries'} selected · {options.size}</p>
        </div>
        {entryError && <p role="alert" className="export-error">{entryError}</p>}
        <label className="export-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          I understand this creates an unencrypted PDF.</label>
        <button className="export-primary" disabled={busy || !consent || !current?.metadata || entryLoading || !!entryError || (!chosen.length && scope !== 'all')}
          onClick={() => void exportPdf()}>{mode === 'print' ? 'Prepare print layout' : 'Download PDF'}</button>
        {mode === 'print' && prepared && <div className="export-print">
          <iframe ref={printFrame} src={prepared} title="Print-ready PDF" />
          <button onClick={() => { try { printFrame.current?.contentWindow?.focus(); printFrame.current?.contentWindow?.print(); }
            catch { setError('Open the PDF in a new tab to print it.'); } }}>Print prepared PDF</button>
          <a href={prepared} target="_blank" rel="noreferrer">Open PDF in new tab</a>
        </div>}
      </>}
      {mode === 'backup' && <>
        <p>Choose a separate backup passphrase. Losing it may make the backup permanently inaccessible.</p>
        <label>Diaries to back up<select value={backupScope} onChange={(e) => setBackupScope(e.target.value as typeof backupScope)}>
          <option value="single">Single diary</option><option value="selected">Selected diaries</option><option value="all">Entire bookshelf</option>
        </select></label>
        {backupScope === 'single' && <label>Diary<select value={diary} onChange={(e) => setDiary(e.target.value)}>
          {library.diaries.map((d) => <option key={d.id} value={d.id}>{d.metadata?.title || 'Unreadable diary'}</option>)}
        </select></label>}
        {backupScope === 'selected' && <fieldset className="export-list"><legend>Choose diaries</legend>
          {library.diaries.map((d) => <label key={d.id}><input type="checkbox" checked={backupIds.has(d.id)}
            onChange={() => toggle(backupIds, d.id, setBackupIds)} />{d.metadata?.title || 'Unreadable diary'}</label>)}
        </fieldset>}
        <p className="export-preview">Live preview · {backupSelection.length} {backupSelection.length === 1 ? 'diary' : 'diaries'}</p>
        <label>Backup passphrase<input type="password" autoComplete="new-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} /></label>
        <label>Confirm backup passphrase<input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
        <button className="export-primary" disabled={busy || library.loading || library.offline || !backupSelection.length}
          onClick={() => void exportBackup()}>Download encrypted backup</button>
      </>}
      {mode === 'restore' && <>
        <p>Restore into this unlocked vault as new diaries. Existing diaries are never overwritten. Retrying the same backup resumes an interrupted restore.</p>
        <label>Backup file<input type="file" accept=".deardiary,application/octet-stream" disabled={busy} onChange={(e) => {
          setFile(e.target.files?.[0] ?? null); setSession(null); setPreview([]); setRestoreIds(new Set()); setError(''); setNotice('');
        }} /></label>
        {!session && <><label>Backup passphrase<input type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} /></label>
          <button className="export-primary" disabled={busy || !file || !passphrase} onClick={() => void inspect()}>Validate and preview</button></>}
        {session && <><fieldset className="export-list"><legend>Diaries in this backup</legend>
          {preview.map((d) => <label key={d.id}><input type="checkbox" checked={restoreIds.has(d.id)}
            onChange={() => toggle(restoreIds, d.id, setRestoreIds)} />{d.metadata.title} · {d.entries} entries</label>)}
        </fieldset><button className="export-primary" disabled={busy || !restoreIds.size} onClick={() => void restore()}>Restore selected diaries</button></>}
      </>}
    </div>
    {busy && <div className="export-progress" role="status"><span>{progress}</span>
      <button onClick={() => operation.current?.abort()}>Cancel operation</button></div>}
    {error && <p role="alert" className="export-error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </dialog>;
}
