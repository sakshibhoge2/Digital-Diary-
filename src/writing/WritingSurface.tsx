import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { diaryAssets } from '../assets/images/diaryAssets';
import { getAuthOverlayBounds } from '../components/diary/diaryLayout';
import { WebGLErrorBoundary } from '../components/common/WebGLErrorBoundary';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { type EntryDocument } from './entry';
import { useDisplayDate } from '../account/useDisplayDate';
import { safeClipboard, writingExtensions } from './editorExtensions';
import { WritingToolbar } from './WritingToolbar';
import { snapshotPage } from './pageSnapshot';
import { StationaryPage, WritingTurn, type WritingTurnData } from './WritingTurn';
import type { PageTurnDirection } from '../components/three/diary/TurningPage';
import { Mapping } from '@tiptap/pm/transform';
import { DrawingLayer } from '../drawing/DrawingLayer';
import { DrawingToolbar, type WritingMode } from '../drawing/DrawingToolbar';
import { DrawingHistory, mapStrokes } from '../drawing/DrawingHistory';
import { caret, makeAnchor, materializePage, projectDrawings } from '../drawing/anchors';
import { eraseDrawings } from '../drawing/eraser';
import { clearStrokeCache, sameProjection } from '../drawing/StrokeRenderer';
import { defaultBrush, type Brush, type DrawingPoint, type DrawingStroke, type PageAnchor, type ProjectedStroke } from '../drawing/drawing.types';
import { PhotoLayer, type ProjectedPhoto } from '../photos/PhotoLayer';
import { fitPhoto, type Geometry } from '../photos/geometry';
import { PhotoToolbar } from '../photos/PhotoToolbar';
import { projectPhotos } from '../photos/photoLayout';
import type { Photo } from '../photos/photo.types';
import type { PhotoStore } from '../photos/PhotoStore';
import { assetFor, preloadStationery } from '../studio/catalog';
import { StationeryDrawer, DECORATION_DRAG_TYPE } from '../studio/StationeryDrawer';
import { DecorationToolbar } from '../studio/DecorationToolbar';
import { mapAnchored, nextOrder, projectDecorations, reorderScrapbook, ScrapbookHistory, type Scrapbook } from '../studio/scrapbook';
import type { Decoration, ProjectedDecoration } from '../studio/decoration.types';
import { MemoryNavigationBar, MemoryPages } from '../memories/MemoryPages';
import type { MemoryNavigation } from '../memories/navigation';
import type { Bookmark, MemoryMetadata, RibbonColor } from '../memories/memory.types';
import { localDate } from './entry';
import { OwnershipPage, paperVariables } from '../personalisation/Preview';
import { paperSpacing, type Personalisation, type effects } from '../personalisation/settings';

