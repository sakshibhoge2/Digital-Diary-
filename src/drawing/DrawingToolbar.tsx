import { useEffect, useRef, useState } from 'react';
import { Pencil, Redo2, Trash2, Type, Undo2, ChevronDown, Images, PanelsTopLeft, CalendarDays, BookMarked, BookOpen } from 'lucide-react';
import { renderStroke } from './StrokeRenderer';
import { inkPalette, markerPalette, type ActiveTool, type Brush } from './drawing.types';

const tools: { id: ActiveTool; name: string }[] = [
  { id: 'fountain', name: 'Fountain pen' }, { id: 'ballpoint', name: 'Ballpoint pen' },
  { id: 'pencil', name: 'Pencil' }, { id: 'highlighter', name: 'Highlighter' }, { id: 'eraser', name: 'Eraser' },
];
const defaults: Record<ActiveTool, { width: number; opacity: number }> = {
  fountain: { width: 3, opacity: 1 }, ballpoint: { width: 2, opacity: 1 }, pencil: { width: 3, opacity: .8 },
  highlighter: { width: 24, opacity: .38 }, eraser: { width: 24, opacity: 1 },
};
function ToolIcon({ tool }: { tool: ActiveTool }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {tool === 'fountain' && <><path d="m3 21 3-9 6 6-9 3Zm0 0 6-6 M6 12l9-9 6 6-9 9 M13 5l6 6" />
      <circle cx="9" cy="15" r=".9" fill="#bb934b" stroke="#bb934b" /></>}
    {tool === 'ballpoint' && <><path d="m3 21 4-7L18 3l3 3-11 11-7 4Zm4-7 3 3 M16 5l3 3 M3 21l2-1" />
      <path d="m12 9 3 3" stroke="#bb934b" /></>}
    {tool === 'pencil' && <><path d="m3 21 3-8L17 2l5 5-11 11-8 3Zm3-8 5 5 M8 15 19 4 M3 21l2-5" />
      <path d="m14 5 5 5" stroke="#bb934b" /></>}
    {tool === 'highlighter' && <><path d="m4 17 4-6 9-8 4 4-8 9-6 3-3-2Z M8 11l5 5 M4 17l-1 4 4-2 M14 6l5 5" />
      <path d="m4 17 3 2" stroke="#bb934b" /></>}
    {tool === 'eraser' && <><path d="m3 15 10-12 8 7-10 11H8l-5-4v-2Zm5-6 8 7 M11 21h10" />
      <path d="m5 13 8 7" stroke="#bb934b" /></>}
  </svg>;
}
function Preview({ brush }: { brush: Brush }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current?.getContext('2d'); if (!c) return;
    c.clearRect(0, 0, 240, 44);
    if (brush.tool === 'eraser') { c.strokeStyle = '#805f41'; c.beginPath(); c.arc(120, 22, Math.min(19, brush.width / 3), 0, Math.PI * 2); c.stroke(); return; }
    renderStroke(c, { ...brush, tool: brush.tool, seed: 42, width: Math.min(brush.width, 32),
      points: [[12, 27, .35], [45, 12, .8], [85, 28, .55], [130, 14, .9], [180, 29, .5], [228, 16, .35]] });
  }, [brush]);
  return <canvas ref={canvas} width={240} height={44} className="brush-preview" aria-label="Brush preview" />;
}
export type WritingMode = 'type' | 'draw' | 'photo' | 'decorate';
export function DrawingToolbar({ mode, setMode, openStationery, stationeryOpen, openCalendar, openDetails, openMemories, openOwnership, brush, setBrush, canUndo, canRedo, undo, redo, pages, clearPage, disabled }: {
  mode: WritingMode; setMode: (mode: WritingMode) => void; openStationery: () => void; stationeryOpen: boolean; brush: Brush; setBrush: (b: Brush) => void;
  openCalendar: () => void; openDetails: () => void; openMemories: () => void;
  openOwnership?: () => void;
  canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void; pages: number[];
  clearPage: (page: number) => void; disabled: boolean;
}) {
  const [settings, setSettings] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [ink, setInk] = useState('#182B52');
  const [marker, setMarker] = useState<string>(markerPalette[0][1]);
  useEffect(() => {
    const el = dialog.current; if (!el) return;
    if (confirm !== null && !el.open) el.showModal();
    if (confirm === null && el.open) el.close();
  }, [confirm]);
  function select(tool: ActiveTool) {
    if (brush.tool !== 'highlighter' && brush.tool !== 'eraser') setInk(brush.color);
    setBrush({ ...brush, tool, ...defaults[tool], color: tool === 'highlighter' ? marker : ink });
  }
  function color(value: string) {
    if (brush.tool === 'highlighter') setMarker(value); else setInk(value);
    setBrush({ ...brush, color: value });
  }
  return <div className="drawing-toolbar" role="toolbar" aria-label="Writing and drawing modes">
    <div className="drawing-modes">
      <button type="button" aria-pressed={mode === 'type'} disabled={disabled} onClick={() => { setMode('type'); setSettings(false); }}><Type size={17} /> Type</button>
      <button type="button" aria-pressed={mode === 'draw'} disabled={disabled} onClick={() => setMode('draw')}><Pencil size={17} /> Draw</button>
      <button type="button" aria-pressed={mode === 'photo'} disabled={disabled} onClick={() => setMode('photo')}><Images size={17} /> Photos</button>
      <button type="button" aria-pressed={mode === 'decorate'} aria-haspopup="dialog" aria-expanded={stationeryOpen}
        disabled={disabled} onClick={openStationery}><PanelsTopLeft size={17} /> Stationery</button>
      <button type="button" disabled={disabled} onClick={openCalendar}><CalendarDays size={17} /> Calendar</button>
      <button type="button" disabled={disabled} onClick={openDetails}><BookMarked size={17} /> Memory details</button>
      <button type="button" disabled={disabled} onClick={openMemories}>Memories &amp; index</button>
      {openOwnership && <button type="button" disabled={disabled} onClick={openOwnership}><BookOpen size={17} /> Ownership page</button>}
    </div>
    {mode === 'draw' && <>
      <div className="drawing-tools">
        {tools.map(({ id, name }) => <button key={id} type="button" title={name} aria-label={name} aria-pressed={brush.tool === id}
          disabled={disabled} onClick={() => select(id)}><ToolIcon tool={id} /></button>)}
      </div>
      <div className="brush-settings">
        <button type="button" aria-expanded={settings} onClick={() => setSettings(!settings)} disabled={disabled}>Brush settings <ChevronDown size={15} /></button>
        {settings && <div className="brush-popover">
          {brush.tool !== 'eraser' && <>
            <div className="drawing-palette" aria-label="Colour palette">
              {(brush.tool === 'highlighter' ? markerPalette : inkPalette).map(([name, value]) => <button key={value} type="button"
                title={name} aria-label={name} aria-pressed={brush.color.toUpperCase() === value.toUpperCase()}
                style={{ backgroundColor: value }} onClick={() => color(value)} />)}
              <label title="Custom colour"><input aria-label="Custom drawing colour" type="color" value={brush.color} onChange={(e) => color(e.target.value)} /></label>
            </div>
          </>}
          <label>Thickness <span>{brush.width}</span><input type="range" min={brush.tool === 'highlighter' || brush.tool === 'eraser' ? 8 : 1}
            max={brush.tool === 'eraser' ? 80 : brush.tool === 'highlighter' ? 48 : 12} value={brush.width}
            onChange={(e) => setBrush({ ...brush, width: Number(e.target.value) })} /></label>
          {brush.tool !== 'eraser' && <label>Opacity <span>{Math.round(brush.opacity * 100)}%</span><input type="range" min="5" max="100"
            value={Math.round(brush.opacity * 100)} onChange={(e) => setBrush({ ...brush, opacity: Number(e.target.value) / 100 })} /></label>}
          {brush.tool === 'eraser' && <label>Eraser type <select value={brush.eraser} onChange={(e) => setBrush({ ...brush, eraser: e.target.value as Brush['eraser'] })}>
            <option value="partial">Partial stroke</option><option value="stroke">Entire stroke</option></select></label>}
          <label className="stylus-setting"><input type="checkbox" checked={brush.stylusOnly} onChange={(e) => setBrush({ ...brush, stylusOnly: e.target.checked })} /> Stylus only</label>
          <Preview brush={brush} />
        </div>}
      </div>
      <div className="drawing-tools">
        <button type="button" title="Undo drawing" aria-label="Undo drawing" disabled={disabled || !canUndo} onClick={undo}><Undo2 /></button>
        <button type="button" title="Redo drawing" aria-label="Redo drawing" disabled={disabled || !canRedo} onClick={redo}><Redo2 /></button>
        <button type="button" title="Clear drawings" aria-label="Clear drawings" disabled={disabled} onClick={() => setConfirm(pages[0])}><Trash2 /></button>
      </div>
    </>}
    <dialog ref={dialog} className="drawing-confirm" aria-label="Clear drawings" onCancel={() => setConfirm(null)}>
      {confirm !== null && <>
      <p>Clear drawings on this page?</p>
      <label>Page <select value={confirm} onChange={(e) => setConfirm(Number(e.target.value))}>
        {pages.map((p) => <option key={p} value={p}>{p + 1}</option>)}</select></label>
      <button type="button" onClick={() => { clearPage(confirm); setConfirm(null); }}>Clear</button>
      <button type="button" autoFocus onClick={() => setConfirm(null)}>Cancel</button>
      </>}
    </dialog>
  </div>;
}
