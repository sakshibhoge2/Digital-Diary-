import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useBlocker, useNavigate } from 'react-router-dom';
import { ArrowLeft, FileDown, LockKeyhole, Paintbrush, Plus, Volume2, VolumeX } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useVault } from '../hooks/useVault';
import { entryService } from '../services/entryService';
import type { CoverId } from '../bookshelf/covers';
import { EntrySaver, type SaveState } from './EntrySaver';
import { hasWriting, localDate, newEntry, openEntry, type EntryDocument } from './entry';
import { useDisplayDate } from '../account/useDisplayDate';
import type { MemoryJump, MemoryNavigation, MemoryView } from '../memories/navigation';
import { drafts, type RecoveredDraft } from './drafts';
import { WritingSurface } from './WritingSurface';
import type { DiaryMetadata } from '../bookshelf/covers';
import type { ShelfDiary } from '../context/DiaryLibraryContext';
import { PersonalisationStudio, ExportBackupDialog, ToolSuspense } from '../components/common/LazyTools';
import { DiaryAudio } from '../personalisation/DiaryAudio';
import { effects, volumeForEffect, type Personalisation } from '../personalisation/settings';
import { DeskBackdrop } from '../personalisation/DeskBackdrop';
import { DiaryPresentation } from '../bookshelf/DiaryPresentation';
import { usePresentation } from '../bookshelf/PresentationProvider';
import { useReducedMotion } from '../hooks/useReducedMotion';
import './writing.css';
import '@fontsource/caveat/latin-400.css';
import '@fontsource/cormorant-garamond/latin-400.css';
import '@fontsource/great-vibes/latin-400.css';
import '@fontsource/noto-serif-devanagari/devanagari-400.css';
import '@fontsource/dancing-script/latin-400.css';
import '@fontsource/kalam/latin-400.css';
import '@fontsource/patrick-hand/latin-400.css';
import '@fontsource/inter/latin-400.css';

type Item = { id: string; revision: number; document: EntryDocument | null };
type Selection = { id: string; revision: number; document: EntryDocument; draft?: RecoveredDraft };
const newestFirst = (a: Item, b: Item) => (b.document?.date || '').localeCompare(a.document?.date || '');
const labels: Record<SaveState, string> = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…',
  offline: 'Offline', failed: 'Save failed — Retry', conflict: 'Version conflict' };

