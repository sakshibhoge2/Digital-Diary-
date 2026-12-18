import type { DrawingStroke, PageAnchor } from './drawing.types';
import type { Mapping } from '@tiptap/pm/transform';

export function mapStrokes(strokes: DrawingStroke[], mapping: Mapping): DrawingStroke[] {
  let changed = false;
  const result = strokes.map((stroke) => {
    const a = stroke.anchor;
    if (a.detached) return stroke;
    const mapped = mapping.mapResult(a.position, a.position === 1 && a.kind === 'page' ? -1 : 1);
    const end = stroke.textRange ? mapping.mapResult(stroke.textRange.end, -1) : null;
    const detached = mapped.deletedAcross || !!end?.deletedAcross || (!!end && end.pos <= mapped.pos);
    if (mapped.pos === a.position && !detached && (!end || end.pos === stroke.textRange?.end)) return stroke;
    changed = true;
    const anchor: PageAnchor = { ...a, position: mapped.pos, ...(detached ? { detached: true } : {}) };
    const { textRange, ...rest } = stroke;
    return { ...rest, anchor, ...(!detached && textRange && end ? { textRange: { ...textRange, end: end.pos } } : {}) };
  });
  return changed ? result : strokes;
}

// Immutable stroke arrays share their unchanged strokes. Bound history to 30 operations.
export class DrawingHistory {
  private past: DrawingStroke[][] = [];
  private future: DrawingStroke[][] = [];
  commit(before: DrawingStroke[]) { this.past.push(before); if (this.past.length > 30) this.past.shift(); this.future = []; }
  undo(current: DrawingStroke[]) { const previous = this.past.pop(); if (previous) this.future.push(current); return previous; }
  redo(current: DrawingStroke[]) { const next = this.future.pop(); if (next) this.past.push(current); return next; }
  canUndo() { return this.past.length > 0; }
  canRedo() { return this.future.length > 0; }
  map(mapping: Mapping) { this.past = this.past.map((s) => mapStrokes(s, mapping)); this.future = this.future.map((s) => mapStrokes(s, mapping)); }
  clear() { this.past = []; this.future = []; }
}
