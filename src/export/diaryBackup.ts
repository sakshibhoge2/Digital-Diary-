import { decryptMetadata, encryptMetadata } from '../bookshelf/diaryCrypto';
import { decryptPhoto, encryptPhoto } from '../photos/attachmentCrypto';
import { attachmentService } from '../services/attachmentService';
import { diaryService } from '../services/diaryService';
import { entryService } from '../services/entryService';
import { apiRequest, ApiError } from '../services/api';
import { openEntry, sealEntry, type EntryDocument } from '../writing/entry';
import { drafts } from '../writing/drafts';
import { personalisationStore } from '../personalisation/storage';
import type { DiaryMetadata } from '../bookshelf/covers';
import { utf8 } from '../crypto/encoding';
import { readBackup, type BackupRecord, type BackupSession } from './backupFormat';

export type EntrySummary = { id: string; title: string; date: string; favourite: boolean; excerpt?: string };
export type RestorePreview = { id: string; metadata: DiaryMetadata; entries: number; attachments: number };
const guard = (signal: AbortSignal) => signal.throwIfAborted();
async function requireClean(account: string, key: CryptoKey, diary: string, signal: AbortSignal) {
  guard(signal);
  try {
    if (await drafts.hasPending(account, diary) || await personalisationStore.get(key, account, diary)) {
      throw new Error('UNSAVED');
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'UNSAVED') {
      throw new Error('Resolve the local recovery drafts for this diary before exporting.');
    }
    throw new Error('Unable to check local recovery drafts. Export was stopped.');
  }
  guard(signal);
}
async function* rows(diary: string, signal: AbortSignal) {
  let cursor: string | null = null;
  const seen = new Set<string>();
  let count = 0;
  do {
    guard(signal);
    const page = await entryService.list(diary, cursor, signal);
    for (const row of page.entries) { if (++count > 2000) throw new Error('This export exceeds the 2,000 entry limit.'); yield row; }
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) throw new Error('Invalid entry pagination.');
    if (cursor) seen.add(cursor);
  } while (cursor);
}
export async function listExportEntries(key: CryptoKey, account: string, diary: string, signal: AbortSignal): Promise<EntrySummary[]> {
  await requireClean(account, key, diary, signal);
  const result: EntrySummary[] = [];
  for await (const row of rows(diary, signal)) {
    const doc = await openEntry(key, account, diary, row); guard(signal);
    let excerpt = '';
    for (const paragraph of doc.content.content ?? []) {
      for (const node of paragraph.content ?? []) {
        if (node.text) excerpt += node.text.slice(0, 200 - excerpt.length);
        else if (node.type === 'hardBreak') excerpt += ' ';
        if (excerpt.length >= 200) break;
      }
      if (excerpt.length >= 200) break;
      if (excerpt) excerpt += ' ';
    }
    result.push({ id: row.entryId, title: doc.title, date: doc.date, favourite: !!doc.memory?.favourite, excerpt: excerpt.trim() });
  }
  return result.sort((a, b) => b.date.localeCompare(a.date));
}
export async function* exportRecords(key: CryptoKey, account: string, diaries: string[], signal: AbortSignal): AsyncGenerator<BackupRecord> {
  if (!diaries.length || diaries.length > 100 || new Set(diaries).size !== diaries.length) throw new Error('Select between 1 and 100 diaries.');
  for (const diary of diaries) {
    await requireClean(account, key, diary, signal);
    const source = (await diaryService.get(diary, signal)).diary;
    const metadata = await decryptMetadata(key, account, source);
    guard(signal); yield { kind: 'diary', diary, metadata };
    const revisions = new Map<string, number>();
    for await (const row of rows(diary, signal)) {
      revisions.set(row.entryId, row.revision);
      const document = await openEntry(key, account, diary, row);
      guard(signal); yield { kind: 'entry', diary, entry: row.entryId, document };
      for (const attachment of new Set(document.photos?.items.map((p) => p.attachmentId) ?? [])) {
        for (const kind of ['photo', 'thumbnail'] as const) {
          const remote = await attachmentService.get(diary, row.entryId, attachment, kind === 'thumbnail', signal);
          const blob = await decryptPhoto(key, remote.data, remote.iv, { account, diary, entry: row.entryId }, attachment, kind);
          const bytes = await blob.arrayBuffer();
          try { guard(signal); yield { kind, diary, entry: row.entryId, attachment, mime: blob.type, bytes }; }
          finally { new Uint8Array(bytes).fill(0); }
        }
      }
    }
    // Detect edits made during the export and stop rather than producing a mixed backup.
    let count = 0;
    for await (const row of rows(diary, signal)) {
      if (revisions.get(row.entryId) !== row.revision) throw new Error('This diary changed during export. Please try again.');
      count++;
    }
    if (count !== revisions.size || (await diaryService.get(diary, signal)).diary.revision !== source.revision) {
      throw new Error('This diary changed during export. Please try again.');
    }
    await requireClean(account, key, diary, signal);
  }
}
export async function inspectBackup(blob: Blob, session: BackupSession, signal: AbortSignal, progress?: (n: number) => void) {
  const diaries: RestorePreview[] = [];
  for await (const record of readBackup(blob, session, signal, progress)) {
    if (record.kind === 'diary') diaries.push({ id: record.diary, metadata: record.metadata, entries: 0, attachments: 0 });
    else if (record.kind === 'entry') {
      const current = diaries.at(-1)!;
      current.entries++;
      current.attachments += new Set(record.document.photos?.items.map((p) => p.attachmentId) ?? []).size;
    } else new Uint8Array(record.bytes).fill(0);
  }
  if (!diaries.length) throw new Error('The backup contains no diaries.');
  return diaries;
}
async function digest(parts: string[]) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(JSON.stringify(parts))));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
async function freshId(parts: string[]) {
  const hex = (await digest(['DearDiary restore v1', ...parts])).slice(0, 32).split('');
  hex[12] = '4'; hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const s = hex.join('');
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
}
async function remapDocument(doc: EntryDocument, parts: string[]): Promise<EntryDocument> {
  const copy = structuredClone(doc);
  const map = (kind: string, id: string) => freshId([...parts, kind, id]);
  if (copy.photos) for (const photo of copy.photos.items) {
    photo.id = await map('photo', photo.id); photo.attachmentId = await map('attachment', photo.attachmentId);
  }
  if (copy.decorations) for (const item of copy.decorations.items) item.id = await map('decoration', item.id);
  if (copy.drawings) for (const stroke of copy.drawings.strokes) stroke.id = await map('stroke', stroke.id);
  if (copy.memory?.bookmarks) for (const bookmark of copy.memory.bookmarks) bookmark.id = await map('bookmark', bookmark.id);
  return copy;
}
async function mutateRestore<T>(path: string, account: string, body: unknown, signal: AbortSignal): Promise<T> {
  const { csrfToken } = await apiRequest<{ csrfToken: string }>('/auth/csrf', { signal });
  return apiRequest<T>(path, { method: 'POST', signal, headers: { 'Content-Type': 'application/json',
    'X-CSRF-Token': csrfToken, 'X-Expected-Account': account }, body: JSON.stringify(body) });
}
const equalBytes = async (a: Blob, b: ArrayBuffer) => {
  const x = new Uint8Array(await crypto.subtle.digest('SHA-256', await a.arrayBuffer()));
  const y = new Uint8Array(await crypto.subtle.digest('SHA-256', b));
  return x.every((v, i) => v === y[i]);
};
function pack(bytes: ArrayBuffer, mime: string) {
  const type = ({ 'image/webp': 1, 'image/png': 2, 'image/jpeg': 3 } as Record<string, number>)[mime];
  if (!type) throw new Error('Unsupported photograph.');
  const result = new Uint8Array(bytes.byteLength + 1); result[0] = type; result.set(new Uint8Array(bytes), 1);
  return result.buffer;
}
export async function restoreBackup(blob: Blob, session: BackupSession, preview: RestorePreview[], selected: Set<string>,
  key: CryptoKey, account: string, signal: AbortSignal, progress?: (n: number) => void) {
  let source = '', destination = '', complete = false;
  let pending: { sourceId: string; id: string; document: EntryDocument; exists: boolean } | undefined;
  let full: { id: string; bytes: ArrayBuffer; mime: string } | undefined;
  const clearFull = () => { if (full) new Uint8Array(full.bytes).fill(0); full = undefined; };
  const scope = () => [account, session.id, source];
  async function flush() {
    if (!pending) return;
    if (!pending.exists) {
      const cipher = await sealEntry(key, account, destination, pending.id, pending.document);
      const attachments = [...new Set(pending.document.photos?.items.map((p) => p.attachmentId) ?? [])];
      try { await entryService.create(account, destination, pending.id, cipher, signal, attachments, true); }
      catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'ENTRY_EXISTS') throw error;
        const row = (await entryService.get(destination, pending.id, signal, true)).entry;
        if (JSON.stringify(await openEntry(key, account, destination, row)) !== JSON.stringify(pending.document)) {
          throw new Error('A staged entry conflicts with this backup. Nothing was overwritten.');
        }
      }
    }
    pending = undefined;
  }
  async function finish() {
    await flush();
    if (destination && !complete) await mutateRestore('/restores/' + destination + '/complete', account, {}, signal);
    destination = ''; complete = false;
  }
  try {
    for await (const record of readBackup(blob, session, signal, progress)) {
      guard(signal);
      if (record.kind === 'diary') {
        await finish(); source = record.diary;
        if (!selected.has(source)) continue;
        const info = preview.find((d) => d.id === source);
        if (!info) throw new Error('Invalid restore preview.');
        const restoreId = await digest(['DearDiary backup v1', session.id, source]);
        const newDiary = await freshId([account, restoreId]);
        const metadata = await encryptMetadata(key, account, newDiary, record.metadata);
        const result = await mutateRestore<{ diaryId: string; state: 'staging' | 'complete' }>('/restores', account,
          { restoreId, ...metadata, entryCount: info.entries, attachmentCount: info.attachments }, signal);
        if (result.diaryId !== newDiary) throw new Error('Invalid restore destination.');
        destination = result.diaryId; complete = result.state === 'complete';
      } else if (!destination || complete) {
        if ('bytes' in record) new Uint8Array(record.bytes).fill(0);
      } else if (record.kind === 'entry') {
        await flush();
        const parts = [...scope(), record.entry];
        const entryId = await freshId(['DearDiary restore v1', ...parts, 'entry']);
        const document = await remapDocument(record.document, parts);
        let exists = false;
        try {
          const row = (await entryService.get(destination, entryId, signal, true)).entry;
          if (JSON.stringify(await openEntry(key, account, destination, row)) !== JSON.stringify(document)) {
            throw new Error('A staged entry conflicts with this backup. Nothing was overwritten.');
          }
          exists = true;
        } catch (error) { if (!(error instanceof ApiError) || error.code !== 'ENTRY_NOT_FOUND') throw error; }
        pending = { sourceId: record.entry, id: entryId, document, exists };
      } else {
        if (!pending || pending.sourceId !== record.entry) throw new Error('Invalid attachment relationship.');
        const id = await freshId([...scope(), record.entry, 'attachment', record.attachment]);
        if (record.kind === 'photo') { clearFull(); full = { id, bytes: record.bytes, mime: record.mime }; continue; }
        if (!full || full.id !== id) throw new Error('Missing photograph.');
        let remote = false;
        try {
          const context = { account, diary: destination, entry: pending.id };
          for (const thumb of [false, true]) {
            const row = await attachmentService.get(destination, pending.id, id, thumb, signal, true);
            const plain = await decryptPhoto(key, row.data, row.iv, context, id, thumb ? 'thumbnail' : 'photo');
            if (!await equalBytes(plain, thumb ? record.bytes : full.bytes)) throw new Error('A staged photograph conflicts with this backup.');
          }
          remote = true;
        } catch (error) { if (!(error instanceof ApiError) || error.code !== 'ATTACHMENT_NOT_FOUND') throw error; }
        if (!remote) {
          const context = { account, diary: destination, entry: pending.id };
          const a = pack(full.bytes, full.mime), b = pack(record.bytes, record.mime);
          try {
            const photo = await encryptPhoto(key, a, context, id, 'photo');
            const thumb = await encryptPhoto(key, b, context, id, 'thumbnail');
            await attachmentService.upload(account, destination, pending.id, { id, iv: photo.iv, data: photo.data,
              thumbnailIv: thumb.iv, thumbnail: thumb.data }, signal, true);
          } finally { new Uint8Array(a).fill(0); new Uint8Array(b).fill(0); }
        }
        clearFull(); new Uint8Array(record.bytes).fill(0);
      }
    }
    await finish();
  } finally { clearFull(); }
}
