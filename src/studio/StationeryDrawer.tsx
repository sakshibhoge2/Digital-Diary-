import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { catalog, collections, preloadStationery, stationeryUrl, titleCase, useStationery } from './catalog';
import './studio.css';

export const DECORATION_DRAG_TYPE = 'application/x-dear-diary-decoration';
export function StationeryDrawer({ onClose, onChoose }: { onClose: () => void; onChoose: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const loadState = useStationery();
  const [collection, setCollection] = useState(-1);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 740px)').matches);
  const host = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null), close = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 740px)');
    const change = () => setMobile(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (window.matchMedia('(max-width: 740px)').matches ? close.current : search.current)?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport, el = host.current;
    if (!mobile || !viewport || !el) return;
    const update = () => {
      if (viewport.scale !== 1) return;
      el.style.setProperty('--drawer-viewport-top', viewport.offsetTop + 'px');
      el.style.setProperty('--drawer-viewport-height', viewport.height + 'px');
    };
    update();
    viewport.addEventListener('resize', update); viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update); viewport.removeEventListener('scroll', update);
      el.style.removeProperty('--drawer-viewport-top'); el.style.removeProperty('--drawer-viewport-height');
    };
  }, [mobile]);
  const normalized = query.trim().toLowerCase();
  const shown = catalog.filter((a) => (!normalized ? collection < 0 || a.category === collections[collection] :
    (a.label + ' ' + a.category + ' ' + titleCase(a.category)).toLowerCase().includes(normalized)));
  function changeCollection(index: number) {
    setCollection(index); setQuery(''); if (grid.current) grid.current.scrollTop = 0;
  }
  function keys(e: KeyboardEvent<HTMLElement>) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (e.key === 'Tab' && mobile) {
      const list = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, [tabindex="0"]') || [])];
      if (!list.length) return;
      if (e.shiftKey && document.activeElement === list[0]) { e.preventDefault(); list.at(-1)?.focus(); }
      else if (!e.shiftKey && document.activeElement === list.at(-1)) { e.preventDefault(); list[0].focus(); }
    }
    const target = e.target as HTMLElement;
    if (!target.matches('.stationery-tile') || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
    const tiles = [...(grid.current?.querySelectorAll<HTMLButtonElement>('.stationery-tile') || [])];
    const i = tiles.indexOf(target as HTMLButtonElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tiles.length - 1 : i +
      (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' ? -3 : 3);
    e.preventDefault(); tiles[Math.max(0, Math.min(tiles.length - 1, next))]?.focus();
  }
  return createPortal(<div ref={host} className={'stationery-host' + (mobile ? ' stationery-host--mobile' : '')}>
    {mobile && <div className="stationery-backdrop" onClick={onClose} aria-hidden="true" />}
    <aside ref={panel} className="stationery-drawer" role="dialog" aria-modal={mobile} aria-labelledby="stationery-title" onKeyDown={keys}>
      <span className="drawer-hinge drawer-hinge--left" aria-hidden="true" /><span className="drawer-hinge drawer-hinge--right" aria-hidden="true" />
      <span className="drawer-screw drawer-screw--tl" aria-hidden="true" /><span className="drawer-screw drawer-screw--tr" aria-hidden="true" />
      <header className="drawer-header">
        <div className="drawer-plaque"><span aria-hidden="true">✦</span><h2 id="stationery-title">Stationery</h2><span aria-hidden="true">✦</span></div>
        <button ref={close} className="drawer-close" type="button" aria-label="Close stationery drawer" onClick={onClose}><X size={20} /></button>
      </header>
      <label className="drawer-search"><Search size={18} aria-hidden="true" />
        <input ref={search} type="search" value={query} placeholder="Search stationery" aria-label="Search stationery"
          onChange={(e) => { setQuery(e.target.value); if (grid.current) grid.current.scrollTop = 0; }} /></label>
      <div className="drawer-navigation">
        <button type="button" aria-label="Previous collection" disabled={collection < 0} onClick={() => changeCollection(collection - 1)}><ChevronLeft size={20} /></button>
        <select aria-label="Stationery collection" value={collection} onChange={(e) => changeCollection(Number(e.target.value))}>
          <option value={-1}>All collections</option>
          {collections.map((c, i) => <option key={c} value={i}>{titleCase(c)}</option>)}
        </select>
        <button type="button" aria-label="Next collection" disabled={collection >= collections.length - 1} onClick={() => changeCollection(collection + 1)}><ChevronRight size={20} /></button>
      </div>
      <div className="drawer-tray" ref={grid} aria-label="Stationery compartments">
        {loadState !== 'ready' && <div className="drawer-empty" role="status">
          {loadState === 'failed' ? <><p>Stationery could not be loaded.</p>
            <button type="button" onClick={preloadStationery}>Retry loading</button></> : 'Loading stationery…'}
        </div>}
        {loadState === 'ready' && shown.map((a) => <button className="stationery-tile" type="button" key={a.id} draggable
          aria-label={'Choose ' + a.label} title={titleCase(a.label)}
          onDragStart={(e) => { e.dataTransfer.setData(DECORATION_DRAG_TYPE, a.id); e.dataTransfer.effectAllowed = 'copy'; }}
          onClick={() => onChoose(a.id)}>
          <img src={stationeryUrl(a.id)} alt="" draggable={false} /><span>{titleCase(a.label)}</span>
        </button>)}
        {loadState === 'ready' && !shown.length && <p className="drawer-empty" role="status">No matching stationery.</p>}
      </div>
      <footer className="drawer-footer"><span>{shown.length} {shown.length === 1 ? 'piece' : 'pieces'}</span>
        <span>Choose or drag onto the page</span></footer>
      <span className="drawer-screw drawer-screw--bl" aria-hidden="true" /><span className="drawer-screw drawer-screw--br" aria-hidden="true" />
    </aside>
  </div>, document.body);
}
