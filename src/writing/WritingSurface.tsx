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
import { Mapping } from '@tiptap/pm/transform';
import { DrawingLayer } from '../drawing/DrawingLayer';
import { DrawingToolbar } from '../drawing/DrawingToolbar';
import { DrawingHistory, mapStrokes } from '../drawing/DrawingHistory';
import { makeAnchor, materializePage, projectDrawings } from '../drawing/anchors';
import { eraseDrawings } from '../drawing/eraser';
import { clearStrokeCache, sameProjection } from '../drawing/StrokeRenderer';
import { defaultBrush, type Brush, type DrawingPoint, type DrawingStroke, type PageAnchor, type ProjectedStroke } from '../drawing/drawing.types';

const DiaryScene = lazy(() => import('../components/three/DiaryScene').then((m) => ({ default: m.DiaryScene })));
const noop = () => {};
// Measure text in a fixed paper coordinate system, then scale the whole page to fit.
// This keeps line breaks and drawing anchors stable across viewport sizes.
const LOGICAL_PAGE_WIDTH = 440;
const LOGICAL_MARGIN = LOGICAL_PAGE_WIDTH * .09;
const LOGICAL_COLUMN_WIDTH = LOGICAL_PAGE_WIDTH - LOGICAL_MARGIN * 2;
const LOGICAL_GAP = LOGICAL_MARGIN * 2;
const NO_STROKES: ProjectedStroke[] = [];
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
  const [textPages, setTextPages] = useState(1);
  const [extraPages, setExtraPages] = useState(1);
  const [mode, setMode] = useState<'type' | 'draw'>('type');
  const [brush, setBrush] = useState<Brush>(defaultBrush);
  const history = useRef(new DrawingHistory());
  const [, refreshHistory] = useState(0);
  const [projected, setProjected] = useState<ProjectedStroke[]>([]);
  const turning = useRef(false);
  const [turn, setTurn] = useState<WritingTurnData | null>(null);
  const pendingTurn = useRef<{ direction: PageTurnDirection; front: HTMLCanvasElement } | null>(null);
  const turnId = useRef(0);
  const frame = useRef(0);
  const navigating = useRef(false);
  const selecting = useRef(false);
  const mobile = size.width <= 740;
  const visible = mobile ? 1 : 2;
  const previousVisible = useRef(visible);
  useLayoutEffect(() => {
    if (previousVisible.current === visible) return;
    const next = Math.floor(spreadRef.current * previousVisible.current / visible);
    previousVisible.current = visible; spreadRef.current = next; setSpread(next);
    pendingTurn.current = null; turning.current = false; setTurn(null);
  }, [visible]);
  const bounds = useMemo(() => getAuthOverlayBounds(Math.max(1, size.width), Math.max(1, size.height), mobile), [size, mobile]);
  const pageWidth = bounds.width / visible;
  const margin = pageWidth * .09;
  const step = pageWidth;
  const bodyHeight = Math.max(1, bounds.height * .74);
  const paperScale = Math.max(.001, pageWidth / LOGICAL_PAGE_WIDTH);
  const paperLayout = useMemo(() => ({ step, margin, pageWidth, height: bounds.height }), [step, margin, pageWidth, bounds.height]);
  const pages = Math.max(textPages, extraPages, ...projected.map((p) => p.page + 1));
  const previousPages = useRef(new Map<number, ProjectedStroke[]>());
  const strokesByPage = useMemo(() => {
    const result = new Map<number, ProjectedStroke[]>();
    for (const p of projected) { const list = result.get(p.page) || []; list.push(p); result.set(p.page, list); }
    for (const [page, list] of result) {
      const previous = previousPages.current.get(page);
      if (previous?.length === list.length && previous.every((p, i) => sameProjection(p, list[i]))) result.set(page, previous);
    }
    previousPages.current = result;
    return result;
  }, [projected]);
  const layoutRef = useRef({ step, visible });
  layoutRef.current = { step, visible };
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
    onTransaction: ({ transaction, appendedTransactions }) => {
      const changes = [transaction, ...appendedTransactions].filter((t) => t.docChanged);
      if (!changes.length) return;
      const mapping = new Mapping();
      for (const change of changes) mapping.appendMapping(change.mapping);
      const drawings = documentRef.current.drawings;
      if (drawings?.strokes.length) {
        const strokes = mapStrokes(drawings.strokes, mapping);
        if (strokes !== drawings.strokes) documentRef.current = { ...documentRef.current, drawings: { version: 1, strokes } };
      }
      history.current.map(mapping);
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
  useEffect(() => {
    editor?.setEditable(!disabled && mode === 'type', false);
    if (mode === 'draw') editor?.commands.blur();
  }, [editor, disabled, mode]);
  useEffect(() => () => { history.current.clear(); clearStrokeCache(); }, []);
  useLayoutEffect(() => {
    if (!editor || !finished || !size.width || !size.height) return;
    const strokes = documentState.drawings?.strokes || [];
    setProjected(projectDrawings(strokes, editor, paperLayout));
  }, [editor, finished, size.width, size.height, paperLayout, documentState.content, documentState.drawings, spread, visible]);
  function scheduleMeasure() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => measureRef.current());
  }
  const done = useCallback(() => {
    turning.current = false; setTurn(null);
    requestAnimationFrame(() => measureRef.current());
  }, []);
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
    if (index === old || index < 0 || turning.current) return;
    const direction = index > old ? 'right-to-left' : 'left-to-right';
    const leaf = paperRef.current?.querySelectorAll<HTMLElement>('.writing-leaf')[mobile ? 0 : direction === 'right-to-left' ? 1 : 0];
    // Large edits can jump many sheets. Animate adjacent turns only.
    if (animate && Math.abs(index - old) === 1 && !reduced && leaf && paperRef.current) {
      turning.current = true;
      pendingTurn.current = { direction, front: snapshotPage(paperRef.current, leaf.getBoundingClientRect()) };
    }
    spreadRef.current = index; setSpread(index);
  }
  moveRef.current = move;
  measureRef.current = () => {
    if (!editor || !finished || !size.width || !size.height) return;
    const root = editor.view.dom;
    const { visible: v } = layoutRef.current;
    const count = Math.max(1, Math.ceil((root.scrollWidth + LOGICAL_GAP - 2) / LOGICAL_PAGE_WIDTH));
    setTextPages(count);
    if (mode === 'type' && editor.isFocused && !editor.view.composing && editor.state.selection.empty && !selecting.current && !navigating.current) {
      const target = Math.floor(columnAt(editor.state.selection.head) / v);
      if (target !== spreadRef.current) moveRef.current(target);
    } else if (spreadRef.current > Math.floor((pages - 1) / v) && !navigating.current && !turning.current) {
      moveRef.current(Math.floor((pages - 1) / v), false);
    }
  };
  useLayoutEffect(() => {
    const pending = pendingTurn.current;
    if (!pending || !paperRef.current) return;
    pendingTurn.current = null;
    const leaf = paperRef.current.querySelectorAll<HTMLElement>('.writing-leaf')[mobile ? 0 : pending.direction === 'right-to-left' ? 0 : 1];
    if (leaf) setTurn({ id: ++turnId.current, direction: pending.direction, front: pending.front,
      back: snapshotPage(paperRef.current, leaf.getBoundingClientRect()) });
    else turning.current = false;
  }, [spread, mobile]);
  function navigatePage(index: number) {
    if (!editor || turning.current || index < 0) return;
    if (index > Math.floor((pages - 1) / visible)) {
      if (mode !== 'draw' || index !== spreadRef.current + 1) return;
      setExtraPages((index + 1) * visible);
    }
    navigating.current = true;
    const targetColumn = index * visible;
    let lo = 1, hi = Math.max(1, editor.state.doc.content.size - 1);
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (columnAt(mid) < targetColumn) lo = mid + 1; else hi = mid;
    }
    move(index);
    if (mode === 'type' && targetColumn < textPages) editor.commands.setTextSelection(Math.min(lo, editor.state.doc.content.size - 1));
    requestAnimationFrame(() => {
      navigating.current = false;
      if (mode === 'type' && targetColumn < textPages && !mobile && !editor.isDestroyed && !disabled) editor.view.focus();
    });
  }
  function patch(values: Partial<EntryDocument>) {
    const next = { ...documentRef.current, ...values };
    documentRef.current = next; setDocumentState(next); changeRef.current(next);
  }
  function setStrokes(strokes: DrawingStroke[], remember = true) {
    const before = documentRef.current.drawings?.strokes || [];
    if (strokes === before) return;
    if (remember) history.current.commit(before);
    patch({ drawings: { version: 1, strokes } });
    refreshHistory((n) => n + 1);
  }
  function undoDrawing() {
    const next = history.current.undo(documentRef.current.drawings?.strokes || []);
    if (next) setStrokes(next, false);
  }
  function redoDrawing() {
    const next = history.current.redo(documentRef.current.drawings?.strokes || []);
    if (next) setStrokes(next, false);
  }
  useEffect(() => {
    if (mode !== 'draw') return;
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || disabled) return;
      const key = event.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        event.preventDefault(); event.stopPropagation();
        if (key === 'y' || event.shiftKey) redoDrawing(); else undoDrawing();
      }
    };
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  }, [mode, disabled]);
  function anchorAt(page: number, x: number, y: number): PageAnchor {
    if (!editor) throw new Error('Editor is unavailable.');
    return makeAnchor(editor, paperLayout, page, x, y);
  }
  function finishDrawing(page: number, selectedBrush: Brush, points: DrawingPoint[], anchor: PageAnchor, seed: number, endAnchor?: PageAnchor) {
    if (disabled) return;
    const all = documentRef.current.drawings?.strokes || [];
    if (selectedBrush.tool === 'eraser') {
      const parts = projected.filter((p) => p.page === page && p.sourceId);
      const originals = parts.map((p) => p.stroke);
      const untouched = eraseDrawings(originals, parts, points, selectedBrush.width / 2, 'stroke');
      const remaining = new Set(untouched.map((s) => s.id));
      const touched = new Set(parts.filter((p) => !remaining.has(p.stroke.id)).map((p) => p.sourceId!));
      const materialized = materializePage(all, projected, page, touched);
      const next = eraseDrawings(materialized.strokes, materialized.projected.filter((p) => p.page === page), points,
        selectedBrush.width / 2, selectedBrush.eraser);
      if (next !== materialized.strokes) setStrokes(next);
    } else {
      let textRange: DrawingStroke['textRange'];
      const first = points[0], last = points[points.length - 1];
      if (selectedBrush.tool === 'highlighter' && anchor.kind === 'text' && endAnchor?.kind === 'text' &&
        anchor.page === endAnchor.page && anchor.position !== endAnchor.position &&
        points.every((p) => Math.abs(p[1] - first[1]) <= selectedBrush.width * .6)) {
        const start = anchor.position < endAnchor.position ? anchor : endAnchor;
        const end = anchor.position < endAnchor.position ? endAnchor.position : anchor.position;
        const point = start === anchor ? first : last;
        textRange = { end, offset: Math.max(-100, Math.min(150, point[1] - start.y)) };
        anchor = start;
      }
      setStrokes([...all, { id: crypto.randomUUID(), anchor, tool: selectedBrush.tool, color: selectedBrush.color,
        width: selectedBrush.width, opacity: selectedBrush.opacity, seed, points, ...(textRange ? { textRange } : {}) }]);
    }
  }
  function clearPage(page: number) {
    const all = documentRef.current.drawings?.strokes || [];
    const materialized = materializePage(all, projected, page);
    const ids = new Set(materialized.projected.filter((p) => p.page === page).map((p) => p.stroke.id));
    if (ids.size) setStrokes(materialized.strokes.filter((s) => !ids.has(s.id)));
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
    <DrawingToolbar mode={mode} setMode={setMode} brush={brush} setBrush={setBrush} disabled={disabled}
      canUndo={history.current.canUndo()} canRedo={history.current.canRedo()} undo={undoDrawing} redo={redoDrawing}
      pages={Array.from({ length: visible }, (_, i) => spread * visible + i)} clearPage={clearPage} />
    {mode === 'type' && <WritingToolbar editor={disabled ? null : editor} document={documentState} onPreferences={patch} />}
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
          '--writing-line': lineHeight * paperScale + 'px' } as React.CSSProperties}>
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
          <div className="writing-flow" data-paper-scale={paperScale} style={{ width: LOGICAL_COLUMN_WIDTH,
            height: bodyHeight / paperScale, bottom: 'auto', left: -spread * visible * step,
            transform: 'scale(' + paperScale + ')', transformOrigin: 'top left',
            '--writing-line': lineHeight + 'px', '--column-width': LOGICAL_COLUMN_WIDTH + 'px',
            '--column-gap': LOGICAL_GAP + 'px' } as React.CSSProperties}>
            <EditorContent editor={editor} />
            {!documentState.content.content?.some((n) => n.content?.length) &&
              <span className="writing-placeholder" aria-hidden="true">Dear Diary...</span>}
          </div>
        </div>
        {Array.from({ length: visible }, (_, slot) => {
          const page = spread * visible + slot;
          return <DrawingLayer key={page} page={page} slot={slot} visible={visible} strokes={strokesByPage.get(page) || NO_STROKES}
            brush={brush} active={mode === 'draw' && !disabled && !turn} onAnchor={anchorAt} onFinish={finishDrawing} />;
        })}
        {documentState.drawings?.strokes.some((s) => s.anchor.detached) && <div className="drawing-anchor-warning" role="status">
          Some drawings remain on their original pages because their attached text was removed.
        </div>}
        {Array.from({ length: visible }, (_, i) => <span className="leaf-number" key={i}
          style={{ left: (i * 100 / visible) + '%', width: (100 / visible) + '%' }}>{spread * visible + i + 1}</span>)}
        <WritingTurn turn={turn} mobile={mobile} height={bounds.height} done={done} />
      </div>}
    </div>
    <nav className="writing-pages" aria-label="Page navigation">
      <button type="button" aria-label="Previous pages" disabled={spread === 0} onClick={() => navigatePage(spread - 1)}><ChevronLeft /></button>
      <span>{mobile ? 'Page ' + (spread + 1) : 'Pages ' + (spread * 2 + 1) + '–' + (spread * 2 + 2)} of {spreadCount * visible}</span>
      <button type="button" aria-label="Next pages" disabled={!!turn || (mode !== 'draw' && spread + 1 >= spreadCount)} onClick={() => navigatePage(spread + 1)}><ChevronRight /></button>
    </nav>
  </>;
}