export function WritingDesk({ diary, fromShelf = false, coverOpened = false }: { diary: ShelfDiary; fromShelf?: boolean; coverOpened?: boolean }) {
  const reduced = useReducedMotion();
  const { clear } = usePresentation();
  const [handoff, setHandoff] = useState(coverOpened);
  const sceneReady = useCallback(() => { setHandoff(false); if (coverOpened) clear(diary.id); }, [clear, coverOpened, diary.id]);
  const [presentation, setPresentation] = useState<'open' | 'close' | null>(fromShelf && !coverOpened && !reduced ? 'open' : null);
  const displayDate = useDisplayDate();
  const diaryId = diary.id;
  const [preview, setPreview] = useState<DiaryMetadata | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [exportFocus, setExportFocus] = useState<HTMLElement | null>(null);
  const [ownershipVisible, setOwnershipVisible] = useState(!!diary.metadata?.personalisation?.ownership.enabled);
  const ownershipEnabled = useRef(!!diary.metadata?.personalisation?.ownership.enabled);
  const [audioActive, setAudioActive] = useState(false);
  const audio = useRef(new DiaryAudio());
  const mounted = useRef(true);
  const metadata = preview ?? diary.metadata!;
  const personalisation = metadata.personalisation;
  const cover = metadata.cover, coverTitle = metadata.title;
  const previewSettings = useCallback((value: DiaryMetadata | null) => setPreview(value), []);
  const playSound = useCallback((name: typeof effects[number]) => {
    const sound = diary.metadata?.personalisation?.sound;
    if (!sound || !audioActive || sound.mutedEffects?.includes(name)) return;
    const writing = name === 'Pencil writing' || name === 'Fountain pen writing';
    if (writing ? !sound.writing : !sound.effects) return;
    void audio.current.play(name, volumeForEffect(sound, name));
  }, [diary.metadata?.personalisation, audioActive]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; audio.current.dispose(); };
  }, []);
  useEffect(() => {
    const enabled = !!diary.metadata?.personalisation?.ownership.enabled;
    if (enabled !== ownershipEnabled.current) { ownershipEnabled.current = enabled; setOwnershipVisible(enabled); }
  }, [diary.metadata?.personalisation?.ownership.enabled]);
  useEffect(() => {
    if (audioActive && diary.metadata?.personalisation) void audio.current.configure(diary.metadata.personalisation.sound);
  }, [audioActive, diary.metadata?.personalisation]);
  async function toggleAudio() {
    if (audioActive) { audio.current.dispose(); setAudioActive(false); return; }
    const sound = diary.metadata?.personalisation?.sound;
    if (!sound) return;
    await audio.current.activate(sound); setAudioActive(true);
    if (sound.effects) void audio.current.play('Opening diary', volumeForEffect(sound, 'Opening diary'));
  }
  const { user } = useAuth();
  const { key, lock } = useVault();
  const navigate = useNavigate();
  const [items, setItems] = useState<Item[]>([]);
  const [recovered, setRecovered] = useState<RecoveredDraft[]>([]);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [view, setView] = useState<MemoryView>('writing');
  const [memoryDate, setMemoryDate] = useState(() => localDate());
  const [jump, setJump] = useState<MemoryJump | null>(null);
  const jumpNumber = useRef(0);
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState('');
  const [reload, setReload] = useState(0);
  const [leave, setLeave] = useState<{ action?: () => void; route?: boolean; draft: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const saver = useRef<EntrySaver | null>(null);
  const desk = useRef<HTMLElement>(null);
  const force = useRef(false);
  const blocked = useBlocker(({ currentLocation, nextLocation }) =>
    !!key && !force.current && !!saver.current?.dirty && currentLocation.pathname !== nextLocation.pathname);
  const blockerRef = useRef(blocked); blockerRef.current = blocked;
  const registerSaver = useCallback((value: EntrySaver | null) => { saver.current = value; }, []);
  useEffect(() => {
    const root = desk.current;
    const viewport = window.visualViewport;
    if (!root || !viewport) return;
    const mobile = window.matchMedia('(max-width: 740px)');
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (mobile.matches && viewport.scale === 1) {
          root.style.setProperty('--writing-viewport-height', viewport.height + 'px');
          root.style.setProperty('--writing-viewport-top', viewport.offsetTop + 'px');
        } else {
          root.style.removeProperty('--writing-viewport-height');
          root.style.removeProperty('--writing-viewport-top');
        }
      });
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    mobile.addEventListener('change', update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      mobile.removeEventListener('change', update);
      root.style.removeProperty('--writing-viewport-height');
      root.style.removeProperty('--writing-viewport-top');
    };
  }, []);
  useEffect(() => {
    if (!key || !user) return;
    const controller = new AbortController();
    setLoading(true); setWarning(''); setSelected(null); setItems([]); setRecovered([]);
    async function load() {
      const local = await drafts.list(key!, user!.id, diaryId).catch(() => [] as RecoveredDraft[]);
      if (controller.signal.aborted) return;
      const result: Item[] = [];
      try {
        let cursor: string | null = null;
        const seen = new Set<string>();
        do {
          const page = await entryService.list(diaryId, cursor, controller.signal);
          for (const row of page.entries) {
            let document: EntryDocument | null = null;
            try { document = await openEntry(key!, user!.id, diaryId, row); } catch { /* Keep unreadable records intact. */ }
            result.push({ id: row.entryId, revision: row.revision, document });
          }
          cursor = page.nextCursor;
          if (cursor && seen.has(cursor)) throw new Error();
          if (cursor) seen.add(cursor);
        } while (cursor);
      } catch {
        if (controller.signal.aborted) return;
        setWarning('The server could not be reached. Local recovery drafts remain available. Retry when connected.');
      }
      if (controller.signal.aborted) return;
      result.sort(newestFirst);
      const outstanding = local.filter((draft) => {
        const remote = result.find((item) => item.id === draft.entry);
        if (!remote?.document || JSON.stringify(remote.document) !== JSON.stringify(draft.document)) return true;
        void drafts.remove(user!.id, diaryId, draft.entry, draft.draft).catch(() => {});
        return false;
      });
      setRecovered(outstanding);
      setItems(result);
      const first = result.find((item) => item.document);
      if (first?.document) setSelected({ ...first, document: first.document });
      else if (outstanding.length) {
        const draft = outstanding[0];
        setSelected({ id: draft.entry, revision: draft.revision, document: draft.document, draft });
      } else setSelected({ id: crypto.randomUUID(), revision: 0, document: newEntry(undefined, diary.metadata?.personalisation) });
      setLoading(false);
    }
    void load();
    return () => controller.abort();
  }, [key, user?.id, diaryId, reload]);
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (!saver.current?.dirty) return;
      event.preventDefault(); event.returnValue = '';
    };
    const online = () => { if (saver.current?.dirty) void saver.current.save(); };
    window.addEventListener('beforeunload', before); window.addEventListener('online', online);
    return () => { window.removeEventListener('beforeunload', before); window.removeEventListener('online', online); };
  }, []);
  useEffect(() => {
    if (blocked.state !== 'blocked') return;
    let active = true;
    setBusy(true);
    void (async () => {
      const ok = await saver.current?.save();
      if (!active) return;
      setBusy(false);
      if (ok && !saver.current?.dirty) blockerRef.current.state === 'blocked' && blockerRef.current.proceed();
      else setLeave({ route: true, draft: await saver.current?.hasDraft() ?? false });
    })();
    return () => { active = false; };
  }, [blocked.state]);
  async function request(action: () => void) {
    if (busy || leave) return;
    if (!saver.current?.dirty) { action(); return; }
    setBusy(true);
    const ok = await saver.current.save();
    setBusy(false);
    if (ok && !saver.current?.dirty) action();
    else setLeave({ action, draft: await saver.current.hasDraft() });
  }
  function selectItem(id: string) {
    const item = items.find((entry) => entry.id === id);
    if (item?.document) void request(() => { setSelected({ ...item, document: item.document! }); setView('writing'); setJump(null); });
  }
  function openMemory(id: string, bookmark?: string) {
    const go = () => {
      if (id !== selected?.id) {
        const item = items.find((e) => e.id === id);
        if (!item?.document) return;
        setSelected({ ...item, document: item.document });
      }
      setJump(bookmark ? { bookmark, nonce: ++jumpNumber.current } : null);
      setView('writing');
    };
    if (id === selected?.id) go(); else void request(go);
  }
  function newMemory(date: string) {
    void request(() => { setSelected({ id: crypto.randomUUID(), revision: 0, document: newEntry(date, diary.metadata?.personalisation) });
      setJump(null); setView('writing'); });
  }
  function recover(draft: RecoveredDraft) {
    const remote = items.find((item) => item.id === draft.entry);
    void request(() => {
      // A save can commit just before a lock or a lost response. An identical
      // server document already contains this draft, even if its revision advanced.
      if (remote?.document && JSON.stringify(remote.document) === JSON.stringify(draft.document)) {
        setSelected({ id: remote.id, revision: remote.revision, document: remote.document });
        if (user) void drafts.remove(user.id, diaryId, draft.entry, draft.draft)
          .then(() => setRecovered((old) => old.filter((d) => d.draft !== draft.draft))).catch(() => {});
        return;
      }
      setSelected({ id: draft.entry, revision: remote?.revision ?? draft.revision, document: draft.document, draft });
    });
  }
  const onSaved = useCallback((id: string, document: EntryDocument, revision: number) => {
    setItems((old) => [{ id, revision, document }, ...old.filter((item) => item.id !== id)].sort(newestFirst));
    setRecovered((old) => old.filter((draft) => draft.entry !== id || draft.draft !== selected?.draft?.draft));
  }, [selected?.draft?.draft]);
  async function leaveAnyway() {
    if (!leave) return;
    if (!leave.draft) {
      try { await saver.current?.discardLocal(); } catch { /* Explicitly confirmed discard. */ }
    }
    const action = leave.action; const route = leave.route;
    setLeave(null);
    if (route && blockerRef.current.state === 'blocked') blockerRef.current.proceed();
    else action?.();
  }
  function stay() {
    if (leave?.route && blockerRef.current.state === 'blocked') blockerRef.current.reset();
    setLeave(null);
  }
  function lockNow() {
    force.current = true;
    saver.current?.dispose();
    lock(); navigate('/vault/unlock', { replace: true, state: { returnTo: '/diary/' + diaryId } });
  }
  const finishPresentation = useCallback(() => {
    if (presentation === 'close') {
      force.current = true;
      navigate('/bookshelf', { state: { returnDiaryId: diaryId } });
    } else setPresentation(null);
  }, [presentation, navigate, diaryId]);
  return <><main className={'writing-desk' + (studioOpen ? ' writing-desk--studio' : '')} ref={desk} inert={!!presentation || handoff}>
    <DeskBackdrop environment={personalisation?.environment ?? 'Original sunlit walnut desk'} />
    <header className="writing-header">
      <Link to="/bookshelf" onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (presentation) return;
        const sound = diary.metadata?.personalisation?.sound;
        void request(() => {
          if (sound?.effects && !sound.mutedEffects?.includes('Closing diary')) {
            void (async () => {
              if (!audioActive) await audio.current.activate({ ...sound, ambient: false });
              await audio.current.play('Closing diary', volumeForEffect(sound, 'Closing diary'));
            })();
          }
          if (reduced) { force.current = true; navigate('/bookshelf', { state: { returnDiaryId: diaryId } }); }
          else setPresentation('close');
        });
      }}><ArrowLeft size={17} /> Bookshelf</Link>
      <div className="writing-diary-name">{coverTitle}</div>
      <div className="writing-header-actions">
        <button type="button" className="writing-export-button" aria-label="Export & Backup" title="Export & Backup" onClick={async (event) => {
          const target = event.currentTarget;
          if (saver.current?.dirty && (!await saver.current.save() || saver.current?.dirty)) {
            setWarning('Save or resolve your writing before exporting.'); return;
          }
          setExportFocus(target);
        }}><FileDown size={17} aria-hidden="true" /> <span>Export &amp; Backup</span></button>
        <button type="button" aria-label="New entry" title="New entry" onClick={() => newMemory(localDate())}>
          <Plus size={17} aria-hidden="true" /> <span>New entry</span></button>
        <label><span className="sr-only">Previous entries by date</span>
          <select aria-label="Previous entries by date" value={selected && items.some((item) => item.id === selected.id) ? selected.id : ''}
            onChange={(e) => selectItem(e.target.value)}>
            <option value="" disabled>Previous entries</option>
            {items.map((item) => <option key={item.id} value={item.id} disabled={!item.document}>
              {item.document ? displayDate(item.document.date) + (item.document.title ? ' · ' + item.document.title : '') : 'Unreadable entry'}
            </option>)}
          </select>
        </label>
        <button type="button" aria-label="Lock diary" title="Lock diary" onClick={lockNow}>
          <LockKeyhole size={17} aria-hidden="true" /> <span>Lock diary</span></button>
        <button type="button" aria-label="Personalise diary" onClick={() => setStudioOpen(true)}><Paintbrush size={17} /> <span>Personalise</span></button>
        {personalisation && (personalisation.sound.effects || personalisation.sound.writing || personalisation.sound.ambient) &&
          <button type="button" aria-label={audioActive ? 'Mute diary audio' : 'Activate diary audio'} onClick={() => void toggleAudio()}>
            {audioActive ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>}
      </div>
    </header>
    {warning && <div className="writing-warning" role="status">{warning}
      <button onClick={() => void request(() => setReload((n) => n + 1))}>Retry loading</button></div>}
    {recovered.length > 0 && <div className="writing-warning">
      Encrypted recovery drafts are available.
      <select aria-label="Recover local draft" value="" onChange={(e) => {
        const draft = recovered.find((d) => d.draft === e.target.value); if (draft) recover(draft);
      }}><option value="" disabled>Choose a draft</option>
        {recovered.map((draft) => <option key={draft.draft} value={draft.draft}>
          {displayDate(draft.document.date)} · {draft.document.title || 'Untitled'}
          {draft.updatedAt > 0 ? ' · ' + new Date(draft.updatedAt).toLocaleTimeString() : ''}
        </option>)}
      </select>
    </div>}
    {loading ? <p className="writing-loading" role="status">Opening your writing pages…</p>
      : selected && key && user && <EntryEditor key={selected.id + ':' + (selected.draft?.draft || '')}
        selection={selected} vaultKey={key} account={user.id} diary={diaryId} cover={cover} coverTitle={coverTitle}
        initiallyOpen={fromShelf}
        onSceneReady={sceneReady}
        registerSaver={registerSaver} onSaved={onSaved} personalisation={personalisation} playSound={playSound}
        ownershipVisible={ownershipVisible} setOwnershipVisible={setOwnershipVisible}
        navigation={{ view, date: memoryDate, entries: items, currentId: selected.id, jump, vaultKey: key,
          account: user.id, diary: diaryId, onView: setView, onDate: setMemoryDate, onOpen: openMemory, onNew: newMemory }}
        onRecovered={() => setRecovered((old) => old.filter((d) => d.draft !== selected.draft?.draft))} />}
    {(leave || busy) && <div className="writing-modal-backdrop">
      <div className="writing-confirm" role="alertdialog" aria-modal="true" aria-label="Unsaved writing">
        {busy ? <p role="status">Attempting to save…</p> : <>
          <h2>Writing is not saved to the server</h2>
          <p>{leave?.draft ? 'An encrypted recovery draft is available on this device.' : 'Local recovery is unavailable. Leaving will discard unsaved changes.'}</p>
          <button autoFocus onClick={stay}>Stay here</button>
          <button onClick={() => void leaveAnyway()}>{leave?.draft ? 'Leave with local draft' : 'Discard unsaved changes'}</button>
        </>}
      </div>
    </div>}
    {studioOpen && <ToolSuspense><PersonalisationStudio diary={diary} onPreview={previewSettings} onClose={() => setStudioOpen(false)} /></ToolSuspense>}
    {exportFocus && <ToolSuspense><ExportBackupDialog diaryId={diaryId} returnFocus={exportFocus} onClose={() => setExportFocus(null)} /></ToolSuspense>}
  </main>{presentation && <DiaryPresentation metadata={metadata} direction={presentation} onComplete={finishPresentation} />}</>;
}

