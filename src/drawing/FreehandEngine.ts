import { PAGE_HEIGHT, PAGE_WIDTH, type DrawingPoint } from './drawing.types';

export function paperPoint(clientX: number, clientY: number, rect: DOMRect): [number, number] {
  return [Math.max(0, Math.min(PAGE_WIDTH, (clientX - rect.left) * PAGE_WIDTH / Math.max(1, rect.width))),
    Math.max(0, Math.min(PAGE_HEIGHT, (clientY - rect.top) * PAGE_HEIGHT / Math.max(1, rect.height)))];
}

// Preserve pressure changes as well as corners when removing redundant samples.
export function simplifyPoints(points: DrawingPoint[], tolerance = .55): DrawingPoint[] {
  if (points.length < 3) return points.map(quantize);
  const keep = new Uint8Array(points.length); keep[0] = 1; keep[points.length - 1] = 1;
  const stack: [number, number][] = [];
  // Bound the cost of each search on long strokes.
  for (let start = 0; start < points.length - 1; start += 256) {
    const end = Math.min(points.length - 1, start + 256);
    keep[start] = keep[end] = 1; stack.push([start, end]);
  }
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const first = points[a], last = points[b], vx = last[0] - first[0], vy = last[1] - first[1];
    const length = vx * vx + vy * vy;
    let max = tolerance * tolerance, index = -1;
    for (let i = a + 1; i < b; i++) {
      const p = points[i];
      const t = length ? Math.max(0, Math.min(1, ((p[0] - first[0]) * vx + (p[1] - first[1]) * vy) / length)) : (i - a) / (b - a);
      const dx = p[0] - first[0] - t * vx, dy = p[1] - first[1] - t * vy;
      const dp = (p[2] - (first[2] + t * (last[2] - first[2]))) * 5;
      const error = dx * dx + dy * dy + dp * dp;
      if (error > max) { max = error; index = i; }
    }
    if (index >= 0) { keep[index] = 1; stack.push([a, index], [index, b]); }
  }
  return points.filter((_, i) => !!keep[i]).map(quantize);
}
function quantize(p: DrawingPoint): DrawingPoint {
  return [Math.round(p[0] * 4) / 4, Math.round(p[1] * 4) / 4, Math.round(p[2] * 20) / 20];
}
export class StrokeCapture {
  readonly points: DrawingPoint[] = [];
  private lastTime = 0;
  private velocity = 0;
  add(x: number, y: number, time: number, pressure: number, pointerType: string, tilt = 0) {
    const last = this.points[this.points.length - 1];
    if (last && Math.hypot(x - last[0], y - last[1]) < .18) return;
    if (last) {
      const speed = Math.hypot(x - last[0], y - last[1]) / Math.max(1, time - this.lastTime);
      this.velocity = this.velocity * .65 + speed * .35;
    }
    const p = pointerType === 'pen' && pressure > 0 ? Math.min(1, pressure * (1 + Math.min(1, tilt) * .3)) : Math.max(.28, .8 - this.velocity * .3);
    this.points.push([x, y, p]); this.lastTime = time;
    // Bound transient memory while keeping the whole path.
    if (this.points.length >= 12000) {
      let tolerance = .8, simplified = simplifyPoints(this.points, tolerance);
      while (simplified.length > 9000 && tolerance < 12) {
        tolerance *= 2; simplified = simplifyPoints(this.points, tolerance);
      }
      if (simplified.length > 9000) simplified = simplified.filter((_, i) => i % 2 === 0 || i === simplified.length - 1);
      this.points.splice(0, this.points.length, ...simplified);
    }
  }
  finish() { return simplifyPoints(this.points); }
}
