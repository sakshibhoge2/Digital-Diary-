import type { JSONContent } from '@tiptap/core';
import type { EntryDocument } from '../writing/entry';
import { memoryLabel } from './memory.types';

export function localDate(date = new Date()) {
  return calendarKey(date.getFullYear(), date.getMonth() + 1, date.getDate());
}
export function dateParts(value: string): [number, number, number] | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return [y, m, d];
}
export function daysInMonth(year: number, month: number) {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}
export function localCalendarDate(y: number, m: number, d: number) {
  const date = new Date(0);
  date.setHours(12, 0, 0, 0);
  date.setFullYear(y, m - 1, d);
  return date;
}
export function calendarKey(y: number, m: number, d: number) {
  return String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}
export function monthCells(year: number, month: number, weekStart: 'monday' | 'sunday' = 'monday'): (number | null)[] {
  const offset = (localCalendarDate(year, month, 1).getDay() + (weekStart === 'monday' ? 6 : 0)) % 7;
  const cells: (number | null)[] = [...Array<null>(offset).fill(null),
    ...Array.from({ length: daysInMonth(year, month) }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return cells;
}
export function shiftMonth(year: number, month: number, delta: number): [number, number] {
  const n = Math.max(0, Math.min(9999 * 12 - 1, (year - 1) * 12 + month - 1 + delta));
  return [Math.floor(n / 12) + 1, n % 12 + 1];
}
export function entryText(node: JSONContent): string {
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  return (node.content || []).map(entryText).join(node.type === 'doc' ? '\n' : '');
}
export function onThisDay<T extends { document: EntryDocument | null }>(entries: T[], date: string): T[] {
  const parts = dateParts(date);
  return parts ? entries.filter((e) => {
    const p = e.document && dateParts(e.document.date);
    return !!p && p[0] < parts[0] && p[1] === parts[1] && p[2] === parts[2];
  }).sort((a, b) => (b.document?.date || '').localeCompare(a.document?.date || '')) : [];
}
export function normalizeSearch(s: string) {
  return s.normalize('NFKC').toLocaleLowerCase().replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966))
    .replace(/\s+/g, ' ').trim();
}
const translated: Record<string, string> = {
  happy: 'खुश आनंदी', content: 'संतुष्ट समाधानी', okay: 'ठीक बरा', 'a-bit-down': 'उदास खिन्न', sad: 'दुखी दुःखी',
  sunny: 'धूप उन्हाळा', cloudy: 'बादल ढगाळ', rainy: 'बारिश पाऊस', stormy: 'तूफान वादळ',
  windy: 'हवा वारा', snowy: 'बर्फ हिम', 'clear-night': 'साफ रात स्वच्छ रात्र',
  favourite: 'favourites favorite favorites starred पसंदीदा आवडते',
};
const dateSearchFormats = ['en-IN', 'hi-IN', 'mr-IN'].map((locale) => new Intl.DateTimeFormat(locale, { dateStyle: 'full' }));
export function memorySearchText(doc: EntryDocument) {
  const parts = dateParts(doc.date);
  const dates = parts ? dateSearchFormats.map((format) => format.format(localCalendarDate(...parts))) : [];
  const m = doc.memory;
  const tags = [m?.mood, m?.weather, ...(m?.favourite ? ['favourite'] : [])].filter((v): v is string => !!v);
  return normalizeSearch([doc.title, entryText(doc.content), doc.date, ...dates,
    ...(doc.photos?.items.map((p) => p.caption) || []), ...(m?.bookmarks?.map((b) => b.name) || []),
    ...tags.flatMap((t) => [t, memoryLabel(t), translated[t] || ''])].join(' '));
}
export function matchesMemorySearch(haystack: string, query: string) {
  return normalizeSearch(query).split(' ').filter(Boolean).every((term) => haystack.includes(term));
}
export function searchEntry(doc: EntryDocument, query: string) {
  return matchesMemorySearch(memorySearchText(doc), query);
}
