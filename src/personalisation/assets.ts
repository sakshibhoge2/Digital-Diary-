import { ambiences, effects, type Personalisation } from './settings';
import { deskCatalog } from './deskCatalog';
import { diaryAssets } from '../assets/images/diaryAssets';

export const environmentFiles = deskCatalog.map((desk) => desk.file);
export const effectFiles = ['opening-diary.ogg', 'closing-diary.ogg', 'turning-paper.ogg', 'pencil-writing.ogg',
  'fountain-pen-writing.ogg', 'placing-stickers.ogg'] as const;
export const ambienceFiles = ['soft-rainfall.ogg', 'fireplace.ogg', 'coffee-shop.ogg', 'gentle-forest.ogg',
  'night-crickets.ogg', 'ocean-waves.ogg'] as const;
const images = import.meta.glob('../assets/environments/*.webp', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;
const previews = import.meta.glob('../assets/environments/previews/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const audioFiles = import.meta.glob('../assets/audio/*.ogg', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;
export function environmentLoader(name: Personalisation['environment']) {
  const desk = deskCatalog.find((entry) => entry.name === name);
  return desk && desk !== deskCatalog[0] ? images['../assets/environments/' + desk.file] : undefined;
}
export function environmentThumbnail(name: Personalisation['environment']) {
  const desk = deskCatalog.find((entry) => entry.name === name);
  return desk && previews['../assets/environments/previews/' + desk.preview];
}
export async function environmentUrl(name: Personalisation['environment'], thumbnail: boolean) {
  if (thumbnail) {
    const url = environmentThumbnail(name);
    if (!url) throw new Error('Desk preview unavailable.');
    return url;
  }
  if (name === deskCatalog[0].name) return diaryAssets.background;
  const load = environmentLoader(name);
  if (!load) throw new Error('Desk image unavailable.');
  return load();
}
export function audioLoader(name: typeof effects[number] | typeof ambiences[number]) {
  const i = (effects as readonly string[]).indexOf(name);
  const file = i >= 0 ? effectFiles[i] : ambienceFiles[(ambiences as readonly string[]).indexOf(name)];
  return audioFiles['../assets/audio/' + file];
}
