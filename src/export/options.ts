import { dateParts } from '../memories/calendar';
import type { EntrySummary } from './diaryBackup';

export type PdfOptions = {
  style: 'original' | 'elegant' | 'minimal'; size: 'A4' | 'A5'; duplex: boolean; binding: number;
  cover: boolean; ownership: boolean; signature: boolean; contents: boolean; numbers: boolean; dates: boolean;
  stamps: boolean; photos: boolean; drawings: boolean; decorations: boolean; bookmarks: boolean;
};
export const defaultPdfOptions: PdfOptions = {
  style: 'original', size: 'A4', duplex: false, binding: 12, cover: true, ownership: true, signature: true,
  contents: true, numbers: true, dates: true, stamps: true, photos: true, drawings: true, decorations: true, bookmarks: true,
};
export type ExportScope = 'all' | 'individual' | 'selected' | 'range' | 'month' | 'year' | 'favourites';
export function selectEntries(entries: EntrySummary[], scope: ExportScope, ids: Set<string>, from: string, to: string, period: string) {
  if (scope === 'all') return entries;
  if (scope === 'individual' || scope === 'selected') return entries.filter((e) => ids.has(e.id));
  if (scope === 'favourites') return entries.filter((e) => e.favourite);
  if (scope === 'range') return dateParts(from) && dateParts(to) && from <= to
    ? entries.filter((e) => !!dateParts(e.date) && e.date >= from && e.date <= to) : [];
  const pattern = scope === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}$/;
  return pattern.test(period) ? entries.filter((e) => !!dateParts(e.date) && e.date.startsWith(period + (scope === 'year' ? '-' : ''))) : [];
}
