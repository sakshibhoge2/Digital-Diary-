import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Feather, FileDown, LockKeyhole, LogOut, MoreHorizontal, Plus, Settings } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useVault } from '../../hooks/useVault';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useDiaryLibrary, type ShelfDiary } from '../../context/DiaryLibraryContext';
import { shelfBackground } from '../../bookshelf/covers';
import { physicalShelves, shelfForDiary } from '../../bookshelf/physicalLayout';
import { preloadPresentation } from '../../bookshelf/preloadPresentation';
import { usePresentation } from '../../bookshelf/PresentationProvider';
import type { ShelfMotion } from '../../bookshelf/PhysicalShelfScene';
import { DeskBackdrop } from '../../personalisation/DeskBackdrop';
import { deskCatalog } from '../../personalisation/deskCatalog';
import { DiaryEditorDialog, type EditorMode } from '../../components/bookshelf/DiaryEditorDialog';
import { PersonalisationStudio, ExportBackupDialog, ToolSuspense } from '../../components/common/LazyTools';
import { DiaryAudio } from '../../personalisation/DiaryAudio';
import { volumeForEffect } from '../../personalisation/settings';
import './bookshelf.css';
import '@fontsource/great-vibes/latin-400.css';
import '@fontsource/cormorant-garamond/latin-400.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-400-italic.css';
import '@fontsource/noto-serif-devanagari/devanagari-400.css';

const PhysicalShelfScene = lazy(() => import('../../bookshelf/PhysicalShelfScene').then((m) => ({ default: m.PhysicalShelfScene })));