const DiaryScene = lazy(() => import('../components/three/DiaryScene').then((m) => ({ default: m.DiaryScene })));
const noop = () => {};
// Measure text in a fixed paper coordinate system, then scale the whole page to fit.
// This keeps line breaks and drawing anchors stable across viewport sizes.
const LOGICAL_PAGE_WIDTH = 440;
const NO_STROKES: ProjectedStroke[] = [];
type Props = {
  initial: EntryDocument; cover: import('../bookshelf/covers').CoverId; coverTitle: string;
  photoStore: PhotoStore;
  navigation: MemoryNavigation;
  personalisation?: Personalisation; playSound?: (name: typeof effects[number]) => void;
  ownershipVisible?: boolean; setOwnershipVisible?: (v: boolean) => void;
  onChange: (document: EntryDocument) => void; onEditor?: (editor: Editor | null) => void; disabled?: boolean;
  initiallyOpen?: boolean;
  onSceneReady?: () => void;
};
export function WritingSurface({ initial, cover, coverTitle, photoStore, navigation, onChange, onEditor, personalisation, playSound, ownershipVisible = false, setOwnershipVisible = () => {}, disabled = false, initiallyOpen = false, onSceneReady }: Props) {
  const displayDate = useDisplayDate();
  const sceneReadyRef = useRef(onSceneReady); sceneReadyRef.current = onSceneReady;
  const readyFrame = useRef(0);
  const reduced = useReducedMotion();
  const documentRef = useRef(initial);
  const [documentState, setDocumentState] = useState(initial);
  const changeRef = useRef(onChange); changeRef.current = onChange;
  const editorRef = useRef<Editor | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [open, setOpen] = useState(reduced || initiallyOpen);
  const [finished, setFinished] = useState(reduced || initiallyOpen);
  const [fallback, setFallback] = useState(false);
  const lastSound = useRef(0);
  const [spread, setSpread] = useState(0);
  const spreadRef = useRef(0);
  const [textPages, setTextPages] = useState(1);
  const [extraPages, setExtraPages] = useState(1);
  const [mode, setMode] = useState<WritingMode>('type');
  const [brush, setBrush] = useState<Brush>(defaultBrush);
  const history = useRef(new DrawingHistory());
  const photoHistory = useRef(new ScrapbookHistory());
  const [photoViews, setPhotoViews] = useState<ProjectedPhoto[]>([]);
  const [decorationViews, setDecorationViews] = useState<ProjectedDecoration[]>([]);
  const [selectedDecoration, setSelectedDecoration] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pendingAsset, setPendingAsset] = useState<string | null>(null);
  useEffect(() => { preloadStationery(); }, []);
  useEffect(() => { if (mode !== 'decorate' || disabled) { setDrawerOpen(false); setPendingAsset(null); } }, [mode, disabled]);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [photoMessage, setPhotoMessage] = useState('');
  const [processing, setProcessing] = useState(false);
  const processingRef = useRef(false);
  const activePage = useRef(0);
  useEffect(() => { if (mode !== 'photo') setPhotoMessage(''); }, [mode]);
  const [, refreshHistory] = useState(0);
  const [projected, setProjected] = useState<ProjectedStroke[]>([]);
  const turning = useRef(false);
  const [turn, setTurn] = useState<WritingTurnData | null>(null);
  const [renderedView, setRenderedView] = useState(navigation.view);
  const handledJump = useRef<number | null>(null);
  const pendingTurn = useRef<{ direction: PageTurnDirection; front: HTMLCanvasElement;
    stationary?: { snapshot: HTMLCanvasElement; slot: number } } | null>(null);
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
  const marginRatio = (personalisation?.paper.margin ?? 9) / 100;
  const margin = pageWidth * marginRatio;
  const logicalMargin = LOGICAL_PAGE_WIDTH * marginRatio;
  const logicalColumn = LOGICAL_PAGE_WIDTH - logicalMargin * 2;
  const logicalGap = logicalMargin * 2;
  const step = pageWidth;
  const bodyHeight = Math.max(1, bounds.height * .74);
  const paperScale = Math.max(.001, pageWidth / LOGICAL_PAGE_WIDTH);
  const paperLayout = useMemo(() => ({ step, margin, pageWidth, height: bounds.height }), [step, margin, pageWidth, bounds.height]);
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
      const photos = documentRef.current.photos;
      if (photos) {
        const items = mapAnchored(photos.items, mapping);
        if (items !== photos.items) documentRef.current = { ...documentRef.current, photos: { version: 1, items } };
      }
      const decorations = documentRef.current.decorations;
      if (decorations) {
        const items = mapAnchored(decorations.items, mapping);
        if (items !== decorations.items) documentRef.current = { ...documentRef.current, decorations: { version: 1, items } };
      }
      const memory = documentRef.current.memory;
      if (memory?.bookmarks?.length) {
        const bookmarks = mapAnchored(memory.bookmarks, mapping);
        if (bookmarks !== memory.bookmarks) documentRef.current = { ...documentRef.current, memory: { ...memory, bookmarks } };
      }
      photoHistory.current.map(mapping);
    },
    onUpdate: ({ editor: e }) => {
      const next = { ...documentRef.current, content: e.getJSON() };
      documentRef.current = next;
      setDocumentState(next);
      changeRef.current(next);
      if (mode === 'type' && Date.now() - lastSound.current > 120) {
        lastSound.current = Date.now(); playSound?.('Fountain pen writing');
      }
      scheduleMeasure();
    },
    onSelectionUpdate: () => scheduleMeasure(),
  });
  editorRef.current = editor;
  function bookmarkPage(b: Bookmark) {
    if (!editor || !finished || b.anchor.detached) return b.anchor.page;
    try { return Math.max(0, caret(editor, b.anchor.position, paperLayout).column + b.anchor.pageOffset); }
    catch { return b.anchor.page; }
  }
  const bookmarks = documentState.memory?.bookmarks || [];
  const bookmarkPages = useMemo(() => bookmarks.map(bookmarkPage),
    [editor, finished, paperLayout, documentState.memory?.bookmarks, documentState.content]);
  const pages = Math.max(textPages, extraPages, ...projected.map((p) => p.page + 1), ...photoViews.map((p) => p.page + 1),
    ...decorationViews.map((d) => d.page + 1), ...bookmarkPages.map((p) => p + 1));
  useLayoutEffect(() => {
    if (navigation.view === renderedView) return;
    const direction: PageTurnDirection = navigation.view === 'writing' ? 'left-to-right' : 'right-to-left';
    const leaf = paperRef.current?.querySelectorAll<HTMLElement>('.writing-leaf')[mobile ? 0 : direction === 'right-to-left' ? 1 : 0];
    if (!reduced && leaf && paperRef.current && !turning.current) {
      turning.current = true;
      const slot = direction === 'right-to-left' ? 0 : 1;
      const stationary = !mobile ? paperRef.current.querySelectorAll<HTMLElement>('.writing-leaf')[slot] : null;
      pendingTurn.current = { direction, front: snapshotPage(paperRef.current, leaf.getBoundingClientRect()),
        ...(stationary ? { stationary: { slot, snapshot: snapshotPage(paperRef.current, stationary.getBoundingClientRect()) } } : {}) };
    }
    setRenderedView(navigation.view);
    if (navigation.view !== 'writing') { setDrawerOpen(false); setPendingAsset(null); }
    editor?.commands.blur();
  }, [navigation.view, renderedView, mobile, reduced, editor]);
  useEffect(() => {
    editor?.setEditable(!disabled && mode === 'type', false);
    if (mode !== 'type') editor?.commands.blur();
  }, [editor, disabled, mode]);
  useEffect(() => () => { history.current.clear(); clearStrokeCache(); }, []);
  useLayoutEffect(() => {
    if (!editor || !finished || !size.width || !size.height) return;
    const strokes = documentState.drawings?.strokes || [];
    setProjected(projectDrawings(strokes, editor, paperLayout));
  }, [editor, finished, size.width, size.height, paperLayout, documentState.content, documentState.drawings, spread, visible, personalisation?.handwriting]);
  useLayoutEffect(() => {
    if (!editor || !finished || !size.width || !size.height) return;
    setPhotoViews(projectPhotos(documentState.photos?.items || [], editor, paperLayout));
  }, [editor, finished, size.width, size.height, paperLayout, documentState.content, documentState.photos, spread, visible, personalisation?.handwriting]);
  useLayoutEffect(() => {
    if (!editor || !finished || !size.width || !size.height) return;
    setDecorationViews(projectDecorations(documentState.decorations?.items || [], editor, paperLayout));
  }, [editor, finished, size.width, size.height, paperLayout, documentState.content, documentState.decorations, spread, visible, personalisation?.handwriting]);
  function scheduleMeasure() {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => measureRef.current());
  }
  const done = useCallback(() => {
    turning.current = false; setTurn(null);
    requestAnimationFrame(() => measureRef.current());
  }, []);
  const ready = useCallback(() => {
    cancelAnimationFrame(readyFrame.current);
    readyFrame.current = requestAnimationFrame(() => {
      setOpen(true);
      readyFrame.current = requestAnimationFrame(() => sceneReadyRef.current?.());
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(readyFrame.current), []);
  const complete = useCallback((opened: boolean) => { if (opened) setFinished(true); }, []);
  const unavailable = useCallback(() => { setFallback(true); setFinished(true); }, []);
  useEffect(() => {
    if (fallback && size.width > 0) sceneReadyRef.current?.();
  }, [fallback, size.width]);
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
  useEffect(() => { scheduleMeasure(); }, [editor, size, finished, documentState.preferences.size, logicalGap, personalisation?.handwriting]);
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
    playSound?.('Turning paper');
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
    const count = Math.max(1, Math.ceil((root.scrollWidth + logicalGap - 2) / LOGICAL_PAGE_WIDTH));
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
    if (leaf) setTurn({ id: ++turnId.current, direction: pending.direction, front: pending.front, stationary: pending.stationary,
      back: snapshotPage(paperRef.current, leaf.getBoundingClientRect()) });
    else turning.current = false;
  }, [spread, mobile, renderedView]);
  useEffect(() => {
    const jump = navigation.jump;
    if (!jump || handledJump.current === jump.nonce || renderedView !== 'writing' || navigation.view !== 'writing' ||
        !editor || !finished || turning.current || turn) return;
    const b = documentRef.current.memory?.bookmarks?.find((item) => item.id === jump.bookmark);
    handledJump.current = jump.nonce;
    if (!b) return;
    const page = bookmarkPage(b);
    navigating.current = true;
    moveRef.current(Math.floor(page / visible), false);
    if (!b.anchor.detached && b.anchor.kind === 'text') {
      editor.commands.setTextSelection(Math.max(1, Math.min(b.anchor.position, editor.state.doc.content.size - 1)));
    }
    const id = requestAnimationFrame(() => { navigating.current = false; });
    return () => { cancelAnimationFrame(id); navigating.current = false; };
  }, [navigation.jump, navigation.view, renderedView, editor, finished, turn, visible, paperLayout]);
  function navigatePage(index: number) {
    if (!editor || turning.current || index < 0) return;
    if (index > Math.floor((pages - 1) / visible)) {
      if ((mode !== 'draw' && mode !== 'photo' && mode !== 'decorate') || index !== spreadRef.current + 1) return;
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
  function updateMemory(memory: MemoryMetadata) { patch({ memory }); }
  function addBookmark(name: string, color: RibbonColor, slot: number) {
    const clean = name.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80);
    const memory = documentRef.current.memory || { version: 1 as const };
    if (!editor || !clean || (memory.bookmarks?.length || 0) >= 100) return;
    const page = spreadRef.current * visible + Math.max(0, Math.min(visible - 1, slot));
    let position = editor.state.selection.head;
    if (columnAt(position) !== page) {
      let lo = 1, hi = Math.max(1, editor.state.doc.content.size - 1);
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (columnAt(mid) < page) lo = mid + 1; else hi = mid;
      }
      position = lo;
    }
    try {
      const c = caret(editor, position, paperLayout);
      const b: Bookmark = { id: crypto.randomUUID(), name: clean, color,
        anchor: { position, pageOffset: page - c.column, page, x: c.x, y: c.y,
          kind: editor.state.doc.textContent ? 'text' : 'page' } };
      updateMemory({ ...memory, bookmarks: [...(memory.bookmarks || []), b] });
    } catch { /* The paper has not been measured yet. */ }
  }
  function updateBookmark(id: string, change: Partial<Pick<Bookmark, 'name' | 'color'>>) {
    const memory = documentRef.current.memory;
    if (memory) updateMemory({ ...memory, bookmarks: memory.bookmarks?.map((b) => b.id === id ? { ...b, ...change } : b) });
  }
  function removeBookmark(id: string) {
    const memory = documentRef.current.memory;
    if (memory) updateMemory({ ...memory, bookmarks: memory.bookmarks?.filter((b) => b.id !== id) });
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
  function photos() { return documentRef.current.photos?.items || []; }
  function decorations() { return documentRef.current.decorations?.items || []; }
  function scrapbook(): Scrapbook { return { photos: photos(), decorations: decorations() }; }
  function setScrapbook(next: Scrapbook, remember = true, key = '') {
    if (remember) photoHistory.current.commit(scrapbook(), key);
    patch({ photos: { version: 1, items: next.photos }, decorations: { version: 1, items: next.decorations } });
  }
  function setPhotos(items: Photo[], remember = true, key = '') {
    if (remember) photoHistory.current.commit(scrapbook(), key);
    patch({ photos: { version: 1, items } });
  }
  function setDecorations(items: Decoration[], remember = true, key = '') {
    if (remember) photoHistory.current.commit(scrapbook(), key);
    patch({ decorations: { version: 1, items } });
  }
  function updatePhoto(id: string, change: Partial<Photo>, key = '') {
    setPhotos(photos().map((p) => p.id === id ? { ...p, ...change,
      ...(change.layer && change.layer !== p.layer ? { order: nextOrder(scrapbook(), change.layer) } : {}),
      ...(change.rotation !== undefined ? fitPhoto({ ...p, ...change }) : {}) } : p), true, key);
  }
  function undoPhoto() {
    const next = photoHistory.current.undo(scrapbook());
    if (next) setScrapbook(next, false);
  }
  function redoPhoto() {
    const next = photoHistory.current.redo(scrapbook());
    if (next) setScrapbook(next, false);
  }
  function removePhoto(id: string) {
    setPhotos(photos().filter((p) => p.id !== id));
    if (selectedPhoto === id) setSelectedPhoto(null);
  }
  function commitPhoto(id: string, g: Geometry, page: number) {
    const p = photos().find((v) => v.id === id), view = photoViews.find((v) => v.photo.id === id);
    if (!p || !view || p.locked) return;
    const leaf = paperRef.current?.querySelectorAll<HTMLElement>('.writing-leaf')[page % visible];
    let anchor = p.anchor;
    const moved = Math.abs(g.x - view.x) > .1 || Math.abs(g.y - view.y) > .1;
    if (leaf && editor && moved) {
      const r = leaf.getBoundingClientRect();
      paperRef.current?.classList.add('writing-paper--anchoring');
      try { anchor = makeAnchor(editor, paperLayout, page, r.left + g.x * r.width / 600, r.top + g.y * r.height / 800); }
      finally { paperRef.current?.classList.remove('writing-paper--anchoring'); }
    }
    updatePhoto(id, { ...g, x: moved ? g.x : p.x, y: moved ? g.y : p.y, anchor });
  }
  function duplicatePhoto(id: string) {
    const p = photos().find((v) => v.id === id); if (!p || photos().length >= 100) return;
    const copy = { ...p, ...fitPhoto({ ...p, x: p.x + 22, y: p.y + 22 }), id: crypto.randomUUID(), locked: false,
      order: nextOrder(scrapbook(), p.layer) };
    setPhotos([...photos(), copy]); setSelectedPhoto(copy.id);
  }
  function reorderPhoto(id: string, direction: -1 | 1) {
    const page = photoViews.find((p) => p.photo.id === id)?.page ?? decorationViews.find((d) => d.decoration.id === id)?.page;
    const pageIds = page === undefined ? undefined : new Set([
      ...photoViews.filter((p) => p.page === page).map((p) => p.photo.id),
      ...decorationViews.filter((d) => d.page === page).map((d) => d.decoration.id),
    ]);
    const before = scrapbook(), next = reorderScrapbook(before, id, direction, pageIds);
    if (next !== before) setScrapbook(next);
  }
  function updateDecoration(id: string, change: Partial<Decoration>, key = '') {
    setDecorations(decorations().map((d) => d.id === id ? { ...d, ...change,
      ...(change.layer && change.layer !== d.layer ? { order: nextOrder(scrapbook(), change.layer) } : {}),
      ...(change.rotation !== undefined ? fitPhoto({ ...d, ...change }) : {}) } : d), true, key);
  }
  function removeDecoration(id: string) {
    if (decorations().find((d) => d.id === id)?.locked) return;
    setDecorations(decorations().filter((d) => d.id !== id));
    if (selectedDecoration === id) setSelectedDecoration(null);
  }
  function duplicateDecoration(id: string) {
    const d = decorations().find((v) => v.id === id);
    if (!d || decorations().length >= 200) return;
    const copy = { ...d, ...fitPhoto({ ...d, x: d.x + 22, y: d.y + 22 }), id: crypto.randomUUID(),
      locked: false, order: nextOrder(scrapbook(), d.layer) };
    setDecorations([...decorations(), copy]); setSelectedDecoration(copy.id);
  }
  function commitDecoration(id: string, g: Geometry, page: number) {
    const d = decorations().find((v) => v.id === id), view = decorationViews.find((v) => v.decoration.id === id);
    if (!d || !view || d.locked) return;
    const leaf = paperRef.current?.querySelectorAll<HTMLElement>('.writing-leaf')[page % visible];
    let anchor = d.anchor;
    const moved = Math.abs(g.x - view.x) > .1 || Math.abs(g.y - view.y) > .1;
    if (leaf && editor && moved) {
      const r = leaf.getBoundingClientRect();
      paperRef.current?.classList.add('writing-paper--anchoring');
      try { anchor = makeAnchor(editor, paperLayout, page, r.left + g.x * r.width / 600, r.top + g.y * r.height / 800); }
      finally { paperRef.current?.classList.remove('writing-paper--anchoring'); }
    }
    updateDecoration(id, { ...g, x: moved ? g.x : d.x, y: moved ? g.y : d.y, anchor });
  }
  function placeDecoration(id: string, client?: { x: number; y: number }) {
    const asset = assetFor(id);
    if (!asset || !editor || !paperRef.current || disabled || turning.current || decorations().length >= 200) return;
    const paper = paperRef.current.getBoundingClientRect();
    if (client && (client.x < paper.left || client.x > paper.right || client.y < paper.top || client.y > paper.bottom)) return;
    const slot = client ? Math.max(0, Math.min(visible - 1, Math.floor((client.x - paper.left) / (paper.width / visible)))) :
      Math.max(0, Math.min(visible - 1, activePage.current - spreadRef.current * visible));
    const page = spreadRef.current * visible + slot;
    const leaf = paperRef.current.querySelectorAll<HTMLElement>('.writing-leaf')[slot]?.getBoundingClientRect();
    if (!leaf) return;
    const x = client ? (client.x - leaf.left) * 600 / leaf.width : 300;
    const y = client ? (client.y - leaf.top) * 800 / leaf.height : 400;
    const width = Math.max(65, Math.min(160, 160 * asset.width / asset.height));
    const g = fitPhoto({ x, y, width, height: width * asset.height / asset.width, rotation: 0 });
    paperRef.current.classList.add('writing-paper--anchoring');
    let anchor: PageAnchor;
    try { anchor = makeAnchor(editor, paperLayout, page, leaf.left + g.x * leaf.width / 600, leaf.top + g.y * leaf.height / 800); }
    finally { paperRef.current.classList.remove('writing-paper--anchoring'); }
    const d: Decoration = { id: crypto.randomUUID(), assetId: id, anchor, ...g, flipX: false, flipY: false,
      opacity: 1, locked: false, layer: 'front', order: nextOrder(scrapbook(), 'front') };
    setDecorations([...decorations(), d]); setSelectedDecoration(d.id);
    playSound?.('Placing stickers');
    setPendingAsset(null); setDrawerOpen(false); setMode('decorate');
  }
  async function addPhotos(files: FileList | File[], client?: { x: number; y: number }) {
    if (disabled || turning.current || processingRef.current || !editor || !paperRef.current) return;
    const list = Array.from(files);
    if (!list.length) return;
    const rect = paperRef.current.getBoundingClientRect(), slot = client
      ? Math.max(0, Math.min(visible - 1, Math.floor((client.x - rect.left) / (rect.width / visible))))
      : Math.max(0, Math.min(visible - 1, activePage.current - spreadRef.current * visible));
    const page = spreadRef.current * visible + slot;
    const leaf = paperRef.current.querySelectorAll<HTMLElement>('.writing-leaf')[slot]?.getBoundingClientRect();
    if (!leaf) return;
    const x = client ? Math.max(0, Math.min(600, (client.x - leaf.left) * 600 / leaf.width)) : 300;
    const y = client ? Math.max(0, Math.min(800, (client.y - leaf.top) * 800 / leaf.height)) : 430;
    paperRef.current.classList.add('writing-paper--anchoring');
    let anchor: PageAnchor;
    try { anchor = makeAnchor(editor, paperLayout, page, leaf.left + x * leaf.width / 600, leaf.top + y * leaf.height / 800); }
    finally { paperRef.current.classList.remove('writing-paper--anchoring'); }
    processingRef.current = true; setProcessing(true); setMode('photo'); setPhotoMessage('Processing photographs…');
    const messages: string[] = [];
    try {
      for (const file of list) {
        if (photos().length >= 100) { messages.push('This entry can contain up to 100 photographs.'); break; }
        try {
          const result = await photoStore.add(file);
          const width = 235, height = Math.max(75, Math.min(380, width * result.height / result.width + 43));
          const offset = (photos().length % 4) * 14;
          const p: Photo = { id: crypto.randomUUID(), attachmentId: result.id, anchor,
            filename: file.name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 255),
            ...fitPhoto({ x: x + offset, y: y + offset, width, height, rotation: 0 }),
            frame: 'white', filter: 'original', crop: [0, 0, 1, 1], brightness: 100, contrast: 100,
            saturation: 100, intensity: 100, caption: '', font: 'Caveat', ink: '#653C25', fontSize: 24, layer: 'front', locked: false,
            order: nextOrder(scrapbook(), 'front') };
          setPhotos([...photos(), p]); setSelectedPhoto(p.id);
          messages.push(result.reduced ? 'Photograph added at reduced resolution for storage.' : 'Photograph added.');
        } catch (error) { messages.push(error instanceof Error ? error.message : 'Unable to process photograph.'); }
      }
    } finally { processingRef.current = false; setProcessing(false); setPhotoMessage(messages.join(' ')); }
  }
  useEffect(() => {
    if (mode !== 'draw' && mode !== 'photo' && mode !== 'decorate') return;
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || disabled) return;
      const key = event.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        event.preventDefault(); event.stopPropagation();
        if (mode === 'photo' || mode === 'decorate') { if (key === 'y' || event.shiftKey) redoPhoto(); else undoPhoto(); }
        else if (key === 'y' || event.shiftKey) redoDrawing(); else undoDrawing();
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
      if (selectedBrush.tool === 'pencil') playSound?.('Pencil writing');
      if (selectedBrush.tool === 'fountain') playSound?.('Fountain pen writing');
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
    return Math.ceil(max * (personalisation?.handwriting.lineHeight ?? 1.5));
  }, [documentState, personalisation?.handwriting.lineHeight]);
  const paperLayoutName = personalisation && !documentState.paperOverride ? personalisation.paper.layout.toLowerCase().replaceAll(' ', '-') : documentState.paper;
  const handwriting = personalisation?.handwriting;
  const paperStyle = personalisation ? paperVariables(personalisation) : {};
  const spreadCount = Math.max(1, Math.ceil(pages / visible));
  return <>
    {renderedView !== 'writing' && <MemoryNavigationBar view={renderedView} onView={navigation.onView} disabled={disabled || !!turn} />}
    {renderedView === 'writing' && <>
    <DrawingToolbar mode={mode} setMode={setMode} stationeryOpen={drawerOpen}
      openCalendar={() => { navigation.onDate(documentRef.current.date || localDate()); navigation.onView('calendar'); }}
      openDetails={() => navigation.onView('details')}
      openMemories={() => { navigation.onDate(documentRef.current.date || localDate()); navigation.onView('index'); }}
      openStationery={() => { setMode('decorate'); setPendingAsset(null); setDrawerOpen(true); }}
      openOwnership={personalisation?.ownership.enabled ? () => setOwnershipVisible(true) : undefined}
      brush={brush} setBrush={setBrush} disabled={disabled || !!turn}
      canUndo={history.current.canUndo()} canRedo={history.current.canRedo()} undo={undoDrawing} redo={redoDrawing}
      pages={Array.from({ length: visible }, (_, i) => spread * visible + i)} clearPage={clearPage} />
    {mode === 'type' && <WritingToolbar editor={disabled ? null : editor} document={documentState} onPreferences={patch} signature={personalisation?.signature} />}
    {mode === 'photo' && <PhotoToolbar selected={photos().find((p) => p.id === selectedPhoto)} disabled={disabled || processing || !!turn} turning={!!turn}
      onFiles={(files) => { void addPhotos(files); }} update={(change, key) => { if (selectedPhoto) updatePhoto(selectedPhoto, change, key); }}
      duplicate={() => { if (selectedPhoto) duplicatePhoto(selectedPhoto); }} remove={() => { if (selectedPhoto) removePhoto(selectedPhoto); }}
      reorder={(d) => { if (selectedPhoto) reorderPhoto(selectedPhoto, d); }}
      undo={undoPhoto} redo={redoPhoto} canUndo={photoHistory.current.canUndo()} canRedo={photoHistory.current.canRedo()} />}
    {mode === 'decorate' && <DecorationToolbar selected={decorations().find((d) => d.id === selectedDecoration)}
      disabled={disabled || !!turn} update={(change, key) => { if (selectedDecoration) updateDecoration(selectedDecoration, change, key); }}
      duplicate={() => { if (selectedDecoration) duplicateDecoration(selectedDecoration); }}
      remove={() => { if (selectedDecoration) removeDecoration(selectedDecoration); }}
      reorder={(d) => { if (selectedDecoration) reorderPhoto(selectedDecoration, d); }}
      undo={undoPhoto} redo={redoPhoto} canUndo={photoHistory.current.canUndo()} canRedo={photoHistory.current.canRedo()} />}
    {mode === 'decorate' && pendingAsset && <div className="photo-status decoration-placement" role="status">
      <span>Choose a spot on the page for {assetFor(pendingAsset)?.label}.</span>
      <button type="button" onClick={() => placeDecoration(pendingAsset)}>Place at center</button>
      <button type="button" onClick={() => setPendingAsset(null)}>Cancel placement</button>
    </div>}
    {photoMessage && <div className="photo-status" role="status">{photoMessage}</div>}
    </>}
    <div className={'writing-stage' + (fallback ? ' writing-stage--fallback' : '')} ref={stageRef}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes(DECORATION_DRAG_TYPE)) {
        e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
      } }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(DECORATION_DRAG_TYPE);
        if (id) { e.preventDefault(); placeDecoration(id, { x: e.clientX, y: e.clientY }); }
        else if (e.dataTransfer.files.length) { e.preventDefault(); void addPhotos(e.dataTransfer.files, { x: e.clientX, y: e.clientY }); }
      }}
      onPasteCapture={(e) => {
        const files = [...e.clipboardData.items].filter((i) => i.kind === 'file' && i.type.startsWith('image/')).map((i) => i.getAsFile()).filter((f): f is File => !!f);
        if (files.length) { e.preventDefault(); e.stopPropagation(); void addPhotos(files); }
      }}>
      {!fallback && size.width > 0 && <div className="writing-scene">
        <WebGLErrorBoundary onError={unavailable}><Suspense fallback={null}>
          <DiaryScene isOpen={open} pageTurn={null} onOpen={noop} onCoverTransitionComplete={complete}
            onPageTurnComplete={noop} onPageTurnClipsChange={noop} onCameraFrame={noop} onReady={ready}
            selectedCover={cover} selectedTitle={coverTitle} personalisation={personalisation} onUnavailable={unavailable} instantResize />
        </Suspense></WebGLErrorBoundary>
      </div>}
      {finished && size.width > 0 && <div className={'writing-paper' + (mode === 'photo' || mode === 'decorate' ? ' writing-paper--photos' : '') +
        (mode === 'decorate' && pendingAsset ? ' writing-paper--placing' : '')} ref={paperRef}
        onClick={(e) => { if (renderedView === 'writing' && mode === 'decorate' && pendingAsset) placeDecoration(pendingAsset, { x: e.clientX, y: e.clientY }); }}
        onPointerDownCapture={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          activePage.current = spread * visible + Math.max(0, Math.min(visible - 1, Math.floor((e.clientX - r.left) / (r.width / visible))));
        }}
        style={{ left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height,
          ...paperStyle, '--writing-line': lineHeight * paperScale + 'px',
          '--personal-line-spacing': (personalisation ? paperSpacing(personalisation.paper) : lineHeight) * paperScale + 'px',
          '--personal-margin-line': personalisation?.paper.marginLine ? '1px' : '0px' } as React.CSSProperties}>
        {Array.from({ length: visible }, (_, i) => <div key={i} className={'writing-leaf paper-' + (renderedView === 'writing' ? paperLayoutName : 'blank') +
          (personalisation && renderedView === 'writing' ? ' personal-paper' + (personalisation.paper.theme === 'Midnight dark paper' ? ' personal-paper--dark' : '') : '')}
          style={{ left: (i * 100 / visible) + '%', width: (100 / visible) + '%' }} />)}
        <div className={'writing-content' + (renderedView !== 'writing' ? ' writing-content--hidden' : '')}
          inert={renderedView !== 'writing' || !!turn}>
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
          <div className="writing-flow" data-paper-scale={paperScale} style={{ width: logicalColumn,
            height: bodyHeight / paperScale, bottom: 'auto', left: -spread * visible * step,
            transform: 'scale(' + paperScale + ')', transformOrigin: 'top left',
            '--writing-line': lineHeight + 'px', '--column-width': logicalColumn + 'px',
            '--column-gap': logicalGap + 'px',
            ...(handwriting ? { '--paragraph-spacing': handwriting.paragraphSpacing + 'px', '--writing-letter-spacing': handwriting.letterSpacing + 'px',
              '--writing-align': handwriting.alignment } : {}),
            '--writing-font': '"' + documentState.preferences.font + '", "Noto Serif Devanagari", Georgia, serif',
            '--writing-ink': personalisation?.paper.theme === 'Midnight dark paper' && documentState.preferences.ink.toLowerCase() === '#182b52'
              ? '#e8dbbf' : documentState.preferences.ink, '--writing-size': documentState.preferences.size + 'px' } as React.CSSProperties}>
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
        {Array.from({ length: visible }, (_, slot) => (['back', 'front'] as const).map((layer) =>
          <PhotoLayer key={slot + ':' + layer} items={photoViews} decorations={decorationViews} page={spread * visible + slot}
            slot={slot} visible={visible} layer={layer} store={photoStore} photoActive={mode === 'photo' && !disabled && !turn}
            decorationActive={mode === 'decorate' && !pendingAsset && !disabled && !turn}
            selectedPhoto={selectedPhoto} selectedDecoration={selectedDecoration}
            onSelectPhoto={setSelectedPhoto} onSelectDecoration={setSelectedDecoration} onCommitPhoto={commitPhoto}
            onCommitDecoration={commitDecoration} onRemovePhoto={removePhoto} onRemoveDecoration={removeDecoration} />))}
        {documentState.drawings?.strokes.some((s) => s.anchor.detached) && <div className="drawing-anchor-warning" role="status">
          Some drawings remain on their original pages because their attached text was removed.
        </div>}
        {(!personalisation || personalisation.paper.numbering) && Array.from({ length: visible }, (_, i) => <span className="leaf-number" key={i}
          style={{ left: (i * 100 / visible) + '%', width: (100 / visible) + '%' }}>{spread * visible + i + 1}</span>)}
        {bookmarks.map((b, index) => {
          const page = bookmarkPages[index], slot = page % visible;
          if (Math.floor(page / visible) !== spread) return null;
          const fromLeft = !mobile && slot === 0;
          const offset = 3 + (bookmarkPages.slice(0, index).filter((other) => other === page).length % 5) * 4;
          return <button type="button" key={b.id} className={'page-ribbon ribbon--' + b.color + (personalisation?.ribbon.charm ? ' ribbon-charm' : '')}
            aria-label={'Bookmark: ' + b.name} title={b.name} style={{ ...(fromLeft ? { left: offset + '%' } : { right: offset + '%' }),
              ...(personalisation ? { height: (28 + personalisation.ribbon.length * .72) + 'px' } : {}) }}
            onClick={() => navigation.onView('bookmarks')}>{personalisation?.ribbon.initials ? personalisation.cover.initials : ''}</button>;
        })}
        </div>
        {ownershipVisible && personalisation?.ownership.enabled && renderedView === 'writing' &&
          <div className={'ownership-overlay' + (mobile ? ' ownership-overlay--single' : '')} style={paperStyle} onClick={(e) => e.stopPropagation()}>
            <OwnershipPage title={coverTitle} settings={personalisation} />
            <button className="ownership-continue" type="button" onClick={() => { setOwnershipVisible(false); playSound?.('Turning paper'); }}>Continue to writing</button>
          </div>}
        {renderedView !== 'writing' && <div className="memory-pages-container" inert={!!turn || disabled}>
          <MemoryPages key={renderedView} nav={{ ...navigation, view: renderedView }} document={documentState}
            actions={{ update: updateMemory, addBookmark, updateBookmark, removeBookmark }} spread={spread} visible={visible}
            defaultRibbon={personalisation?.ribbon.colour} />
        </div>}
        <StationaryPage turn={turn} visible={visible} />
        <WritingTurn turn={turn} mobile={mobile} height={bounds.height} done={done} />
      </div>}
    </div>
    {renderedView === 'writing' && <nav className="writing-pages" aria-label="Page navigation">
      <button type="button" aria-label="Previous pages" disabled={spread === 0} onClick={() => navigatePage(spread - 1)}><ChevronLeft /></button>
      <span>{mobile ? 'Page ' + (spread + 1) : 'Pages ' + (spread * 2 + 1) + '–' + (spread * 2 + 2)} of {spreadCount * visible}</span>
      <button type="button" aria-label="Next pages" disabled={!!turn || (mode === 'type' && spread + 1 >= spreadCount)} onClick={() => navigatePage(spread + 1)}><ChevronRight /></button>
    </nav>}
    {drawerOpen && <StationeryDrawer onClose={() => setDrawerOpen(false)} onChoose={(id) => {
      setPendingAsset(id); setDrawerOpen(false);
    }} />}
  </>;
}
