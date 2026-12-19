import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Feather, FileDown, LockKeyhole, LogOut, Plus, Settings } from 'lucide-react';
import { motion } from 'framer-motion';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useVault } from '../../hooks/useVault';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useDiaryLibrary, type ShelfDiary } from '../../context/DiaryLibraryContext';
import { covers, shelfBackground } from '../../bookshelf/covers';
import { getShelfLayout } from '../../bookshelf/shelfLayout';
import { BookTitle, DiaryBook } from '../../components/bookshelf/DiaryBook';
import { DiaryEditorDialog, type EditorMode } from '../../components/bookshelf/DiaryEditorDialog';
import { PersonalisationStudio } from '../../personalisation/PersonalisationStudio';
import { DiaryAudio } from '../../personalisation/DiaryAudio';
import { volumeForEffect } from '../../personalisation/settings';
import { ExportBackupDialog } from '../../export/ExportBackupDialog';
import './bookshelf.css';
import '@fontsource/great-vibes/latin-400.css';
import '@fontsource/cormorant-garamond/latin-400.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-400-italic.css';
import '@fontsource/noto-serif-devanagari/devanagari-400.css';

export function BookshelfPage() {
  const { logout, user } = useAuth();
  const { lock } = useVault();
  const library = useDiaryLibrary();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<{ mode: EditorMode | 'personalise'; diary?: ShelfDiary; returnFocus: HTMLElement | null } | null>(null);
  const [exportDialog, setExportDialog] = useState<{ diary?: string; returnFocus: HTMLElement | null } | null>(null);
  const [lift, setLift] = useState<{ diary: ShelfDiary; rect: DOMRect } | null>(null);
  const [error, setError] = useState('');
  const [loggingOut, setLoggingOut] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const audio = useRef(new DiaryAudio());
  useEffect(() => () => audio.current.dispose(), []);
  const layout = getShelfLayout(size.width, size.height);
  const booksPerShelf = Math.max(1, layout.count - 1);
  const pages = Math.max(1, Math.ceil(library.diaries.length / booksPerShelf));
  const current = Math.min(page, pages - 1);
  const items = library.diaries.slice(current * booksPerShelf, (current + 1) * booksPerShelf);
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
  function turn(delta: number) { setPage(Math.max(0, Math.min(pages - 1, current + delta))); }
  function open(diary: ShelfDiary, rect: DOMRect) {
    if (lift || !diary.metadata) return;
    const sound = diary.metadata.personalisation?.sound;
    if (sound?.effects && !sound.mutedEffects?.includes('Opening diary')) {
      void audio.current.activate({ ...sound, ambient: false }).then(() => audio.current.play('Opening diary', volumeForEffect(sound, 'Opening diary')));
    }
    if (reduced) navigate('/diary/' + diary.id);
    else setLift({ diary, rect });
  }
  const liftHeight = Math.min(size.height * .64, size.width * .78);
  const liftWidth = liftHeight * 1070 / 1470;
  return <main className="shelf-scene" style={{
    backgroundImage: 'url("' + shelfBackground + '")',
    backgroundSize: layout.imageWidth + 'px ' + layout.imageHeight + 'px',
    backgroundPosition: layout.imageX + 'px ' + layout.imageY + 'px',
  }}>
    <header className="shelf-header">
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
    {library.loading ? <div className="shelf-notice" role="status" style={{ top: layout.bookTop }}>Opening your bookshelf…</div>
      : library.error ? <div className="shelf-notice" role="alert" style={{ top: layout.bookTop }}>
        <p>{library.error}</p><button onClick={library.reload}>Try again</button></div>
      : <div className="shelf-row" role="group" tabIndex={0} aria-label="Bookshelf"
        style={{ left: layout.left, width: layout.available, top: layout.bookTop, height: layout.bookHeight, gap: layout.gap }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault(); turn(event.key === 'ArrowLeft' ? -1 : 1);
          }
        }}
        onTouchStart={(event) => { touch.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
        onTouchEnd={(event) => {
          if (!touch.current) return;
          const dx = event.changedTouches[0].clientX - touch.current.x;
          const dy = event.changedTouches[0].clientY - touch.current.y;
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) turn(dx < 0 ? 1 : -1);
          touch.current = null;
        }}>
        {items.map((diary) => <DiaryBook key={diary.id} diary={diary} imageWidth={layout.imageBookWidth}
          imageHeight={layout.bookHeight} onOpen={(rect) => open(diary, rect)}
          onAction={(mode, returnFocus) => mode === 'export' ? setExportDialog({ diary: diary.id, returnFocus })
            : setEditor({ mode, diary, returnFocus })} />)}
        <div className="new-book-slot" style={{ width: layout.solidWidth, height: layout.bookHeight }}>
          <button className="new-book" type="button" onClick={(event) => setEditor({ mode: 'create', returnFocus: event.currentTarget })}>
            <Plus size={38} strokeWidth={1.3} /><span>New diary</span>
          </button>
        </div>
      </div>}
    {pages > 1 && !library.loading && !library.error && <nav className="shelf-pagination" aria-label="Bookshelf pages">
      <button aria-label="Previous shelf" disabled={current === 0} onClick={() => turn(-1)}><ArrowLeft size={20} /></button>
      <span>{current + 1} / {pages}</span>
      <button aria-label="Next shelf" disabled={current === pages - 1} onClick={() => turn(1)}><ArrowRight size={20} /></button>
    </nav>}
    <Link className="shelf-recovery-link" to="/vault/recover?mode=rotate">Rotate recovery key</Link>
    {user && !user.isEmailVerified && <Link className="shelf-verification-link" to="/settings?tab=security">Verify email</Link>}
    {library.offline && <p className="shelf-error" role="status">Showing encrypted cached diaries while offline.</p>}
    {error && <p className="shelf-error" role="alert">{error}</p>}
    {editor?.mode === 'personalise' && editor.diary?.metadata && <PersonalisationStudio
      diary={library.diaries.find((d) => d.id === editor.diary!.id) ?? editor.diary}
      returnFocus={editor.returnFocus} onClose={() => setEditor(null)} />}
    {editor && editor.mode !== 'personalise' && <DiaryEditorDialog mode={editor.mode} diary={editor.diary} returnFocus={editor.returnFocus}
      onCreated={() => setPage(Math.floor(library.diaries.length / booksPerShelf))} onClose={() => setEditor(null)} />}
    {exportDialog && <ExportBackupDialog diaryId={exportDialog.diary} returnFocus={exportDialog.returnFocus}
      onClose={() => setExportDialog(null)} />}
    {lift?.diary.metadata && <>
      <motion.div className="desk-transition" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
        transition={{ duration: .65, delay: .25 }} />
      <motion.div className="lifted-book" initial={{ left: lift.rect.left, top: lift.rect.top, width: lift.rect.width, height: lift.rect.height }}
        animate={{ left: (size.width - liftWidth) / 2, top: (size.height - liftHeight) / 2, width: liftWidth, height: liftHeight }}
        transition={{ duration: .95, ease: [.22, 1, .36, 1] }}
        onAnimationComplete={() => navigate('/diary/' + lift.diary.id, { state: { lifted: true } })}>
        <img src={covers[lift.diary.metadata.cover]} alt="" />
        <BookTitle title={lift.diary.metadata.title} cover={lift.diary.metadata.cover} width={liftWidth} settings={lift.diary.metadata.personalisation} />
      </motion.div>
    </>}
  </main>;
}