export function BookshelfPage() {
  const { logout } = useAuth();
  const { lock } = useVault();
  const library = useDiaryLibrary();
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();
  const { prepare, activate, clear } = usePresentation();
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<{ mode: EditorMode | 'personalise'; diary?: ShelfDiary; returnFocus: HTMLElement | null } | null>(null);
  const [exportDialog, setExportDialog] = useState<{ diary?: string; returnFocus: HTMLElement | null } | null>(null);
  const returnId = useRef((location.state as { returnDiaryId?: string } | null)?.returnDiaryId);
  const [motion, setMotion] = useState<ShelfMotion | null>(() => returnId.current && !reduced ? { id: returnId.current, direction: 'return' } : null);
  const pendingPresentation = useRef<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [noWebGL, setNoWebGL] = useState(false);
  const [menu, setMenu] = useState<{ diary: ShelfDiary; x: number; y: number; trigger: HTMLButtonElement } | null>(null);
  const deskLayer = useRef<HTMLDivElement>(null);
  const restored = useRef(false);
  const suppressClick = useRef(false);
  const presentationReady = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => () => { if (pendingPresentation.current) clear(pendingPresentation.current); }, [clear]);
  const [error, setError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const audio = useRef(new DiaryAudio());
  useEffect(() => () => audio.current.dispose(), []);
  const layout = useMemo(() => physicalShelves(library.diaries.map((d) => d.id), size.width, size.height), [library.diaries, size]);
  const pages = layout.pages.length;
  const current = Math.min(page, pages - 1);
  const positions = layout.pages[current];
  const selected = library.diaries.find((d) => d.id === motion?.id);
  const ready = useCallback(() => setSceneReady(true), []);
  const unavailable = useCallback(() => { setNoWebGL(true); setSceneReady(false); }, []);
  useEffect(() => {
    if (library.loading || restored.current) return;
    restored.current = true;
    if (returnId.current) {
      setPage(shelfForDiary(layout.pages, returnId.current));
      if (!library.diaries.some((d) => d.id === returnId.current) || reduced || noWebGL) setMotion(null);
    }
  }, [library.loading, library.diaries, layout.pages, reduced, noWebGL]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => { if (!(e.target as Element).closest('.spine-actions-menu, .book-menu-trigger')) setMenu(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(null); menu.trigger.focus(); } };
    window.addEventListener('pointerdown', close); window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape); };
  }, [menu]);
  useEffect(() => {
    const resize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  async function signOut() {
    if (loggingOut) return;
    setLoggingOut(true); setError(''); lock();
    try { await logout(); } catch { setError('Unable to log out. Please try again.'); setLoggingOut(false); }
  }
  function turn(delta: number) { if (!motion) { setMenu(null); setHover(null); setPage(Math.max(0, Math.min(pages - 1, current + delta))); } }
  function open(diary: ShelfDiary) {
    if (motion || suppressClick.current || !diary.metadata) return;
    setMenu(null); setHover(null);
    const sound = diary.metadata.personalisation?.sound;
    if (sound?.effects && !sound.mutedEffects?.includes('Opening diary')) {
      void audio.current.activate({ ...sound, ambient: false }).then(() => audio.current.play('Opening diary', volumeForEffect(sound, 'Opening diary')));
    }
    if (reduced || noWebGL || !sceneReady) navigate('/diary/' + diary.id, { state: { fromShelf: true } });
    else {
      pendingPresentation.current = diary.id;
      prepare(diary.id, diary.metadata, () => {
        pendingPresentation.current = null;
        navigate('/diary/' + diary.id, { state: { fromShelf: true, coverOpened: true } });
      });
      presentationReady.current = preloadPresentation(diary.metadata.personalisation?.environment);
      setMotion({ id: diary.id, direction: 'open' });
    }
  }
  const complete = useCallback((finished: ShelfMotion) => {
    if (finished.direction === 'open') {
      void (presentationReady.current ?? Promise.resolve()).then(() => {
        if (mounted.current) activate(finished.id);
      });
    }
    else { setMotion(null); navigate('/bookshelf', { replace: true, state: null }); }
  }, [activate, navigate]);
  useEffect(() => {
    if ((!noWebGL && !reduced) || !motion) return;
    if (pendingPresentation.current) { clear(pendingPresentation.current); pendingPresentation.current = null; }
    setMotion(null);
    if (motion.direction === 'open') navigate('/diary/' + motion.id, { state: { fromShelf: true } });
    else navigate('/bookshelf', { replace: true, state: null });
  }, [noWebGL, reduced, motion, navigate, clear]);
  const rowTop = layout.base - Math.max(100, ...positions.map((p) => p.height)) - 12;
  return <main className={'shelf-scene' + (motion ? ' shelf-scene--moving' : '')} style={{
    backgroundImage: 'url("' + shelfBackground + '")',
    backgroundSize: layout.imageWidth + 'px ' + layout.imageHeight + 'px',
    backgroundPosition: layout.imageX + 'px ' + layout.imageY + 'px',
  }}>
    <div ref={deskLayer} className="shelf-desk-layer" style={{ opacity: motion?.direction === 'return' ? 1 : 0 }}>
      <DeskBackdrop environment={selected?.metadata?.personalisation?.environment ?? deskCatalog[0].name} />
    </div>
    <div className="physical-shelf-canvas" aria-hidden="true" data-ready={sceneReady}>
      {!noWebGL && <Suspense fallback={null}><PhysicalShelfScene positions={positions} diaries={library.diaries}
        width={size.width} height={size.height} endLimit={layout.right} motion={motion} hover={reduced ? null : hover} deskLayer={deskLayer}
        onComplete={complete} onReady={ready} onUnavailable={unavailable} /></Suspense>}
    </div>
    <header className="shelf-header" inert={!!motion}>
      <div className="shelf-brand"><Feather size={30} strokeWidth={1.3} /><span>Dear Diary</span></div>
      <div className="shelf-header-actions">
        <Link className="shelf-settings-link" to="/settings" aria-label="Account and privacy settings" title="Account and privacy settings"><Settings size={19} /></Link>
        <button type="button" className="shelf-export-button" aria-label="Export & Backup" title="Export & Backup"
          onClick={(e) => setExportDialog({ returnFocus: e.currentTarget })}>
          <FileDown size={18} aria-hidden="true" /> <span>Export &amp; Backup</span>
        </button>
        <button type="button" onClick={() => { lock(); navigate('/vault/unlock', { replace: true }); }}><LockKeyhole size={18} /> <span>Lock diary</span></button>
        <span className="header-rule" aria-hidden="true" />
        <button type="button" onClick={() => { void signOut(); }} disabled={loggingOut}><LogOut size={18} /> <span>{loggingOut ? 'Logging out…' : 'Log out'}</span></button>
      </div>
    </header>
    <div className="shelf-heading" style={{ top: layout.headingTop }}>
      <h1 style={{ fontSize: layout.headingSize }}>My bookshelf</h1>
      <div className="botanical-divider" aria-hidden="true"><span />
        <svg width="27" height="20" viewBox="0 0 27 20" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 17C10 15 16 11 24 3M9 14c-4 0-5-3-5-5 3 0 5 2 5 5Zm5-4c-3-1-4-4-3-7 3 1 5 4 3 7Zm3-2c1-4 4-6 8-6-1 4-4 6-8 6Zm-5 4c3-1 6 0 8 2-3 2-6 2-8-2Z" />
        </svg><span /></div>
    </div>
    {library.loading ? <div className="shelf-notice" role="status" style={{ top: rowTop }}>Opening your bookshelf…</div>
      : library.error ? <div className="shelf-notice" role="alert" style={{ top: rowTop }}>
        <p>{library.error}</p><button onClick={library.reload}>Try again</button></div>
      : <div className="shelf-row" role="group" tabIndex={0} aria-label="Bookshelf"
        inert={!!motion} style={{ left: layout.left, width: layout.available, top: rowTop, height: layout.base - rowTop + 12 }}
        onKeyDown={(event) => {
          suppressClick.current = false;
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault(); turn(event.key === 'ArrowLeft' ? -1 : 1);
          }
        }}
        onPointerDown={() => { suppressClick.current = false; }}
        onTouchStart={(event) => { suppressClick.current = false; touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
        onTouchEnd={(event) => {
          if (!touch.current) return;
          const dx = event.changedTouches[0].clientX - touch.current.x;
          const dy = event.changedTouches[0].clientY - touch.current.y;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { suppressClick.current = true; turn(dx < 0 ? 1 : -1); }
          touch.current = null;
        }}>
        {positions.map((p) => {
          const diary = library.diaries.find((d) => d.id === p.id)!;
          const title = diary.metadata?.title ?? 'Unreadable diary';
          return <div className="spine-control" key={p.id} style={{ left: p.x - p.width / 2 - layout.left,
            top: p.y - p.height / 2 - rowTop, width: p.width, height: p.height }}>
            <button className={'book-face' + (!sceneReady || !diary.metadata ? ' book-face--fallback' : '')} type="button"
              aria-label={'Open diary ' + title} data-cover={diary.metadata?.cover} disabled={!diary.metadata}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(p.id); }}
              onPointerLeave={() => setHover(null)} onFocus={() => setHover(p.id)} onBlur={() => setHover(null)}
              onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } open(diary); }}>
              {(!sceneReady || !diary.metadata) && <span>{title}</span>}
            </button>
            {diary.metadata && <button className="book-menu-trigger" type="button" aria-label={'Actions for ' + title}
              aria-expanded={menu?.diary.id === p.id} onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMenu(menu?.diary.id === p.id ? null : { diary, trigger: e.currentTarget,
                  x: Math.max(8, Math.min(size.width - 170, r.left)), y: Math.min(size.height - 230, r.bottom + 4) });
              }}><MoreHorizontal size={19} /></button>}
            {hover === p.id && !motion && <span className="spine-tooltip" aria-hidden="true">{title}</span>}
          </div>;
        })}
      </div>}
    {!library.loading && !library.error && !library.diaries.length && <p className="shelf-empty">Your bookshelf is waiting for its first diary.</p>}
    {!library.loading && !library.error && <button className="new-diary-button" type="button" inert={!!motion}
      onClick={(event) => setEditor({ mode: 'create', returnFocus: event.currentTarget })}><Plus size={19} /> New diary</button>}
    {pages > 1 && !library.loading && !library.error && <nav className="shelf-pagination" aria-label="Bookshelf pages" inert={!!motion}>
      <button aria-label="Previous shelf" disabled={current === 0} onClick={() => turn(-1)}><ArrowLeft size={20} /></button>
      <span>{current + 1} / {pages}</span>
      <button aria-label="Next shelf" disabled={current === pages - 1} onClick={() => turn(1)}><ArrowRight size={20} /></button>
    </nav>}
    <Link className="shelf-recovery-link" to="/vault/recover?mode=rotate" inert={!!motion}>Rotate recovery key</Link>
    {library.offline && <p className="shelf-error" role="status">Showing encrypted cached diaries while offline.</p>}
    {error && <p className="shelf-error" role="alert">{error}</p>}
    {editor?.mode === 'personalise' && editor.diary?.metadata && <ToolSuspense><PersonalisationStudio
      diary={library.diaries.find((d) => d.id === editor.diary!.id) ?? editor.diary}
      returnFocus={editor.returnFocus} onClose={() => setEditor(null)} /></ToolSuspense>}
    {editor && editor.mode !== 'personalise' && <DiaryEditorDialog mode={editor.mode} diary={editor.diary} returnFocus={editor.returnFocus}
      onCreated={(id) => setPage(shelfForDiary(physicalShelves([...library.diaries.map((d) => d.id), id], size.width, size.height).pages, id))}
      onClose={() => setEditor(null)} />}
    {exportDialog && <ToolSuspense><ExportBackupDialog diaryId={exportDialog.diary} returnFocus={exportDialog.returnFocus}
      onClose={() => setExportDialog(null)} /></ToolSuspense>}
    {menu && <div className="spine-actions-menu book-menu-items" style={{ left: menu.x, top: Math.max(8, menu.y) }}>
      <button onClick={() => { setMenu(null); open(menu.diary); }}>Open diary</button>
      {(['rename', 'cover', 'personalise', 'export'] as const).map((mode) => <button key={mode} onClick={() => {
        setMenu(null); const action = { diary: menu.diary, returnFocus: menu.trigger };
        if (mode === 'export') setExportDialog({ diary: menu.diary.id, returnFocus: menu.trigger });
        else setEditor({ mode, ...action });
      }}>{({ rename: 'Rename diary', cover: 'Change cover', personalise: 'Personalise', export: 'Export & Backup' })[mode]}</button>)}
    </div>}
  </main>;
}
