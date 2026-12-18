import { useCallback, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { paperPoint, simplifyPoints, StrokeCapture } from './FreehandEngine';
import { renderPage, renderStroke, sameProjection } from './StrokeRenderer';
import { PAGE_HEIGHT, PAGE_WIDTH, type Brush, type DrawingPoint, type PageAnchor, type ProjectedStroke } from './drawing.types';
import './drawing.css';

type Props = {
  page: number; slot: number; visible: number; strokes: ProjectedStroke[]; brush: Brush; active: boolean;
  onAnchor: (page: number, x: number, y: number) => PageAnchor;
  onFinish: (page: number, brush: Brush, points: DrawingPoint[], anchor: PageAnchor, seed: number, endAnchor?: PageAnchor) => void;
};
type Gesture = { pointer: number; capture: StrokeCapture; anchor: PageAnchor; brush: Brush; seed: number };
export function DrawingLayer({ page, slot, visible, strokes, brush, active, onAnchor, onFinish }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const committed = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const rendered = useRef<ProjectedStroke[]>([]);
  const frame = useRef(0);
  const latest = useRef({ strokes, onFinish }); latest.current = { strokes, onFinish };
  const paintLive = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const canvas = live.current, ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      ctx.setTransform(canvas.width / PAGE_WIDTH, 0, 0, canvas.height / PAGE_HEIGHT, 0, 0);
      ctx.clearRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
      const g = gesture.current;
      if (g && g.brush.tool !== 'eraser') {
        const points = g.capture.points.length > 2048 ? simplifyPoints(g.capture.points, 1.25) : g.capture.points;
        renderStroke(ctx, { ...g.brush, tool: g.brush.tool, points, seed: g.seed });
      }
    });
  }, []);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const resize = () => {
      const r = el.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const width = Math.max(1, Math.round(r.width * dpr)), height = Math.max(1, Math.round(r.height * dpr));
      let changed = false;
      for (const canvas of [committed.current, live.current]) if (canvas && (canvas.width !== width || canvas.height !== height)) {
        canvas.width = width; canvas.height = height;
        changed = true;
      }
      if (committed.current && (changed || !rendered.current.length)) {
        renderPage(committed.current, latest.current.strokes); rendered.current = latest.current.strokes;
      }
      paintLive();
    };
    const observer = new ResizeObserver(resize); observer.observe(el); resize();
    window.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); cancelAnimationFrame(frame.current); frame.current = 0; };
  }, [paintLive]);
  useLayoutEffect(() => {
    const previous = rendered.current;
    if (committed.current) {
      const append = previous.length && strokes.length >= previous.length && previous.every((p, i) => sameProjection(p, strokes[i]));
      if (!append || strokes.length !== previous.length) renderPage(committed.current, strokes, append ? previous.length : 0);
      rendered.current = strokes;
    }
  }, [strokes]);
  function placeCursor(x: number, y: number) {
    const el = cursor.current;
    if (!el || !root.current || brush.tool !== 'eraser') return;
    const r = root.current.getBoundingClientRect();
    el.style.display = 'block'; el.style.left = (x * 100 / PAGE_WIDTH) + '%'; el.style.top = (y * 100 / PAGE_HEIGHT) + '%';
    el.style.width = (brush.width * r.width / PAGE_WIDTH) + 'px'; el.style.height = (brush.width * r.height / PAGE_HEIGHT) + 'px';
  }
  function sample(event: PointerEvent, g: Gesture) {
    const rect = root.current?.getBoundingClientRect(); if (!rect) return;
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
    const [x, y] = paperPoint(event.clientX, event.clientY, rect);
    const tilt = g.brush.tool === 'pencil' ? Math.hypot(event.tiltX || 0, event.tiltY || 0) / 90 : 0;
    g.capture.add(x, y, event.timeStamp, event.pressure, event.pointerType, tilt);
    placeCursor(x, y);
  }
  function down(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!active || gesture.current || event.button !== 0 || (brush.stylusOnly && event.pointerType !== 'pen')) return;
    event.preventDefault();
    const rect = root.current!.getBoundingClientRect();
    // ProseMirror hit testing must see the text beneath the drawing canvas.
    const target = event.currentTarget;
    target.style.pointerEvents = 'none';
    let anchor: PageAnchor;
    try { anchor = onAnchor(page, event.clientX, event.clientY); }
    finally { target.style.pointerEvents = ''; }
    const g: Gesture = { pointer: event.pointerId, capture: new StrokeCapture(), anchor, brush: { ...brush }, seed: crypto.getRandomValues(new Uint32Array(1))[0] };
    gesture.current = g;
    const [x, y] = paperPoint(event.clientX, event.clientY, rect);
    g.capture.add(x, y, event.timeStamp, event.pressure, event.pointerType);
    event.currentTarget.setPointerCapture(event.pointerId); placeCursor(x, y); paintLive();
  }
  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!active) return;
    const native = event.nativeEvent;
    const rect = root.current?.getBoundingClientRect();
    if (rect) { const [x, y] = paperPoint(event.clientX, event.clientY, rect); placeCursor(x, y); }
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    event.preventDefault();
    const coalesced = native.getCoalescedEvents?.() || [];
    if (coalesced.length) for (const point of coalesced) sample(point, g); else sample(native, g);
    paintLive();
  }
  function finish(event: ReactPointerEvent<HTMLCanvasElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    if (event.type === 'pointerup') sample(event.nativeEvent, g);
    gesture.current = null;
    let endAnchor: PageAnchor | undefined;
    const rect = root.current?.getBoundingClientRect();
    if (event.type === 'pointerup' && g.brush.tool === 'highlighter' && g.anchor.kind === 'text' && rect &&
      event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) {
      event.currentTarget.style.pointerEvents = 'none';
      try { endAnchor = onAnchor(page, event.clientX, event.clientY); }
      finally { event.currentTarget.style.pointerEvents = ''; }
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cursor.current) cursor.current.style.display = 'none';
    const points = g.capture.finish();
    if (points.length) latest.current.onFinish(page, g.brush, points, g.anchor, g.seed, endAnchor);
    paintLive();
  }
  return <div ref={root} className={'drawing-page' + (active ? ' drawing-page--active' : '')} data-drawing-page={page}
    style={{ left: (slot * 100 / visible) + '%', width: (100 / visible) + '%' }}>
    <canvas ref={committed} className="drawing-committed" aria-hidden="true" />
    <canvas ref={live} className="drawing-live" aria-label={'Drawing surface, page ' + (page + 1)}
      onPointerDown={down} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
      onPointerLeave={() => { if (!gesture.current && cursor.current) cursor.current.style.display = 'none'; }} />
    {active && brush.tool === 'eraser' && <div className="drawing-eraser-cursor" ref={cursor} />}
  </div>;
}
