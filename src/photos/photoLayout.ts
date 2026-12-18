import type { Editor } from '@tiptap/core';
import type { Mapping } from '@tiptap/pm/transform';
import { caret, type PaperLayout } from '../drawing/anchors';
import type { Photo } from './photo.types';
import type { ProjectedPhoto } from './PhotoLayer';
import { fitPhoto } from './geometry';

export function projectPhotos(items: Photo[], editor: Editor, layout: PaperLayout): ProjectedPhoto[] {
  return items.map((photo) => {
    const a = photo.anchor;
    if (a.detached) return { photo, page: a.page, x: photo.x, y: photo.y };
    try {
      const c = caret(editor, a.position, layout);
      const position = fitPhoto({ ...photo, x: photo.x + (a.kind === 'text' ? c.x - a.x : 0),
        y: photo.y + (a.kind === 'text' ? c.y - a.y : 0) });
      return { photo, page: Math.max(0, c.column + a.pageOffset), x: position.x, y: position.y };
    } catch { return { photo, page: a.page, x: photo.x, y: photo.y }; }
  });
}
export function mapPhotos(items: Photo[], mapping: Mapping): Photo[] {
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
export class PhotoHistory {
  private past: Photo[][] = [];
  private future: Photo[][] = [];
  private lastKey = '';
  private lastTime = 0;
  commit(before: Photo[], key = '') {
    const now = Date.now();
    if (!key || key !== this.lastKey || now - this.lastTime > 700) {
      this.past.push(before); if (this.past.length > 30) this.past.shift();
    }
    this.lastKey = key; this.lastTime = now; this.future = [];
  }
  undo(current: Photo[]) { const p = this.past.pop(); if (p) this.future.push(current); this.lastKey = ''; return p; }
  redo(current: Photo[]) { const p = this.future.pop(); if (p) this.past.push(current); this.lastKey = ''; return p; }
  canUndo() { return !!this.past.length; }
  canRedo() { return !!this.future.length; }
  map(mapping: Mapping) { this.past = this.past.map((p) => mapPhotos(p, mapping)); this.future = this.future.map((p) => mapPhotos(p, mapping)); }
}
