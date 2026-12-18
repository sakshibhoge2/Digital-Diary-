import type { Editor } from '@tiptap/core';
import type { Mapping } from '@tiptap/pm/transform';
import { caret, type PaperLayout } from '../drawing/anchors';
import type { PageAnchor } from '../drawing/drawing.types';
import { fitPhoto } from '../photos/geometry';
import type { Photo } from '../photos/photo.types';
import type { Decoration, ProjectedDecoration } from './decoration.types';

type Anchored = { anchor: PageAnchor };
export function mapAnchored<T extends Anchored>(items: T[], mapping: Mapping): T[] {
  let changed = false;
  const next = items.map((p) => {
    const a = p.anchor;
    if (a.detached) return p;
    const mapped = mapping.mapResult(a.position, a.position === 1 && a.kind === 'page' ? -1 : 1);
    if (mapped.pos === a.position && !mapped.deletedAcross) return p;
    changed = true;
    return { ...p, anchor: { ...a, position: Math.max(1, mapped.pos), ...(mapped.deletedAcross ? { detached: true } : {}) } };
  });
  return changed ? next : items;
}
export function projectDecorations(items: Decoration[], editor: Editor, layout: PaperLayout): ProjectedDecoration[] {
  return items.map((decoration) => {
    const a = decoration.anchor;
    if (a.detached) return { decoration, page: a.page, x: decoration.x, y: decoration.y };
    try {
      const c = caret(editor, a.position, layout);
      const g = fitPhoto({ ...decoration, x: decoration.x + (a.kind === 'text' ? c.x - a.x : 0),
        y: decoration.y + (a.kind === 'text' ? c.y - a.y : 0) });
      return { decoration, page: Math.max(0, c.column + a.pageOffset), x: g.x, y: g.y };
    } catch { return { decoration, page: a.page, x: decoration.x, y: decoration.y }; }
  });
}
export type Scrapbook = { photos: Photo[]; decorations: Decoration[] };
type Ordered = { kind: 'photo'; item: Photo } | { kind: 'decoration'; item: Decoration };
export function sortScrapbook(photos: Photo[], decorations: Decoration[]): Ordered[] {
  return [
    ...photos.map((item, i): Ordered & { rank: number } => ({ kind: 'photo', item, rank: item.order ?? (i + 1) * 1000 })),
    ...decorations.map((item, i): Ordered & { rank: number } => ({ kind: 'decoration', item, rank: item.order ?? (photos.length + i + 1) * 1000 })),
  ].sort((a, b) => a.rank - b.rank);
}
export function nextOrder(s: Scrapbook, layer: 'back' | 'front') {
  const sorted = sortScrapbook(s.photos, s.decorations);
  // Keep ranks within the validated range. Reordering compacts them.
  return Math.min(10000000, Math.max(0, ...sorted.filter((v) => v.item.layer === layer).map((v) =>
    v.item.order ?? (v.kind === 'photo' ? (s.photos.indexOf(v.item) + 1) * 1000 :
      (s.photos.length + s.decorations.indexOf(v.item) + 1) * 1000))) + 1000);
}
export function reorderScrapbook(s: Scrapbook, id: string, direction: -1 | 1, pageIds?: ReadonlySet<string>): Scrapbook {
  const all = sortScrapbook(s.photos, s.decorations), current = all.find((v) => v.item.id === id);
  if (!current || current.item.locked) return s;
  const peers = all.filter((v) => v.item.layer === current.item.layer && (!pageIds || pageIds.has(v.item.id)));
  const index = peers.indexOf(current), target = peers[index + direction];
  if (index < 0) return s;
  if (target) {
    const a = all.indexOf(current), b = all.indexOf(target);
    [all[a], all[b]] = [all[b], all[a]];
  }
  else if ((direction === 1 && current.item.layer === 'back') || (direction === -1 && current.item.layer === 'front')) {
    const layer = direction === 1 ? 'front' : 'back';
    return { photos: s.photos.map((p) => p.id === id ? { ...p, layer, order: nextOrder(s, layer) } : p),
      decorations: s.decorations.map((d) => d.id === id ? { ...d, layer, order: nextOrder(s, layer) } : d) };
  } else return s;
  const ranks = new Map(all.map((v, i) => [v.item.id, (i + 1) * 1000]));
  return { photos: s.photos.map((p) => ranks.has(p.id) ? { ...p, order: ranks.get(p.id)! } : p),
    decorations: s.decorations.map((d) => ranks.has(d.id) ? { ...d, order: ranks.get(d.id)! } : d) };
}
export class ScrapbookHistory {
  private past: Scrapbook[] = [];
  private future: Scrapbook[] = [];
  private lastKey = '';
  private lastTime = 0;
  commit(before: Scrapbook, key = '') {
    const now = Date.now();
    if (!key || key !== this.lastKey || now - this.lastTime > 700) {
      this.past.push(before); if (this.past.length > 30) this.past.shift();
    }
    this.lastKey = key; this.lastTime = now; this.future = [];
  }
  undo(current: Scrapbook) { const p = this.past.pop(); if (p) this.future.push(current); this.lastKey = ''; return p; }
  redo(current: Scrapbook) { const p = this.future.pop(); if (p) this.past.push(current); this.lastKey = ''; return p; }
  canUndo() { return !!this.past.length; }
  canRedo() { return !!this.future.length; }
  map(mapping: Mapping) {
    const map = (s: Scrapbook) => ({ photos: mapAnchored(s.photos, mapping), decorations: mapAnchored(s.decorations, mapping) });
    this.past = this.past.map(map); this.future = this.future.map(map);
  }
}
