import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { validSignature, type Signature, type SignaturePoint } from './settings';

export function signatureSegments(signature: Signature) {
  return signature.strokes.flatMap((stroke) => stroke.map((p, i) => {
    const previous = stroke[Math.max(0, i - 1)];
    const x = p[0] * 600, y = p[1] * 220;
    const d = i ? 'M' + previous[0] * 600 + ' ' + previous[1] * 220 + 'L' + x + ' ' + y
      : 'M' + x + ' ' + y + 'l0.01 0';
    return { d, width: signature.width * (0.55 + 0.9 * p[2]) };
  }));
}
export function SignatureMark({ value, className }: { value: Signature; className?: string }) {
  return <svg className={className} viewBox="0 0 600 220" role="img" aria-label="Handwritten signature">
    {signatureSegments(value).map((s, i) => <path key={i} d={s.d} stroke={value.colour} strokeWidth={s.width}
      strokeLinecap="round" fill="none" />)}
  </svg>;
}
export function SignatureEditor({ value, onChange }: { value: Signature; onChange: (s: Signature) => void }) {
  const active = useRef<SignaturePoint[] | null>(null);
  const [live, setLive] = useState<SignaturePoint[]>([]);
  const [redo, setRedo] = useState<SignaturePoint[][]>([]);
  const cursor = useRef<SignaturePoint>([.5, .5, .5]);
  const point = (event: PointerEvent<SVGSVGElement>): SignaturePoint => {
    const r = event.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
    return [clamp((event.clientX - r.left) / r.width), clamp((event.clientY - r.top) / r.height),
      clamp(event.pointerType === 'pen' ? event.pressure : .5)];
  };
  function commit() {
    if (active.current?.length && validSignature({ ...value, strokes: [...value.strokes, active.current] })) {
      onChange({ ...value, strokes: [...value.strokes, active.current] }); setRedo([]);
    }
    active.current = null; setLive([]);
  }
  function keyboard(event: KeyboardEvent<SVGSVGElement>) {
    const p = cursor.current, delta = event.shiftKey ? .04 : .01;
    if (event.key === ' ') {
      event.preventDefault();
      if (active.current) commit(); else { active.current = [[...p]]; setLive([...active.current]); }
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      cursor.current = [Math.max(0, Math.min(1, p[0] + (event.key === 'ArrowRight' ? delta : event.key === 'ArrowLeft' ? -delta : 0))),
        Math.max(0, Math.min(1, p[1] + (event.key === 'ArrowDown' ? delta : event.key === 'ArrowUp' ? -delta : 0))), .5];
      if (active.current && active.current.length < 4000) { active.current.push([...cursor.current]); setLive([...active.current]); }
    }
  }
  const shown: Signature = { ...value, strokes: [...value.strokes, ...(live.length ? [live] : [])] };
  return <div className="signature-editor">
    <p>Draw with a mouse, touch or stylus. With a keyboard, use arrows to move and Space to start or stop a stroke.</p>
    <svg viewBox="0 0 600 220" preserveAspectRatio="none" tabIndex={0} role="application" aria-label="Signature drawing area"
      onKeyDown={keyboard}
      onPointerDown={(e) => {
        if (active.current || value.strokes.length >= 100) return;
        e.currentTarget.setPointerCapture(e.pointerId); active.current = [point(e)]; setLive([...active.current]);
      }}
      onPointerMove={(e) => {
        if (!active.current || active.current.length >= 4000) return;
        active.current.push(point(e)); setLive([...active.current]);
      }}
      onPointerUp={commit} onPointerCancel={commit} onLostPointerCapture={commit}>
      {signatureSegments(shown).map((s, i) => <path key={i} d={s.d} stroke={shown.colour} strokeWidth={s.width}
        strokeLinecap="round" fill="none" />)}
    </svg>
    <div className="personal-controls">
      <label>Ink <input type="color" value={value.colour} onChange={(e) => onChange({ ...value, colour: e.target.value })} /></label>
      <label>Thickness <input type="range" min="1" max="12" value={value.width} onChange={(e) => onChange({ ...value, width: +e.target.value })} /></label>
      <button type="button" disabled={!value.strokes.length} onClick={() => {
        setRedo([...redo, value.strokes[value.strokes.length - 1]]); onChange({ ...value, strokes: value.strokes.slice(0, -1) });
      }}>Undo</button>
      <button type="button" disabled={!redo.length} onClick={() => {
        onChange({ ...value, strokes: [...value.strokes, redo[redo.length - 1]] }); setRedo(redo.slice(0, -1));
      }}>Redo</button>
      <button type="button" disabled={!value.strokes.length} onClick={() => {
        setRedo([]); onChange({ ...value, strokes: [] });
      }}>Clear</button>
    </div>
  </div>;
}
