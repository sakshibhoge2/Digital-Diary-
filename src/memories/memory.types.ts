import type { PageAnchor } from '../drawing/drawing.types';

export const moods = ['happy', 'content', 'okay', 'a-bit-down', 'sad'] as const;
export const weather = ['sunny', 'cloudy', 'rainy', 'stormy', 'windy', 'snowy', 'clear-night'] as const;
export const ribbonColors = ['burgundy', 'dusty-rose', 'sage-green', 'midnight-blue', 'antique-gold', 'lavender'] as const;
export type Mood = typeof moods[number];
export type Weather = typeof weather[number];
export type RibbonColor = typeof ribbonColors[number];
export type Bookmark = { id: string; name: string; color: RibbonColor; anchor: PageAnchor };
export type MemoryMetadata = {
  version: 1; mood?: Mood; weather?: Weather; favourite?: boolean; bookmarks?: Bookmark[];
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export function validMemory(value: unknown): value is MemoryMetadata {
  if (!value || typeof value !== 'object') return false;
  const m = value as MemoryMetadata, ids = new Set<string>();
  const number = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;
  if (m.version !== 1 || (m.mood !== undefined && !moods.includes(m.mood)) ||
      (m.weather !== undefined && !weather.includes(m.weather)) ||
      (m.favourite !== undefined && typeof m.favourite !== 'boolean') ||
      (m.bookmarks !== undefined && (!Array.isArray(m.bookmarks) || m.bookmarks.length > 100))) return false;
  return !m.bookmarks || m.bookmarks.every((b) => {
    if (!b || typeof b.id !== 'string' || !uuid.test(b.id) || ids.has(b.id) ||
        typeof b.name !== 'string' || !b.name.trim() || b.name.length > 80 || /[\u0000-\u001f\u007f]/.test(b.name) ||
        !ribbonColors.includes(b.color)) return false;
    ids.add(b.id);
    const a = b.anchor;
    return !!a && Number.isSafeInteger(a.position) && number(a.position, 1, 10000000) &&
      Number.isSafeInteger(a.pageOffset) && number(a.pageOffset, -100000, 100000) &&
      Number.isSafeInteger(a.page) && number(a.page, 0, 100000) && number(a.x, -1000, 2000) && number(a.y, -1000, 2000) &&
      (a.kind === undefined || a.kind === 'page' || a.kind === 'text') &&
      (a.detached === undefined || typeof a.detached === 'boolean');
  });
}
export const memoryLabel = (value: string) => value.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
