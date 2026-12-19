import type { JSONContent } from '@tiptap/core';
import { decryptText, encryptText } from '../crypto/encryption';
import type { Ciphertext } from '../crypto/crypto.types';
import type { DrawingDocument } from '../drawing/drawing.types';
import { validDrawings } from '../drawing/validation';
import { validPhotos, type PhotoDocument } from '../photos/photo.types';
import { validDecorations, type DecorationDocument } from '../studio/decoration.types';
import { validMemory, type MemoryMetadata } from '../memories/memory.types';
import { dateParts, localCalendarDate, localDate } from '../memories/calendar';
import { validSignature, type Personalisation } from '../personalisation/settings';
import { fonts, sizes, type WritingFont } from './typography';
export { fonts, sizes, type WritingFont } from './typography';
export { localDate } from '../memories/calendar';

export const inks = [
  ['Royal blue', '#182B52'], ['Black', '#202020'], ['Burgundy', '#832D3B'],
  ['Forest green', '#304D36'], ['Vintage brown', '#653C25'], ['Purple', '#64427A'],
] as const;
export type PaperStyle = 'ruled' | 'blank' | 'dotted';
export type EntryDocument = {
  version: 1; title: string; date: string; paper: PaperStyle; content: JSONContent;
  preferences: { font: WritingFont; size: number; ink: string };
  drawings?: DrawingDocument;
  photos?: PhotoDocument;
  decorations?: DecorationDocument;
  memory?: MemoryMetadata;
  paperOverride?: boolean;
};
export type EncryptedEntry = {
  entryId: string; encryptedPayload: string; iv: string; encryptionVersion: 1; revision: number;
};
export const emptyContent: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };
export function newEntry(date = localDate(), settings?: Personalisation): EntryDocument {
  const h = settings?.handwriting;
  const layout = settings?.paper.layout.toLowerCase();
  return { version: 1, title: '', date, paper: 'ruled', content: structuredClone(emptyContent),
    ...(layout === 'blank' || layout === 'dotted' ? { paper: layout } : {}),
    preferences: h ? { font: h.font, size: h.size, ink: h.ink } : { font: 'Caveat', size: 24, ink: '#182B52' } };
}
export function displayDate(value: string, format: 'long' | 'day-first' | 'month-first' | 'iso' = 'long', language?: string) {
  const parts = dateParts(value);
  if (!parts) return 'Date unknown';
  if (format === 'iso') return value;
  if (format === 'day-first' || format === 'month-first') {
    const [y, m, d] = value.split('-');
    return (format === 'day-first' ? [d, m, y] : [m, d, y]).join('/');
  }
  return new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    .format(localCalendarDate(...parts));
}
export function hasWriting(doc: EntryDocument): boolean {
  const hasText = (n: JSONContent): boolean => n.type === 'signature' || !!n.text?.trim() || !!n.content?.some(hasText);
  return !!doc.title.trim() || hasText(doc.content) || !!doc.drawings?.strokes.length || !!doc.photos?.items.length ||
    !!doc.decorations?.items.length || !!doc.memory?.mood || !!doc.memory?.weather || !!doc.memory?.favourite ||
    !!doc.memory?.bookmarks?.length;
}
// Accept only the small schema used by the editor. No HTML, URLs or arbitrary styles.
export function validEntry(value: unknown): value is EntryDocument {
  if (!value || typeof value !== 'object') return false;
  const d = value as EntryDocument;
  if (d.version !== 1 || typeof d.title !== 'string' || d.title.length > 240 ||
      typeof d.date !== 'string' || (d.date !== '' && !dateParts(d.date)) ||
      !['ruled', 'blank', 'dotted'].includes(d.paper) || !d.preferences ||
      !fonts.includes(d.preferences.font) || !(sizes as readonly number[]).includes(d.preferences.size) ||
      !/^#[0-9a-f]{6}$/i.test(d.preferences.ink) || (d.drawings !== undefined && !validDrawings(d.drawings)) ||
      (d.photos !== undefined && !validPhotos(d.photos)) ||
      (d.decorations !== undefined && !validDecorations(d.decorations)) ||
      (d.memory !== undefined && !validMemory(d.memory)) ||
      (d.paperOverride !== undefined && typeof d.paperOverride !== 'boolean')) return false;
  let count = 0;
  const node = (n: JSONContent, depth: number): boolean => {
    if (!n || typeof n !== 'object' || depth > 4 || ++count > 100000) return false;
    if (!['doc', 'paragraph', 'text', 'hardBreak', 'signature'].includes(n.type || '')) return false;
    if (n.content !== undefined && !Array.isArray(n.content)) return false;
    if (n.type === 'doc' && (depth !== 0 || !Array.isArray(n.content) || !n.content.length || n.content.some((c) => c?.type !== 'paragraph'))) return false;
    if (n.type === 'paragraph' && (depth !== 1 || n.content?.some((c) => !['text', 'hardBreak', 'signature'].includes(c?.type || '')))) return false;
    if (n.type === 'signature') return depth === 2 && !n.content && !n.marks?.length &&
      !!n.attrs && Object.keys(n.attrs).length === 1 && validSignature(n.attrs.signature);
    if (['text', 'hardBreak'].includes(n.type || '') && (depth !== 2 || n.content)) return false;
    if (n.type !== 'paragraph' && n.attrs && Object.keys(n.attrs).length) return false;
    if (n.type !== 'text' && n.marks?.length) return false;
    if (n.type === 'text' && typeof n.text !== 'string') return false;
    if (n.attrs && Object.entries(n.attrs).some(([k, v]) => k !== 'textAlign' || ![null, 'left', 'center', 'right'].includes(v))) return false;
    if (n.marks && (!Array.isArray(n.marks) || n.marks.some((m) => {
      if (!m || typeof m !== 'object') return true;
      if (['bold', 'italic', 'underline', 'strike'].includes(m.type)) return !!m.attrs && Object.keys(m.attrs).length > 0;
      if (m.type === 'highlight') return !!m.attrs && Object.entries(m.attrs).some(([k, v]) => k !== 'color' || (v !== null && !/^#[0-9a-f]{6}$/i.test(String(v))));
      if (m.type !== 'textStyle' || !m.attrs) return true;
      return Object.entries(m.attrs).some(([k, v]) => v !== null && (
        k === 'fontFamily' ? !fonts.includes(v as WritingFont) :
        k === 'fontSize' ? !sizes.some((s) => String(s) + 'px' === v) :
        k === 'color' ? !/^#[0-9a-f]{6}$/i.test(String(v)) : true));
    }))) return false;
    return !n.content || (Array.isArray(n.content) && n.content.every((child) => node(child, depth + 1)));
  };
  return d.content?.type === 'doc' && node(d.content, 0);
}
export async function sealEntry(key: CryptoKey, account: string, diary: string, entry: string,
  value: unknown, purpose: 'diary-entry' | 'entry-draft' = 'diary-entry'): Promise<Ciphertext> {
  return encryptText(key, JSON.stringify(value), account, diary + ':' + entry, purpose);
}
export async function openEntry(key: CryptoKey, account: string, diary: string, row: EncryptedEntry): Promise<EntryDocument> {
  const text = await decryptText(key, { version: row.encryptionVersion, iv: row.iv, ciphertext: row.encryptedPayload },
    account, diary + ':' + row.entryId, 'diary-entry');
  const parsed: unknown = JSON.parse(text);
  // An absent historical date remains unknown throughout editing and saving.
  const value: unknown = parsed && typeof parsed === 'object' && (!('date' in parsed) || parsed.date === null)
    ? { ...parsed, date: '' } : parsed;
  if (!validEntry(value)) throw new Error('Unreadable entry.');
  return value;
}
