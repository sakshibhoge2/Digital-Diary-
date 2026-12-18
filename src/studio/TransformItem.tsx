import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { fitPhoto, type Geometry } from '../photos/geometry';

type Point = { x: number; y: number };
type Gesture = { action: string; start: Geometry; points: Map<number, Point>; origin: Point;
  pinch?: { distance: number; angle: number; center: Point; base: Geometry } };
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const angle = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// The same paper coordinates and gestures are used for photographs and stickers.
export function TransformItem({ id, page, geometry, kind, layer, active, selected, locked, label,
  opacity = 1, children, onSelect, onCommit, onRemove }: {
  id: string; page: number; geometry: Geometry; kind: 'photo' | 'decoration'; layer: 'back' | 'front';
  active: boolean; selected: boolean; locked: boolean; label: string; opacity?: number; children: ReactNode;
  onSelect: (id: string) => void; onCommit: (id: string, g: Geometry, page: number) => void; onRemove: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null), latest = useRef<Geometry | null>(null);
  const [preview, setPreview] = useState<Geometry | null>(null);
  const g = preview || geometry;
  function point(e: ReactPointerEvent): Point {
    const r = root.current!.parentElement!.getBoundingClientRect();
    return { x: (e.clientX - r.left) * 600 / r.width, y: (e.clientY - r.top) * 800 / r.height };
  }
  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (!active || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); onSelect(id);
    if (locked) return;
    const p = point(e), action = (e.target as HTMLElement).dataset.handle || 'move';
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!gesture.current) {
      gesture.current = { action, start: g, origin: p, points: new Map([[e.pointerId, p]]) };
      latest.current = g;
    } else {
      const t = gesture.current; t.points.set(e.pointerId, p);
      if (t.points.size === 2) {
        const [a, b] = [...t.points.values()];
        t.pinch = { distance: Math.max(1, distance(a, b)), angle: angle(a, b), center: midpoint(a, b), base: latest.current || g };
      }
    }
  }
  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const t = gesture.current; if (!t || !t.points.has(e.pointerId)) return;
    e.preventDefault(); e.stopPropagation();
    const p = point(e); t.points.set(e.pointerId, p);
    let next: Geometry;
    if (t.pinch && t.points.size >= 2) {
      const [a, b] = [...t.points.values()], q = t.pinch, mid = midpoint(a, b), scale = distance(a, b) / q.distance;
      next = { ...q.base, x: q.base.x + mid.x - q.center.x, y: q.base.y + mid.y - q.center.y,
        width: q.base.width * scale, height: q.base.height * scale, rotation: q.base.rotation + angle(a, b) - q.angle };
    } else if (t.action === 'rotate') {
      next = { ...t.start, rotation: t.start.rotation + angle(t.start, p) - angle(t.start, t.origin) };
    } else if (t.action === 'resize') {
      const scale = distance(t.start, p) / Math.max(1, distance(t.start, t.origin));
      next = { ...t.start, width: t.start.width * scale, height: t.start.height * scale };
    } else next = { ...t.start, x: t.start.x + p.x - t.origin.x, y: t.start.y + p.y - t.origin.y };
    next = fitPhoto(next); latest.current = next; setPreview(next);
  }
  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const t = gesture.current; if (!t || !t.points.has(e.pointerId)) return;
    e.preventDefault(); e.stopPropagation(); t.points.delete(e.pointerId);
    if (t.points.size) {
      t.start = latest.current || t.start; t.origin = [...t.points.values()][0]; t.action = 'move'; t.pinch = undefined; return;
    }
    const end = latest.current; gesture.current = null; latest.current = null; setPreview(null);
    if (end && (end.x !== geometry.x || end.y !== geometry.y || end.width !== geometry.width ||
      end.height !== geometry.height || end.rotation !== geometry.rotation)) onCommit(id, end, page);
  }
  const attrs = kind === 'photo' ? {
    'data-photo-layer': layer, 'data-photo-x': g.x, 'data-photo-y': g.y, 'data-photo-width': g.width,
    'data-photo-height': g.height, 'data-photo-rotation': g.rotation,
  } : { 'data-decoration-layer': layer };
  return <div ref={root} className={'photo-item' + (kind === 'decoration' ? ' decoration-item' : '') +
    (active ? ' photo-item--active' : '') + (selected ? ' photo-item--selected' : '')}
    style={{ left: g.x / 6 + '%', top: g.y / 8 + '%', width: g.width / 6 + '%', height: g.height / 8 + '%',
      transform: 'translate(-50%, -50%) rotate(' + g.rotation + 'deg)' }}
    {...attrs} data-item-x={g.x} data-item-y={g.y} data-item-width={g.width} data-item-height={g.height}
    data-item-rotation={g.rotation} data-item-opacity={opacity}
    role={active ? 'button' : 'img'} tabIndex={active ? 0 : undefined} aria-label={label} aria-pressed={active ? selected : undefined}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
    onKeyDown={(e) => {
      if (!active) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); }
      else if (selected && !locked && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault(); const step = e.shiftKey ? 10 : 2;
        onCommit(id, fitPhoto({ ...g, x: g.x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
          y: g.y + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0) }), page);
      } else if (selected && !locked && e.key === 'Delete') { e.preventDefault(); onRemove(id); }
    }}>
    {children}
    {active && selected && <><span className="photo-outline" aria-hidden="true" />
      {!locked && <>{['tl', 'tr', 'bl', 'br'].map((corner) =>
        <span key={corner} className={'photo-handle photo-handle--' + corner} data-handle="resize" aria-hidden="true" />)}
        <span className="photo-handle photo-handle--rotate" data-handle="rotate" aria-hidden="true" /></>}</>}
  </div>;
}
