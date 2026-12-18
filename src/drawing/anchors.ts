import type { Editor } from '@tiptap/core';
import { PAGE_HEIGHT, PAGE_WIDTH, type DrawingStroke, type PageAnchor, type ProjectedStroke } from './drawing.types';

export type PaperLayout = { step: number; margin: number; pageWidth: number; height: number };
export function caret(editor: Editor, position: number, layout: PaperLayout) {
  const rect = editor.view.dom.getBoundingClientRect();
  const r = editor.view.coordsAtPos(Math.max(1, Math.min(position, editor.state.doc.content.size - 1)));
  const column = Math.max(0, Math.floor((r.left - rect.left + 2) / layout.step));
  const leafLeft = rect.left + column * layout.step - layout.margin;
  // The flow's top is 18% of the physical paper height.
  const paperTop = rect.top - layout.height * .18;
  return { column, x: (r.left - leafLeft) * PAGE_WIDTH / layout.pageWidth, y: (r.top - paperTop) * PAGE_HEIGHT / layout.height };
}
export function makeAnchor(editor: Editor, layout: PaperLayout, page: number, clientX: number, clientY: number): PageAnchor {
  let position = editor.view.posAtCoords({ left: clientX, top: clientY })?.pos;
  let nearText = false;
  if (position !== undefined) {
    try {
      const r = editor.view.coordsAtPos(position), tolerance = Math.max(3, layout.pageWidth / 440 * 8);
      nearText = Math.abs(r.left - clientX) <= tolerance && clientY >= r.top - 2 && clientY <= r.bottom + 2 &&
        !!editor.state.doc.textBetween(Math.max(0, position - 1), Math.min(editor.state.doc.content.size, position + 1));
    } catch { /* Blank paper is anchored to its page. */ }
  }
  if (!nearText) {
    // Blank space follows the beginning of its page, so typing elsewhere cannot
    // drag a sketch sideways with the last character of a paragraph.
    let lo = 1, hi = Math.max(1, editor.state.doc.content.size - 1);
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      try { if (caret(editor, mid, layout).column < page) lo = mid + 1; else hi = mid; }
      catch { hi = mid; }
    }
    position = lo;
  }
  position = Math.max(1, Math.min(position ?? 1, editor.state.doc.content.size - 1));
  const c = caret(editor, position, layout);
  return { position, pageOffset: page - c.column, page, x: Math.round(c.x * 4) / 4, y: Math.round(c.y * 4) / 4,
    kind: nearText ? 'text' : 'page' };
}
export function projectDrawings(strokes: DrawingStroke[], editor: Editor, layout: PaperLayout): ProjectedStroke[] {
  const cache = new Map<number, ReturnType<typeof caret>>();
  return strokes.flatMap((stroke): ProjectedStroke[] => {
    const a = stroke.anchor;
    if (a.detached) return [{ stroke, page: a.page, dx: 0, dy: 0 }];
    try {
      let c = cache.get(a.position);
      if (!c) { c = caret(editor, a.position, layout); cache.set(a.position, c); }
      if (stroke.textRange) {
        const parts = projectTextRange(stroke, editor, layout, c.column);
        if (parts.length) return parts;
      }
      return [{ stroke, page: Math.max(0, c.column + a.pageOffset),
        dx: a.kind === 'page' ? 0 : c.x - a.x, dy: a.kind === 'page' ? 0 : c.y - a.y }];
    } catch { return [{ stroke, page: a.page, dx: 0, dy: 0 }]; }
  });
}

// Straight markers placed over text follow the actual text fragments after edits.
function projectTextRange(stroke: DrawingStroke, editor: Editor, layout: PaperLayout, anchorColumn: number): ProjectedStroke[] {
  const end = stroke.textRange!.end, from = stroke.anchor.position;
  if (end > editor.state.doc.content.size - 1 || end - from > 100000) return [];
  const root = editor.view.dom.getBoundingClientRect(), paperTop = root.top - layout.height * .18;
  const rectangles: { page: number; x1: number; x2: number; y: number }[] = [];
  editor.state.doc.nodesBetween(from, end, (node, pos) => {
    if (!node.isText) return;
    const start = Math.max(from, pos), stop = Math.min(end, pos + node.nodeSize);
    if (start >= stop) return;
    const a = editor.view.domAtPos(start, 1), b = editor.view.domAtPos(stop, -1);
    const range = document.createRange();
    try {
      range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset);
      for (const r of range.getClientRects()) {
        if (r.width < .5 || !r.height || r.height > 100 * layout.pageWidth / 440) continue;
        const page = Math.max(0, Math.floor((r.left - root.left + 2) / layout.step));
        const left = root.left + page * layout.step - layout.margin;
        const x1 = Math.max(0, (r.left - left) * PAGE_WIDTH / layout.pageWidth);
        const x2 = Math.min(PAGE_WIDTH, (r.right - left) * PAGE_WIDTH / layout.pageWidth);
        const y = Math.max(0, Math.min(PAGE_HEIGHT, (r.top - paperTop) * PAGE_HEIGHT / layout.height + stroke.textRange!.offset));
        if (x2 > x1) rectangles.push({ page, x1, x2, y });
      }
    } finally { range.detach(); }
  });
  // Adjacent text marks may return overlapping rectangles on the same line.
  rectangles.sort((a, b) => a.page - b.page || a.y - b.y || a.x1 - b.x1);
  const lines: typeof rectangles = [];
  for (const r of rectangles) {
    const last = lines[lines.length - 1];
    if (last && last.page === r.page && Math.abs(last.y - r.y) < 3 && r.x1 <= last.x2 + 2) last.x2 = Math.max(last.x2, r.x2);
    else lines.push({ ...r });
  }
  const { textRange: _range, ...base } = stroke;
  return lines.map((r, i) => ({ page: r.page, dx: 0, dy: 0, sourceId: stroke.id, stroke: {
    ...base, id: stroke.id + ':line:' + i,
    anchor: { ...stroke.anchor, kind: 'page', page: r.page, pageOffset: r.page - anchorColumn },
    points: [[r.x1, r.y, .5], [r.x2, r.y, .5]],
  } }));
}

// Erasing or clearing a page freezes only the affected text highlight into its
// current page fragments. Other pages retain their marks.
export function materializePage(strokes: DrawingStroke[], projected: ProjectedStroke[], page: number, only?: Set<string>) {
  const sources = new Set(projected.filter((p) => p.page === page && p.sourceId && (!only || only.has(p.sourceId))).map((p) => p.sourceId!));
  if (!sources.size) return { strokes, projected };
  const replacements = new Map<string, ProjectedStroke[]>();
  for (const p of projected) if (p.sourceId && sources.has(p.sourceId)) {
    const list = replacements.get(p.sourceId) || [];
    const stroke = { ...p.stroke, id: crypto.randomUUID() };
    list.push({ stroke, page: p.page, dx: p.dx, dy: p.dy }); replacements.set(p.sourceId, list);
  }
  const next = strokes.flatMap((s) => replacements.get(s.id)?.map((p) => p.stroke) || [s]);
  const views = projected.filter((p) => !p.sourceId || !sources.has(p.sourceId));
  for (const parts of replacements.values()) views.push(...parts);
  return { strokes: next, projected: views };
}
