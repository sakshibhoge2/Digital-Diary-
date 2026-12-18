import type { PageAnchor } from '../drawing/drawing.types';
import { fonts, type WritingFont } from '../writing/entry';

export const frames = ['original', 'white', 'cream', 'torn', 'rounded', 'gold'] as const;
export const filters = ['original', 'vintage', 'warm', 'sepia', 'mono', 'faded'] as const;
export type PhotoFrame = typeof frames[number];
export type PhotoFilter = typeof filters[number];
export type Photo = {
  id: string; attachmentId: string; anchor: PageAnchor; x: number; y: number; width: number; height: number;
  filename?: string;
  rotation: number; crop: [number, number, number, number]; frame: PhotoFrame; filter: PhotoFilter;
  brightness: number; contrast: number; saturation: number; intensity: number;
  caption: string; font: WritingFont; ink: string; fontSize: number; layer: 'back' | 'front'; locked: boolean; order?: number;
};
export type PhotoDocument = { version: 1; items: Photo[] };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function validPhotos(value: unknown): value is PhotoDocument {
  if (!value || typeof value !== 'object') return false;
  const d = value as PhotoDocument, ids = new Set<string>();
  const num = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;
  if (d.version !== 1 || !Array.isArray(d.items) || d.items.length > 100) return false;
  return d.items.every((p) => {
    if (!p || !uuid.test(p.id) || ids.has(p.id) || !uuid.test(p.attachmentId)) return false;
    ids.add(p.id);
    const a = p.anchor, c = p.crop;
    return (p.filename === undefined || (typeof p.filename === 'string' && p.filename.length <= 255 &&
      !/[\u0000-\u001f\u007f]/.test(p.filename))) &&
      !!a && Number.isSafeInteger(a.position) && num(a.position, 1, 10000000) &&
      Number.isSafeInteger(a.pageOffset) && num(a.pageOffset, -100000, 100000) && Number.isSafeInteger(a.page) && num(a.page, 0, 100000) &&
      num(a.x, -1000, 2000) && num(a.y, -1000, 2000) && (a.kind === undefined || ['page', 'text'].includes(a.kind)) &&
      (a.detached === undefined || typeof a.detached === 'boolean') && num(p.x, 0, 600) && num(p.y, 0, 800) &&
      num(p.width, 45, 580) && num(p.height, 45, 780) && num(p.rotation, -360, 360) &&
      Array.isArray(c) && c.length === 4 && num(c[0], 0, .95) && num(c[1], 0, .95) && num(c[2], .05, 1) && num(c[3], .05, 1) &&
      c[0] + c[2] <= 1.00001 && c[1] + c[3] <= 1.00001 && frames.includes(p.frame) && filters.includes(p.filter) &&
      num(p.brightness, 50, 150) && num(p.contrast, 50, 150) && num(p.saturation, 0, 200) && num(p.intensity, 0, 100) &&
      typeof p.caption === 'string' && p.caption.length <= 160 && fonts.includes(p.font) && /^#[0-9a-f]{6}$/i.test(p.ink) &&
      num(p.fontSize, 12, 48) && ['back', 'front'].includes(p.layer) && typeof p.locked === 'boolean' &&
      (p.order === undefined || (Number.isSafeInteger(p.order) && num(p.order, 0, 10000000)));
  });
}
