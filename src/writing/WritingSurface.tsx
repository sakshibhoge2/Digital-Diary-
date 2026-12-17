import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { diaryAssets } from '../assets/images/diaryAssets';
import { getAuthOverlayBounds } from '../components/diary/diaryLayout';
import { WebGLErrorBoundary } from '../components/common/WebGLErrorBoundary';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { displayDate, type EntryDocument } from './entry';
import { safeClipboard, writingExtensions } from './editorExtensions';
import { WritingToolbar } from './WritingToolbar';
import { snapshotPage } from './pageSnapshot';
import { WritingTurn, type WritingTurnData } from './WritingTurn';
import type { PageTurnDirection } from '../components/three/diary/TurningPage';

const DiaryScene = lazy(() => import('../components/three/DiaryScene').then((m) => ({ default: m.DiaryScene })));
const noop = () => {};
type Props = {
  initial: EntryDocument; cover: import('../bookshelf/covers').CoverId; coverTitle: string;
  onChange: (document: EntryDocument) => void; onEditor?: (editor: Editor | null) => void; disabled?: boolean;
};
export function WritingSurface({ initial, cover, coverTitle, onChange, onEditor, disabled = false }: Props) {
  const reduced = useReducedMotion();
  const documentRef = useRef(initial);
  const [documentState, setDocumentState] = useState(initial);
  const changeRef = useRef(onChange); changeRef.current = onChange;
  const editorRef = useRef<Editor | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [open, setOpen] = useState(reduced);
  const [finished, setFinished] = useState(reduced);
  const [fallback, setFallback] = useState(false);
  const [spread, setSpread] = useState(0);
  const spreadRef = useRef(0);
  const [pages, setPages] = useState(1);
  const [turn, setTurn] = useState<WritingTurnData | null>(null);
  const pendingTurn = useRef<{ direction: PageTurnDirection; front: HTMLCanvasElement } | null>(null);
  const turnId = useRef(0);
  const frame = useRef(0);
  const navigating = useRef(false);
  const selecting = useRef(false);
  const mobile = size.width <= 740;
  const visible = mobile ? 1 : 2;
  const bounds = useMemo(() => getAuthOverlayBounds(Math.max(1, size.width), Math.max(1, size.height), mobile), [size, mobile]);
  const pageWidth = bounds.width / visible;
  const margin = pageWidth * .09;
  const columnWidth = Math.max(1, pageWidth - margin * 2);
  const gap = margin * 2;
  const step = columnWidth + gap;
  const bodyHeight = Math.max(1, bounds.height * .74);
  const layoutRef = useRef({ step, gap, columnWidth, visible });
  layoutRef.current = { step, gap, columnWidth, visible };
  const moveRef = useRef<(index: number, animate?: boolean) => void>(() => {});
  const measureRef = useRef<() => void>(() => {});
  const editor = useEditor({
    extensions: writingExtensions, content: initial.content, immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: { spellcheck: 'false', autocorrect: 'off', autocomplete: 'off', 'aria-label': 'Diary writing area' },
      handlePaste: (view, event) => editorRef.current ? safeClipboard(editorRef.current).handlePaste(view, event) : false,
      handleDOMEvents: {
        copy: (view, event) => editorRef.current ? safeClipboard(editorRef.current).handleDOMEvents.copy(view, event) : false,
        cut: (view, event) => editorRef.current ? safeClipboard(editorRef.current).handleDOMEvents.cut(view, event) : false,
        compositionend: () => { scheduleMeasure(); return false; },
      },
    },
    onUpdate: ({ editor: e }) => {
      const next = { ...documentRef.current, content: e.getJSON() };
      documentRef.current = next;
      setDocumentState(next);
      changeRef.current(next);
      scheduleMeasure();
    },
    onSelectionUpdate: () => scheduleMeasure(),
  });
  editorRef.current = editor;
  useEffect(() => { editor?.setEditable(!disabled); }, [editor, disabled]);
  function scheduleMeasure() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => measureRef.current());
  }
  const done = useCallback(() => setTurn(null), []);
  const ready = useCallback(() => { requestAnimationFrame(() => setOpen(true)); }, []);
  const complete = useCallback((opened: boolean) => { if (opened) setFinished(true); }, []);
  const unavailable = useCallback(() => { setFallback(true); setFinished(true); }, []);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => { const r = stage.getBoundingClientRect(); setSize({ width: r.width, height: r.height }); };
    const observer = new ResizeObserver(update); observer.observe(stage); update();
    return () => observer.disconnect();
  }, []);
  useEffect(() => { onEditor?.(editor); return () => onEditor?.(null); }, [editor, onEditor]);
  useEffect(() => {
    const viewport = window.visualViewport;
    const desk = stageRef.current?.closest<HTMLElement>('.writing-desk');
    if (!viewport || !desk || !editor) return;
    let frame = 0;
    const keepCaretVisible = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (window.innerWidth > 740 || !editor.view.hasFocus() || editor.isDestroyed) return;
          try {
            const caret = editor.view.coordsAtPos(editor.state.selection.head);
            const bounds = desk.getBoundingClientRect();
            const top = Math.max(bounds.top, viewport.offsetTop) + 12;
            const bottom = Math.min(bounds.bottom, viewport.offsetTop + viewport.height) - 12;
            if (caret.bottom > bottom) desk.scrollTop += caret.bottom - bottom;
            else if (caret.top < top) desk.scrollTop -= top - caret.top;
          } catch { /* The editor may be unmounting during a lock. */ }
        });
      });
    };
    viewport.addEventListener('resize', keepCaretVisible);
    return () => { cancelAnimationFrame(frame); viewport.removeEventListener('resize', keepCaretVisible); };
  }, [editor]);
  useEffect(() => {
    let active = true;
    document.fonts.ready.then(() => { if (active) scheduleMeasure(); });
    const loaded = () => scheduleMeasure();
    document.fonts.addEventListener('loadingdone', loaded);
    return () => { active = false; cancelAnimationFrame(frame.current); document.fonts.removeEventListener('loadingdone', loaded); };
  }, []);
  useEffect(() => { scheduleMeasure(); }, [editor, size, finished, documentState.preferences.size]);
  useEffect(() => {
    const up = () => { selecting.current = false; };
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);
  function columnAt(pos: number) {
    if (!editor) return 0;
    const root = editor.view.dom.getBoundingClientRect();
    try { return Math.max(0, Math.floor((editor.view.coordsAtPos(pos).left - root.left + 2) / layoutRef.current.step)); }
    catch { return 0; }
  }
  function move(index: number, animate = true) {
    const old = spreadRef.current;
    if (index === old || index < 0) return;
    const direction = index > old ? 'right-to-left' : 'left-to-right';
    const leaf = paperRef.current?.querySelectorAll<HTMLElement>('.writing-leaf')[mobile ? 0 : direction === 'right-to-left' ? 1 : 0];
    if (animate && !reduced && leaf && paperRef.current) {
      pendingTurn.current = { direction, front: snapshotPage(paperRef.current, leaf.getBoundingClientRect()) };
    }
    spreadRef.current = index; setSpread(index);
  }
  moveRef.current = move;
  measureRef.current = () => {
    if (!editor || !finished || !size.width || !size.height) return;
    const root = editor.view.dom;
    const { step: s, gap: g, visible: v } = layoutRef.current;
    const count = Math.max(1, Math.ceil((root.scrollWidth + g - 2) / s));
    setPages(count);
    if (editor.isFocused && !editor.view.composing && editor.state.selection.empty && !selecting.current && !navigating.current) {
      const target = Math.floor(columnAt(editor.state.selection.head) / v);
      if (target !== spreadRef.current) moveRef.current(target);
    } else if (spreadRef.current > Math.floor((count - 1) / v) && !navigating.current) {
      moveRef.current(Math.floor((count - 1) / v), false);
    }
  };
  useLayoutEffect(() => {
    const pending = pendingTurn.current;
    if (!pending || !paperRef.current) return;
    pendingTurn.current = null;
    const leaf = paperRef.current.querySelectorAll<HTMLElement>('.writing-leaf')[mobile ? 0 : pending.direction === 'right-to-left' ? 0 : 1];
    if (leaf) setTurn({ id: ++turnId.current, direction: pending.direction, front: pending.front,
      back: snapshotPage(paperRef.current, leaf.getBoundingClientRect()) });
  }, [spread, mobile]);
  function navigatePage(index: number) {
    if (!editor || index < 0 || index > Math.floor((pages - 1) / visible)) return;
    navigating.current = true;
    const targetColumn = index * visible;
    let lo = 1, hi = Math.max(1, editor.state.doc.content.size - 1);
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (columnAt(mid) < targetColumn) lo = mid + 1; else hi = mid;
    }
    move(index);
    editor.commands.setTextSelection(Math.min(lo, editor.state.doc.content.size - 1));
    requestAnimationFrame(() => {
      navigating.current = false;
      if (!mobile && !editor.isDestroyed && !disabled) editor.view.focus();
    });
  }
  function patch(values: Partial<EntryDocument>) {
    const next = { ...documentRef.current, ...values };
    documentRef.current = next; setDocumentState(next); changeRef.current(next);
  }
  const lineHeight = useMemo(() => {
    let max = documentState.preferences.size;
    const visit = (n: import('@tiptap/core').JSONContent) => {
      for (const mark of n.marks || []) if (mark.type === 'textStyle' && mark.attrs?.fontSize) max = Math.max(max, parseInt(mark.attrs.fontSize, 10) || 0);
      n.content?.forEach(visit);
    };
    visit(documentState.content);
    return Math.ceil(max * 1.5);
  }, [documentState]);
  const spreadCount = Math.max(1, Math.ceil(pages / visible));
  return <>
    <WritingToolbar editor={disabled ? null : editor} document={documentState} onPreferences={patch} />
    <div className={'writing-stage' + (fallback ? ' writing-stage--fallback' : '')} ref={stageRef}>
      {!fallback && size.width > 0 && <div className="writing-scene">
        <WebGLErrorBoundary onError={unavailable}><Suspense fallback={null}>
          <DiaryScene isOpen={open} pageTurn={null} onOpen={noop} onCoverTransitionComplete={complete}
            onPageTurnComplete={noop} onPageTurnClipsChange={noop} onCameraFrame={noop} onReady={ready}
            selectedCover={cover} selectedTitle={coverTitle} onUnavailable={unavailable} instantResize />
        </Suspense></WebGLErrorBoundary>
      </div>}
      {finished && size.width > 0 && <div className="writing-paper" ref={paperRef}
        style={{ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
          '--writing-line': lineHeight + 'px' } as React.CSSProperties}>
        {Array.from({ length: visible }, (_, i) => <div key={i} className={'writing-leaf paper-' + documentState.paper}
          style={{ left: (i * 100 / visible) + '%', width: (100 / visible) + '%' }} />)}
        {spread === 0 && <div className="writing-heading" style={{ width: pageWidth, paddingInline: margin }}>
          <label className="entry-date"><span>{displayDate(documentState.date)}</span>
            <input type="date" aria-label="Entry date" disabled={disabled} value={documentState.date}
              onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* Native date input remains usable. */ } }}
              onChange={(e) => { if (e.target.value) patch({ date: e.target.value }); }} />
          </label>
          <input className="entry-title" aria-label="Entry title" placeholder="Give this moment a title..."
            spellCheck={false} autoComplete="off" disabled={disabled} value={documentState.title} maxLength={240}
            onChange={(e) => patch({ title: e.target.value })} />
        </div>}
        <div className="writing-body-window" style={{ left: margin, width: bounds.width - margin * 2,
          top: bounds.height * .18, height: bodyHeight }}
          onPointerDown={() => { selecting.current = true; }} onPointerUp={() => { selecting.current = false; }}
          onKeyDown={(e) => {
            if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
              e.preventDefault(); navigatePage(spread + (e.key === 'ArrowRight' ? 1 : -1));
            }
          }}>
          <div className="writing-flow" style={{ width: columnWidth, left: -spread * visible * step,
            '--column-width': columnWidth + 'px', '--column-gap': gap + 'px' } as React.CSSProperties}>
            <EditorContent editor={editor} />
            {!documentState.content.content?.some((n) => n.content?.length) &&
              <span className="writing-placeholder" aria-hidden="true">Dear Diary...</span>}
          </div>
        </div>
        {Array.from({ length: visible }, (_, i) => <span className="leaf-number" key={i}
          style={{ left: (i * 100 / visible) + '%', width: (100 / visible) + '%' }}>{spread * visible + i + 1}</span>)}
        <WritingTurn turn={turn} mobile={mobile} height={bounds.height} done={done} />
      </div>}
    </div>
    <nav className="writing-pages" aria-label="Page navigation">
      <button type="button" aria-label="Previous pages" disabled={spread === 0} onClick={() => navigatePage(spread - 1)}><ChevronLeft /></button>
      <span>{mobile ? 'Page ' + (spread + 1) : 'Pages ' + (spread * 2 + 1) + '–' + (spread * 2 + 2)} of {Math.max(pages, visible)}</span>
      <button type="button" aria-label="Next pages" disabled={spread + 1 >= spreadCount} onClick={() => navigatePage(spread + 1)}><ChevronRight /></button>
    </nav>
  </>;
}
