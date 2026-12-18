import { useRef } from 'react';
import { Camera, Copy, ImagePlus, Lock, Unlock, Trash2, Undo2, Redo2, Layers } from 'lucide-react';
import { fonts, inks } from '../writing/entry';
import { filters, frames, type Photo } from './photo.types';

const names: Record<string, string> = { original: 'Original', white: 'Classic white Polaroid', cream: 'Vintage cream Polaroid',
  torn: 'Torn paper edges', rounded: 'Rounded photograph', gold: 'Antique gold frame', vintage: 'Vintage',
  warm: 'Warm', sepia: 'Sepia', mono: 'Black and white', faded: 'Faded film' };
export function PhotoToolbar({ selected, disabled, turning, onFiles, update, duplicate, remove, reorder, undo, redo, canUndo, canRedo }: {
  selected?: Photo; disabled: boolean; turning: boolean; onFiles: (files: FileList | File[]) => void;
  update: (patch: Partial<Photo>, key?: string) => void; duplicate: () => void; remove: () => void; reorder: (d: -1 | 1) => void;
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  const file = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);
  function files(el: HTMLInputElement) { if (el.files?.length) onFiles(el.files); el.value = ''; }
  function range(label: string, key: 'brightness' | 'contrast' | 'saturation' | 'intensity' | 'fontSize' | 'rotation', min: number, max: number) {
    return <label className="photo-range">{label} <span>{selected?.[key]}</span>
      <input type="range" min={min} max={max} value={selected?.[key] ?? min} disabled={disabled || !!selected?.locked}
        onChange={(e) => update({ [key]: Number(e.target.value) }, key)} /></label>;
  }
  function crop(index: number, label: string) {
    const c = selected?.crop || [0, 0, 1, 1];
    const value = index === 0 ? c[0] : index === 1 ? c[1] : index === 2 ? 1 - c[0] - c[2] : 1 - c[1] - c[3];
    return <label className="photo-range">{label} <span>{Math.round(value * 100)}%</span>
      <input type="range" min="0" max="90" value={Math.round(value * 100)} disabled={disabled || !!selected?.locked}
        onChange={(e) => {
          const n = Number(e.target.value) / 100, next = [...c] as Photo['crop'];
          if (index === 0) { next[0] = Math.min(n, c[0] + c[2] - .05); next[2] = c[0] + c[2] - next[0]; }
          if (index === 1) { next[1] = Math.min(n, c[1] + c[3] - .05); next[3] = c[1] + c[3] - next[1]; }
          if (index === 2) next[2] = Math.max(.05, 1 - c[0] - n);
          if (index === 3) next[3] = Math.max(.05, 1 - c[1] - n);
          update({ crop: next }, 'crop' + index);
        }} /></label>;
  }
  return <div className={'photo-toolbar' + (turning ? ' photo-toolbar--turning' : '')} aria-hidden={turning || undefined}
    role="toolbar" aria-label="Photograph tools">
    <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => files(e.currentTarget)} />
    <input ref={camera} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(e) => files(e.currentTarget)} />
    <button type="button" disabled={disabled} onClick={() => file.current?.click()}><ImagePlus size={17} /> Add photograph</button>
    <button type="button" disabled={disabled} onClick={() => camera.current?.click()}><Camera size={17} /> Camera</button>
    <button type="button" aria-label="Undo photograph change" disabled={disabled || !canUndo} onClick={undo}><Undo2 size={17} /></button>
    <button type="button" aria-label="Redo photograph change" disabled={disabled || !canRedo} onClick={redo}><Redo2 size={17} /></button>
    {selected ? <div className="photo-settings">
      <button type="button" disabled={disabled} onClick={() => update({ locked: !selected.locked })}>
        {selected.locked ? <Unlock size={16} /> : <Lock size={16} />} {selected.locked ? 'Unlock' : 'Lock'}</button>
      <button type="button" disabled={disabled} onClick={duplicate}><Copy size={16} /> Duplicate</button>
      <button type="button" disabled={disabled} onClick={remove}><Trash2 size={16} /> Remove</button>
      <button type="button" disabled={disabled || selected.locked} onClick={() => reorder(-1)}><Layers size={16} /> Backward</button>
      <button type="button" disabled={disabled || selected.locked} onClick={() => reorder(1)}><Layers size={16} /> Forward</button>
      <label>Frame <select aria-label="Frame" value={selected.frame} disabled={disabled || selected.locked}
        onChange={(e) => update({ frame: e.target.value as Photo['frame'] })}>
        {frames.map((v) => <option key={v} value={v}>{names[v]}</option>)}</select></label>
      <label>Filter <select aria-label="Filter" value={selected.filter} disabled={disabled || selected.locked}
        onChange={(e) => update({ filter: e.target.value as Photo['filter'] })}>
        {filters.map((v) => <option key={v} value={v}>{names[v]}</option>)}</select></label>
      <label>Layer <select aria-label="Layer" value={selected.layer} disabled={disabled || selected.locked}
        onChange={(e) => update({ layer: e.target.value as Photo['layer'] })}>
        <option value="back">Below writing</option><option value="front">Above writing</option></select></label>
      {(selected.frame === 'white' || selected.frame === 'cream') && <>
        <label>Caption <input value={selected.caption} maxLength={160} disabled={disabled || selected.locked}
          onChange={(e) => update({ caption: e.target.value }, 'caption')} /></label>
        <label>Handwriting <select aria-label="Handwriting" value={selected.font} disabled={disabled || selected.locked}
          onChange={(e) => update({ font: e.target.value as Photo['font'] })}>{fonts.map((v) => <option key={v}>{v}</option>)}</select></label>
        <label>Ink <select aria-label="Ink" value={selected.ink} disabled={disabled || selected.locked}
          onChange={(e) => update({ ink: e.target.value })}>{inks.map(([n, v]) => <option value={v} key={v}>{n}</option>)}</select></label>
        {range('Caption size', 'fontSize', 12, 48)}
      </>}
      <details><summary>Adjust photo</summary><div className="photo-adjustments">
        {range('Rotation', 'rotation', -180, 180)}{range('Intensity', 'intensity', 0, 100)}
        {range('Brightness', 'brightness', 50, 150)}{range('Contrast', 'contrast', 50, 150)}{range('Saturation', 'saturation', 0, 200)}
        {crop(0, 'Crop left')}{crop(1, 'Crop top')}{crop(2, 'Crop right')}{crop(3, 'Crop bottom')}
        <button type="button" disabled={disabled || selected.locked} onClick={() => update({ crop: [0, 0, 1, 1] })}>Reset crop</button>
      </div></details>
    </div> : <span>Select a photograph to edit it.</span>}
  </div>;
}
