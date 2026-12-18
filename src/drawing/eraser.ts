import type { DrawingPoint, DrawingStroke, ProjectedStroke } from './drawing.types';
import { simplifyPoints } from './FreehandEngine';

function distance(x: number, y: number, a: DrawingPoint, b: DrawingPoint) {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length)) : 0;
  return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
}
export function eraseDrawings(all: DrawingStroke[], page: ProjectedStroke[], path: DrawingPoint[], radius: number,
  mode: 'partial' | 'stroke', id: () => string = () => crypto.randomUUID()): DrawingStroke[] {
  if (!path.length) return all;
  const byId = new Map(page.map((p) => [p.stroke.id, p]));
  // Index the eraser path so long gestures do not scan every segment for every sample.
  const cell = 64, reach = radius + 40;
  const grid = new Map<string, [DrawingPoint, DrawingPoint][]>();
  const key = (x: number, y: number) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
  for (let i = 0; i < Math.max(1, path.length - 1); i++) {
    const a = path[i], b = path[i + 1] || a;
    for (let x = Math.floor((Math.min(a[0], b[0]) - reach) / cell); x <= Math.floor((Math.max(a[0], b[0]) + reach) / cell); x++) {
      for (let y = Math.floor((Math.min(a[1], b[1]) - reach) / cell); y <= Math.floor((Math.max(a[1], b[1]) + reach) / cell); y++) {
        const k = x + ',' + y, bucket = grid.get(k) || []; bucket.push([a, b]); grid.set(k, bucket);
      }
    }
  }
  let changed = false;
  const result: DrawingStroke[] = [];
  for (const stroke of all) {
    const projection = byId.get(stroke.id);
    if (!projection) { result.push(stroke); continue; }
    const r = radius + stroke.width / 2;
    const hit = (p: DrawingPoint) => {
      const x = p[0] + projection.dx, y = p[1] + projection.dy;
      return grid.get(key(x, y))?.some(([a, b]) => distance(x, y, a, b) <= r) || false;
    };
    // Sample long segments so an eraser crossing between two stored points is detected.
    const samples: DrawingPoint[] = [];
    for (let i = 0; i < stroke.points.length; i++) {
      const a = stroke.points[i], b = stroke.points[i + 1]; samples.push(a);
      if (b) {
        const steps = Math.min(256, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1, Math.min(4, r / 3))));
        for (let k = 1; k < steps; k++) { const t = k / steps; samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
      }
    }
    const hits = samples.map(hit);
    if (!hits.some(Boolean)) { result.push(stroke); continue; }
    changed = true;
    if (mode === 'stroke') continue;
    let part: DrawingPoint[] = [];
    const flush = () => {
      if (part.length) result.push({ ...stroke, id: id(), points: simplifyPoints(part) });
      part = [];
    };
    samples.forEach((p, i) => { if (hits[i]) flush(); else part.push(p); }); flush();
  }
  return changed ? result : all;
}
