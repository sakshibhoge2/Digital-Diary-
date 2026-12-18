import type { PageAnchor } from '../drawing/drawing.types';
import { assetFor } from './catalog';
import type { Geometry } from '../photos/geometry';

export type Decoration = Geometry & {
  id: string; assetId: string; anchor: PageAnchor; layer: 'back' | 'front'; locked: boolean;
  flipX: boolean; flipY: boolean; opacity: number; order?: number;
};
export type DecorationDocument = { version: 1; items: Decoration[] };
export type ProjectedDecoration = { decoration: Decoration; page: number; x: number; y: number };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function validDecorations(value: unknown): value is DecorationDocument {
  if (!value || typeof value !== 'object') return false;
  const doc = value as DecorationDocument, ids = new Set<string>();
  const num = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;
  if (doc.version !== 1 || !Array.isArray(doc.items) || doc.items.length > 200) return false;
  return doc.items.every((d) => {
    if (!d || typeof d.id !== 'string' || !uuid.test(d.id) || ids.has(d.id) ||
      typeof d.assetId !== 'string' || !assetFor(d.assetId)) return false;
    ids.add(d.id);
    const a = d.anchor;
    return !!a && Number.isSafeInteger(a.position) && num(a.position, 1, 10000000) &&
      Number.isSafeInteger(a.pageOffset) && num(a.pageOffset, -100000, 100000) &&
      Number.isSafeInteger(a.page) && num(a.page, 0, 100000) && num(a.x, -1000, 2000) && num(a.y, -1000, 2000) &&
      (a.kind === undefined || ['page', 'text'].includes(a.kind)) && (a.detached === undefined || typeof a.detached === 'boolean') &&
      num(d.x, 0, 600) && num(d.y, 0, 800) && num(d.width, 45, 580) && num(d.height, 45, 780) &&
      num(d.rotation, -360, 360) && num(d.opacity, .05, 1) && typeof d.flipX === 'boolean' &&
      typeof d.flipY === 'boolean' && typeof d.locked === 'boolean' && ['back', 'front'].includes(d.layer) &&
      (d.order === undefined || (Number.isSafeInteger(d.order) && num(d.order, 0, 10000000)));
  });
}
