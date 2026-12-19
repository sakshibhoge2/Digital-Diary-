import { useEffect, useState } from 'react';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { environmentThumbnail, environmentUrl } from './assets';
import { diaryAssets } from '../assets/images/diaryAssets';
import { deskCatalog, type DeskName } from './deskCatalog';
import './desk-backdrop.css';

type Layer = { name: DeskName; url: string };
const loading = new Map<string, Promise<void>>();
const readyDesks = new Map<DeskName, string>([[deskCatalog[0].name, diaryAssets.background]]);

// Keep the previous photograph visible until the next one has loaded and decoded.
function preload(url: string): Promise<void> {
  const existing = loading.get(url);
  if (existing) return existing;
  const task = new Promise<void>((resolve, reject) => {
    const image = new Image();
    image.onload = () => { void (image.decode ? image.decode() : Promise.resolve()).then(resolve, reject); };
    image.onerror = () => reject(new Error('Desk image unavailable.'));
    image.src = url;
  });
  loading.set(url, task);
  void task.then(() => loading.delete(url), () => loading.delete(url));
  return task;
}

export async function preloadDeskEnvironment(name: DeskName) {
  const known = readyDesks.get(name);
  if (known) return known;
  const url = await environmentUrl(name, false);
  await preload(url); readyDesks.set(name, url);
  return url;
}

export function DeskBackdrop({ environment, thumbnail = false }: {
  environment: DeskName; thumbnail?: boolean;
}) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState<Layer>(() => {
    const cached = !thumbnail && readyDesks.get(environment);
    return cached ? { name: environment, url: cached } : { name: deskCatalog[0].name,
      url: thumbnail ? environmentThumbnail(deskCatalog[0].name) ?? diaryAssets.background : diaryAssets.background };
  });
  const [next, setNext] = useState<Layer | null>(null);
  const [failed, setFailed] = useState<DeskName | null>(null);

  useEffect(() => {
    if (next || shown.name === environment || failed === environment) return;
    let live = true;
    void (async () => {
      try {
        const url = thumbnail ? await environmentUrl(environment, true) : await preloadDeskEnvironment(environment);
        if (thumbnail) await preload(url);
        if (!live) return;
        const layer = { name: environment, url };
        if (reduced) setShown(layer);
        else setNext(layer);
      } catch { if (live) setFailed(environment); }
    })();
    return () => { live = false; };
  }, [environment, thumbnail, shown.name, next, reduced, failed]);

  useEffect(() => {
    if (reduced && next) { setShown(next); setNext(null); }
  }, [reduced, next]);

  return <>
    <div className="desk-backdrop" aria-hidden="true" data-desk={shown.name}>
      {[shown, ...(next ? [next] : [])].map((layer) => <img key={layer.name} src={layer.url} alt="" draggable={false}
        data-original={layer.name === deskCatalog[0].name ? '' : undefined}
        className={layer === next ? 'desk-backdrop__incoming' : undefined} onAnimationEnd={(event) => {
          if (event.animationName === 'desk-crossfade' && next) { setShown(next); setNext(null); }
        }} />)}
    </div>
    {failed === environment && <div className="desk-backdrop-status" role="status">
      Desk image could not be loaded. <button type="button" onClick={() => setFailed(null)}>Retry</button>
    </div>}
  </>;
}
