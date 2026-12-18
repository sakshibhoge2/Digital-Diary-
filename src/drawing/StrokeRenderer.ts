import { PAGE_HEIGHT, PAGE_WIDTH, type DrawingPoint, type DrawingStroke, type ProjectedStroke } from './drawing.types';

const grain = new Map<string, CanvasPattern>();
export function clearStrokeCache() { grain.clear(); }
function graphite(ctx: CanvasRenderingContext2D, color: string, seed: number) {
  const key = color + ':' + seed;
  const cached = grain.get(key);
  if (cached) return cached;
  const tile = document.createElement('canvas'); tile.width = tile.height = 48;
  const c = tile.getContext('2d')!; const image = c.createImageData(48, 48);
  const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  let state = seed || 1;
  for (let i = 0; i < image.data.length; i += 4) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    image.data[i] = rgb[0]; image.data[i + 1] = rgb[1]; image.data[i + 2] = rgb[2];
    image.data[i + 3] = 55 + ((state >>> 24) * 200 / 255);
  }
  c.putImageData(image, 0, 0);
  const pattern = ctx.createPattern(tile, 'repeat')!;
  if (grain.size >= 32) grain.delete(grain.keys().next().value!);
  grain.set(key, pattern); return pattern;
}
function smooth(points: DrawingPoint[]): DrawingPoint[] {
  if (points.length < 2) return points;
  const result: DrawingPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const start: DrawingPoint = i === 1 ? a : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const end: DrawingPoint = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2];
    const steps = Math.min(8, Math.max(1, Math.ceil(Math.hypot(end[0] - start[0], end[1] - start[1]) / 2)));
    for (let j = 1; j <= steps; j++) {
      const t = j / steps, u = 1 - t;
      result.push([u * u * start[0] + 2 * u * t * b[0] + t * t * end[0],
        u * u * start[1] + 2 * u * t * b[1] + t * t * end[1], u * u * start[2] + 2 * u * t * b[2] + t * t * end[2]]);
    }
  }
  const last = points[points.length - 1], from = result[result.length - 1];
  const steps = Math.min(512, Math.max(1, Math.ceil(Math.hypot(last[0] - from[0], last[1] - from[1]) / 2)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps; result.push([from[0] + t * (last[0] - from[0]), from[1] + t * (last[1] - from[1]), from[2] + t * (last[2] - from[2])]);
  }
  return result;
}
function ribbon(ctx: CanvasRenderingContext2D, points: DrawingPoint[], width: number, taper: boolean) {
  const left: [number, number][] = [], right: [number, number][] = [];
  const distances = [0];
  for (let i = 1; i < points.length; i++) distances.push(distances[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const total = distances[distances.length - 1], taperLength = Math.max(.1, Math.min(width * 2, total / 3));
  for (let i = 0; i < points.length; i++) {
    const p = points[i], a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const edge = taper ? Math.min(1, .2 + .8 * Math.min(distances[i], total - distances[i]) / taperLength) : 1;
    const r = width * (.35 + .9 * p[2]) * edge / 2;
    const nx = -(b[1] - a[1]) / length * r, ny = (b[0] - a[0]) / length * r;
    left.push([p[0] + nx, p[1] + ny]); right.push([p[0] - nx, p[1] - ny]);
  }
  ctx.beginPath(); ctx.moveTo(...left[0]);
  for (const p of left.slice(1)) ctx.lineTo(...p);
  for (const p of right.reverse()) ctx.lineTo(...p);
  ctx.closePath(); ctx.fill();
}
export function renderStroke(ctx: CanvasRenderingContext2D, stroke: Pick<DrawingStroke, 'tool' | 'color' | 'width' | 'opacity' | 'seed' | 'points'>) {
  if (!stroke.points.length) return;
  const points = smooth(stroke.points);
  ctx.save(); ctx.globalAlpha = stroke.opacity; ctx.fillStyle = stroke.color; ctx.strokeStyle = stroke.color;
  if (stroke.tool === 'pencil') { ctx.globalAlpha *= .4 + .5 * points.reduce((a, p) => a + p[2], 0) / points.length; ctx.fillStyle = graphite(ctx, stroke.color, stroke.seed); }
  if (points.length === 1) {
    ctx.beginPath(); ctx.arc(points[0][0], points[0][1], stroke.width / 2, 0, Math.PI * 2); ctx.fill();
  } else if (stroke.tool === 'fountain' || stroke.tool === 'pencil') {
    ribbon(ctx, points, stroke.width, stroke.tool === 'fountain');
  } else {
    ctx.lineWidth = stroke.width; ctx.lineCap = stroke.tool === 'highlighter' ? 'butt' : 'round'; ctx.lineJoin = 'round';
    // One stroke operation composites a self-crossing marker only once.
    ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1]);
    for (const p of points.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.stroke();
  }
  ctx.restore();
}
export function sameProjection(a: ProjectedStroke, b: ProjectedStroke) {
  if (a.page !== b.page || a.dx !== b.dx || a.dy !== b.dy) return false;
  const x = a.stroke, y = b.stroke;
  if (x === y) return true;
  if (x.id !== y.id || x.tool !== y.tool || x.color !== y.color || x.width !== y.width || x.opacity !== y.opacity || x.seed !== y.seed) return false;
  return x.points === y.points || (x.points.length === y.points.length && x.points.every((p, i) =>
    p[0] === y.points[i][0] && p[1] === y.points[i][1] && p[2] === y.points[i][2]));
}
export function renderPage(canvas: HTMLCanvasElement, strokes: ProjectedStroke[], appendFrom = 0) {
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  ctx.setTransform(canvas.width / PAGE_WIDTH, 0, 0, canvas.height / PAGE_HEIGHT, 0, 0);
  if (!appendFrom) ctx.clearRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  for (let i = appendFrom; i < strokes.length; i++) {
    const item = strokes[i];
    ctx.save(); ctx.translate(item.dx, item.dy); renderStroke(ctx, item.stroke); ctx.restore();
  }
}
