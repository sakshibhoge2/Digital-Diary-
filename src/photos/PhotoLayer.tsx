import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Photo } from './photo.types';
import type { PhotoStore } from './PhotoStore';
import { paintPhoto } from './photoArtwork';
import type { Geometry } from './geometry';
import { TransformItem } from '../studio/TransformItem';
import { assetFor, stationeryUrl, useStationery } from '../studio/catalog';
import { sortScrapbook } from '../studio/scrapbook';
import type { ProjectedDecoration } from '../studio/decoration.types';
import './photos.css';

export type ProjectedPhoto = { photo: Photo; page: number; x: number; y: number };
function PhotoArtwork({ photo, store, selected }: { photo: Photo; store: PhotoStore; selected: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const full = selected || photo.width > 270;
  useEffect(() => {
    const surface = canvas.current;
    return () => { if (surface) { surface.width = 1; surface.height = 1; } };
  }, []);
  useEffect(() => () => { image?.removeAttribute('src'); }, [image]);
  useEffect(() => {
    let live = true, url: string | undefined;
    setFailed(false);
    store.load(photo.attachmentId, !full).then((blob) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { if (live) setImage(img); if (url) URL.revokeObjectURL(url); };
      img.onerror = () => { if (live) setFailed(true); if (url) URL.revokeObjectURL(url); };
      img.src = url;
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [store, photo.attachmentId, full]);
  useLayoutEffect(() => {
    const draw = () => { if (canvas.current && image) paintPhoto(canvas.current, image, photo); };
    draw(); let live = true;
    Promise.all([document.fonts.load('24px "' + photo.font + '"', photo.caption || 'Diary'),
      document.fonts.load('24px "Noto Serif Devanagari"', photo.caption || 'डायरी')])
      .then(() => { if (live) draw(); }).catch(() => {});
    return () => { live = false; };
  }, [image, photo]);
  return <><canvas ref={canvas} className="photo-art" aria-hidden="true" />
    {failed && <span className="photo-error">Photo unavailable</span>}</>;
}

export function PhotoLayer({ items, decorations, page, slot, visible, layer, store, photoActive, decorationActive,
  selectedPhoto, selectedDecoration, onSelectPhoto, onSelectDecoration, onCommitPhoto, onCommitDecoration,
  onRemovePhoto, onRemoveDecoration }: {
  items: ProjectedPhoto[]; decorations: ProjectedDecoration[]; page: number; slot: number; visible: number;
  layer: Photo['layer']; store: PhotoStore; photoActive: boolean; decorationActive: boolean;
  selectedPhoto: string | null; selectedDecoration: string | null;
  onSelectPhoto: (id: string) => void; onSelectDecoration: (id: string) => void;
  onCommitPhoto: (id: string, g: Geometry, page: number) => void;
  onCommitDecoration: (id: string, g: Geometry, page: number) => void;
  onRemovePhoto: (id: string) => void; onRemoveDecoration: (id: string) => void;
}) {
  const stationeryState = useStationery();
  const sorted = sortScrapbook(items.map((p) => p.photo), decorations.map((d) => d.decoration));
  return <div className={'photo-page photo-page--' + layer} style={{ left: slot * 100 / visible + '%', width: 100 / visible + '%' }}>
    {sorted.filter((v) => v.item.layer === layer).map((v) => {
      if (v.kind === 'photo') {
        const view = items.find((p) => p.photo.id === v.item.id);
        if (!view || view.page !== page) return null;
        const p = view.photo;
        return <TransformItem key={'p:' + p.id} id={p.id} page={page} kind="photo" layer={layer}
          geometry={{ x: view.x, y: view.y, width: p.width, height: p.height, rotation: p.rotation }}
          active={photoActive} selected={photoActive && selectedPhoto === p.id} locked={p.locked}
          label={p.caption || 'Photograph'} onSelect={onSelectPhoto} onCommit={onCommitPhoto} onRemove={onRemovePhoto}>
          <PhotoArtwork photo={p} store={store} selected={photoActive && selectedPhoto === p.id} />
        </TransformItem>;
      }
      const view = decorations.find((d) => d.decoration.id === v.item.id);
      if (!view || view.page !== page) return null;
      const d = view.decoration, asset = assetFor(d.assetId);
      const url = stationeryUrl(d.assetId);
      if (!asset || stationeryState !== 'ready' || !url) return null;
      return <TransformItem key={'d:' + d.id} id={d.id} page={page} kind="decoration" layer={layer}
        geometry={{ x: view.x, y: view.y, width: d.width, height: d.height, rotation: d.rotation }}
        active={decorationActive} selected={decorationActive && selectedDecoration === d.id} locked={d.locked}
        label={asset.label + ' sticker'} opacity={d.opacity} onSelect={onSelectDecoration}
        onCommit={onCommitDecoration} onRemove={onRemoveDecoration}>
        <img className="decoration-art" src={url} alt="" draggable={false} data-flip-x={d.flipX} data-flip-y={d.flipY}
          style={{ opacity: d.opacity, transform: 'scale(' + (d.flipX ? -1 : 1) + ', ' + (d.flipY ? -1 : 1) + ')' }} />
      </TransformItem>;
    })}
  </div>;
}