function EntryEditor({ selection, vaultKey, account, diary, cover, coverTitle, initiallyOpen, onSceneReady, registerSaver, onSaved, onRecovered, navigation, personalisation, playSound, ownershipVisible, setOwnershipVisible }: {
  selection: Selection; vaultKey: CryptoKey; account: string; diary: string; cover: CoverId; coverTitle: string;
  initiallyOpen: boolean; onSceneReady: () => void;
  registerSaver: (s: EntrySaver | null) => void; onSaved: (id: string, d: EntryDocument, revision: number) => void;
  onRecovered: () => void;
  navigation: MemoryNavigation;
  personalisation?: Personalisation; playSound: (name: typeof effects[number]) => void;
  ownershipVisible: boolean; setOwnershipVisible: (v: boolean) => void;
}) {
  const initial = useRef(selection);
  const savedRef = useRef(onSaved); savedRef.current = onSaved;
  const recoveredRef = useRef(onRecovered); recoveredRef.current = onRecovered;
  const [saver, setSaver] = useState<EntrySaver | null>(null);
  useEffect(() => {
    const s = new EntrySaver({ key: vaultKey, account, diary, entry: initial.current.id, revision: initial.current.revision,
      document: initial.current.document, sourceDraft: initial.current.draft?.draft,
      onSaved: (doc, revision) => { savedRef.current(initial.current.id, doc, revision); recoveredRef.current(); } });
    if (initial.current.draft) s.restore(initial.current.document, initial.current.draft.revision);
    registerSaver(s); setSaver(s);
    return () => { registerSaver(null); s.dispose(); };
  }, [vaultKey, account, diary, registerSaver]);
  return saver && <ActiveEditor saver={saver} initial={initial.current.document} cover={cover} coverTitle={coverTitle}
    initiallyOpen={initiallyOpen} onSceneReady={onSceneReady}
    existing={initial.current.revision > 0 || !!initial.current.draft} navigation={navigation}
    personalisation={personalisation} playSound={playSound} ownershipVisible={ownershipVisible} setOwnershipVisible={setOwnershipVisible} />;
}
function ActiveEditor({ saver, initial, cover, coverTitle, initiallyOpen, onSceneReady, existing, navigation, personalisation, playSound, ownershipVisible, setOwnershipVisible }: {
  saver: EntrySaver; initial: EntryDocument; cover: CoverId; coverTitle: string; existing: boolean; navigation: MemoryNavigation;
  initiallyOpen: boolean; onSceneReady: () => void;
  personalisation?: Personalisation; playSound: (name: typeof effects[number]) => void;
  ownershipVisible: boolean; setOwnershipVisible: (v: boolean) => void;
}) {
  const state = useSyncExternalStore(saver.subscribe, saver.snapshot);
  const localOK = useSyncExternalStore(saver.subscribe, saver.draftSnapshot);
  const written = useRef(existing);
  const editor = useRef<import('@tiptap/core').Editor | null>(null);
  const [document, setDocument] = useState(initial);
  const [generation, setGeneration] = useState(0);
  const [resolving, setResolving] = useState(false);
  const [confirmServer, setConfirmServer] = useState(false);
  const [resolutionError, setResolutionError] = useState(false);
  const onEditor = useCallback((e: import('@tiptap/core').Editor | null) => { editor.current = e; }, []);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); void saver.save();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [saver]);
  async function resolveServer() {
    setResolving(true); setResolutionError(false); editor.current?.setEditable(false);
    try { setDocument(await saver.serverVersion()); setGeneration((n) => n + 1); setConfirmServer(false); }
    catch { setResolutionError(true); }
    finally { setResolving(false); editor.current?.setEditable(true); }
  }
  return <section className="writing-workspace">
    <div className="save-status" role="status" aria-live="polite">
      <span className={'save-dot save-dot--' + state} /><span>{labels[state]}</span>
      {(state === 'failed' || state === 'offline' || state === 'dirty') &&
        <button onClick={() => void saver.save()}>{state === 'failed' ? 'Retry' : 'Save'}</button>}
    </div>
    {!localOK && state !== 'saved' && <div className="writing-warning" role="alert">
      Local recovery is unavailable. Keep this tab open until your writing is saved.
    </div>}
    {state === 'failed' && saver.failureReason && <div className="writing-warning" role="alert">
      {saver.failureReason === 'size'
        ? 'This entry exceeds the 512 KiB encrypted limit. Erase some drawings or move writing into a new entry before saving. Your changes remain available here and in local recovery when storage is available.'
        : 'This entry could not be validated. Keep this tab open and copy your writing before leaving.'}
    </div>}
    {state === 'conflict' && <div className="writing-conflict" role="alert">
      A newer version exists. Your writing is kept locally.
      <button disabled={resolving} onClick={() => { setResolving(true); void saver.keepMine().finally(() => setResolving(false)); }}>Keep my version</button>
      <button onClick={() => setConfirmServer(true)}>Load server version</button>
      {confirmServer && <span>Discard local changes? <button onClick={() => void resolveServer()}>Confirm</button>
        <button onClick={() => setConfirmServer(false)}>Cancel</button></span>}
      {resolutionError && <span>Unable to load the server version.</span>}
    </div>}
    <WritingSurface key={generation} initial={document} cover={cover} coverTitle={coverTitle} initiallyOpen={initiallyOpen} onSceneReady={onSceneReady} onEditor={onEditor} photoStore={saver.photos}
      navigation={navigation} personalisation={personalisation} playSound={playSound}
      ownershipVisible={ownershipVisible} setOwnershipVisible={setOwnershipVisible}
      disabled={resolving} onChange={(doc) => {
        if (hasWriting(doc)) written.current = true;
        if (written.current) saver.change(doc);
      }} />
  </section>;
}
