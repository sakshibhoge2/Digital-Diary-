import { Copy, FlipHorizontal, FlipVertical, Lock, Unlock, Layers, Redo2, Trash2, Undo2 } from 'lucide-react';
import type { Decoration } from './decoration.types';

export function DecorationToolbar({ selected, disabled, update, duplicate, remove, reorder, undo, redo, canUndo, canRedo }: {
  selected?: Decoration; disabled: boolean; update: (patch: Partial<Decoration>, key?: string) => void;
  duplicate: () => void; remove: () => void; reorder: (d: -1 | 1) => void;
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean;
}) {
  return <div className="photo-toolbar decoration-toolbar" role="toolbar" aria-label="Decoration tools">
    <button type="button" aria-label="Undo scrapbook change" disabled={disabled || !canUndo} onClick={undo}><Undo2 size={17} /></button>
    <button type="button" aria-label="Redo scrapbook change" disabled={disabled || !canRedo} onClick={redo}><Redo2 size={17} /></button>
    {selected ? <>
      <button type="button" disabled={disabled} onClick={() => update({ locked: !selected.locked })}>
        {selected.locked ? <Unlock size={16} /> : <Lock size={16} />}{selected.locked ? 'Unlock' : 'Lock'}</button>
      <button type="button" disabled={disabled} onClick={duplicate}><Copy size={16} /> Duplicate</button>
      <button type="button" disabled={disabled || selected.locked} onClick={remove}><Trash2 size={16} /> Remove</button>
      <button type="button" disabled={disabled || selected.locked} onClick={() => reorder(-1)}><Layers size={16} /> Backward</button>
      <button type="button" disabled={disabled || selected.locked} onClick={() => reorder(1)}><Layers size={16} /> Forward</button>
      <button type="button" aria-label="Flip horizontally" disabled={disabled || selected.locked}
        onClick={() => update({ flipX: !selected.flipX })}><FlipHorizontal size={17} /></button>
      <button type="button" aria-label="Flip vertically" disabled={disabled || selected.locked}
        onClick={() => update({ flipY: !selected.flipY })}><FlipVertical size={17} /></button>
      <label className="photo-range">Opacity {Math.round(selected.opacity * 100)}%
        <input aria-label="Sticker opacity" type="range" min="5" max="100" value={Math.round(selected.opacity * 100)}
          disabled={disabled || selected.locked} onChange={(e) => update({ opacity: Number(e.target.value) / 100 }, 'opacity')} /></label>
      <label>Layer <select aria-label="Sticker layer" value={selected.layer} disabled={disabled || selected.locked}
        onChange={(e) => update({ layer: e.target.value as Decoration['layer'] })}>
        <option value="back">Below writing</option><option value="front">Above writing</option></select></label>
    </> : <span>Select a sticker on the page to edit it.</span>}
  </div>;
}
