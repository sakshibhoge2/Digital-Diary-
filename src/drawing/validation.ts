import { drawingTools, PAGE_HEIGHT, PAGE_WIDTH, type DrawingDocument } from './drawing.types';

export function validDrawings(value: unknown): value is DrawingDocument {
  if (!value || typeof value !== 'object') return false;
  const d = value as DrawingDocument;
  if (d.version !== 1 || !Array.isArray(d.strokes)) return false;
  const ids = new Set<string>();
  const integer = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max;
  const number = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
  return d.strokes.every((s) => {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !s.id.length || s.id.length > 100 || ids.has(s.id)) return false;
    ids.add(s.id);
    const a = s.anchor;
    if (!a || !integer(a.position, 1, 10000000) || !integer(a.pageOffset, -100000, 100000) ||
      !integer(a.page, 0, 100000) || !number(a.x, -1000, 2000) || !number(a.y, -1000, 2000) ||
      (a.kind !== undefined && a.kind !== 'page' && a.kind !== 'text') ||
      (a.detached !== undefined && typeof a.detached !== 'boolean') || !drawingTools.includes(s.tool) ||
      typeof s.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(s.color) || !number(s.width, 1, 80) ||
      !number(s.opacity, .05, 1) || !integer(s.seed, 0, 4294967295) || !Array.isArray(s.points) ||
      !s.points.length) return false;
    if (s.textRange !== undefined && (s.tool !== 'highlighter' || !s.textRange ||
      !integer(s.textRange.end, a.position + 1, 10000000) || !number(s.textRange.offset, -100, 150))) return false;
    return s.points.every((p) => Array.isArray(p) && p.length === 3 && number(p[0], 0, PAGE_WIDTH) &&
      number(p[1], 0, PAGE_HEIGHT) && number(p[2], 0, 1));
  });
}
