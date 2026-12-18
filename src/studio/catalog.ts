import manifest from '../assets/decorations/manifest.json';
import { useSyncExternalStore } from 'react';

const files = import.meta.glob<string>('../assets/decorations/**/*.png', {
  eager: true, query: '?url', import: 'default',
});
export type DecorationAsset = {
  id: string; category: string; label: string; path: string; width: number; height: number; url: string;
};
export const catalog: DecorationAsset[] = manifest.map((item) => {
  const url = files['../assets/decorations/' + item.path];
  if (!url) throw new Error('Missing stationery asset: ' + item.id);
  return { ...item, url };
});
const byId = new Map(catalog.map((item) => [item.id, item]));
if (byId.size !== catalog.length) throw new Error('Duplicate stationery ID.');
export const collections = [...new Set(catalog.map((item) => item.category))];
export const assetFor = (id: string) => byId.get(id);
export const titleCase = (s: string) => s.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// The editor downloads the complete public catalog before displaying any piece.
// Blob URLs keep subsequent selections from causing observable network requests.
type LoadState = 'idle' | 'loading' | 'ready' | 'failed';
let loadState: LoadState = 'idle';
let localUrls = new Map<string, string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const snapshot = () => loadState;
function notify(state: LoadState) { loadState = state; listeners.forEach((listener) => listener()); }
export function useStationery() { return useSyncExternalStore(subscribe, snapshot, snapshot); }
export const stationeryUrl = (id: string) => localUrls.get(id);
export function preloadStationery() {
  if (loadState === 'loading' || loadState === 'ready' || typeof fetch === 'undefined') return;
  notify('loading');
  void Promise.all(catalog.map(async (item) => {
    const response = await fetch(item.url, { cache: 'force-cache', credentials: 'same-origin' });
    if (!response.ok) throw new Error('Stationery unavailable.');
    return [item.id, await response.blob()] as const;
  })).then((blobs) => {
    localUrls = new Map(blobs.map(([id, blob]) => [id, URL.createObjectURL(blob)]));
    notify('ready');
  }).catch(() => notify('failed'));
}
