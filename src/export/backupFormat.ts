import { KDF_V1, validateKdf } from '../crypto/crypto.types';
import { derivePassphraseKey } from '../crypto/keyDerivation';
import { fromBase64Url, randomBytes, textDecoder, toBase64Url, utf8 } from '../crypto/encoding';
import { validMetadata, type DiaryMetadata } from '../bookshelf/covers';
import { validEntry, type EntryDocument } from '../writing/entry';
import { imageHeader } from '../photos/imageProcessing';

const MAGIC = utf8.encode('DEARDIARY\0');
export const BACKUP_LIMIT = 256 * 1024 * 1024;
const FRAME_LIMIT = 4 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function fail(): never { throw new Error('The backup is invalid, damaged, or exceeds the supported limits.'); }
const check = (signal: AbortSignal) => signal.throwIfAborted();
const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const numberAt = (b: ArrayBuffer) => new DataView(b).getUint32(0);
const keys = (v: object, allowed: string[]) => Object.keys(v).every((k) => allowed.includes(k));
const id = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const sha = async (b: ArrayBuffer) => toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', b)));
const abortError = () => new DOMException('Cancelled', 'AbortError');
export type BackupRecord =
  | { kind: 'diary'; diary: string; metadata: DiaryMetadata }
  | { kind: 'entry'; diary: string; entry: string; document: EntryDocument }
  | { kind: 'photo' | 'thumbnail'; diary: string; entry: string; attachment: string; mime: string; bytes: ArrayBuffer };
export type BackupSession = { header: Uint8Array<ArrayBuffer>; key: CryptoKey; prefix: Uint8Array<ArrayBuffer>; id: string };
type Header = { version: 1; kdf: 'argon2id'; parameters: typeof KDF_V1; salt: string; prefix: string; id: string };
type Progress = (bytes: number) => void;

function validateJson(value: unknown, depth = 0, budget = { n: 0 }): void {
  if (++budget.n > 250000 || depth > 16) fail();
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) fail(); return; }
  if (Array.isArray(value)) { for (const item of value) validateJson(item, depth + 1, budget); return; }
  if (!value || typeof value !== 'object') fail();
  for (const [k, v] of Object.entries(value as object)) {
    if (['__proto__', 'constructor', 'prototype'].includes(k)) fail();
    validateJson(v, depth + 1, budget);
  }
}
function shape(value: unknown, allowed: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !keys(value, allowed)) fail();
}
function strictMetadata(metadata: DiaryMetadata) {
  shape(metadata, ['title', 'cover', 'personalisation']);
  const p = metadata.personalisation;
  if (!p) return;
  shape(p, ['version', 'cover', 'ownership', 'signature', 'paper', 'handwriting', 'environment', 'sound', 'ribbon']);
  shape(p.cover, ['owner', 'initials', 'subtitle', 'embossing', 'position']);
  shape(p.ownership, ['enabled', 'owner', 'signature', 'quotation', 'date', 'botanical', 'photo', 'quote', 'startDate', 'image']);
  shape(p.signature, ['version', 'colour', 'width', 'strokes']);
  shape(p.paper, ['theme', 'layout', 'lineColour', 'spacing', 'opacity', 'margin', 'marginLine', 'numbering']);
  shape(p.handwriting, ['font', 'size', 'ink', 'letterSpacing', 'lineHeight', 'paragraphSpacing', 'alignment']);
  shape(p.sound, ['effects', 'effectsVolume', 'writing', 'ambient', 'ambientVolume', 'ambience', 'mutedEffects',
    'effectVolumes', 'ambienceVolumes', 'mutedAmbiences']);
  shape(p.ribbon, ['colour', 'length', 'charm', 'initials']);
  if (p.ownership.image) {
    const [prefix, encoded] = p.ownership.image.split(',');
    try {
      const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
      const image = imageHeader(bytes);
      if (!prefix.startsWith('data:' + image.type + ';') || Math.max(image.width, image.height) > 512) fail();
    } catch { fail(); }
  }
}
function strictEntry(d: EntryDocument) {
  shape(d, ['version', 'title', 'date', 'paper', 'content', 'preferences', 'drawings', 'photos', 'decorations', 'memory', 'paperOverride']);
  shape(d.preferences, ['font', 'size', 'ink']);
  const anchor = (a: object) => shape(a, ['position', 'pageOffset', 'page', 'x', 'y', 'kind', 'detached']);
  if (d.drawings) {
    shape(d.drawings, ['version', 'strokes']);
    for (const s of d.drawings.strokes) { shape(s, ['id', 'anchor', 'tool', 'color', 'width', 'opacity', 'seed', 'points', 'textRange']);
      anchor(s.anchor); if (s.textRange) shape(s.textRange, ['end', 'offset']); }
  }
  if (d.photos) {
    shape(d.photos, ['version', 'items']);
    for (const p of d.photos.items) { shape(p, ['id', 'attachmentId', 'anchor', 'x', 'y', 'width', 'height', 'filename',
      'rotation', 'crop', 'frame', 'filter', 'brightness', 'contrast', 'saturation', 'intensity', 'caption', 'font', 'ink',
      'fontSize', 'layer', 'locked', 'order']); anchor(p.anchor); }
  }
  if (d.decorations) {
    shape(d.decorations, ['version', 'items']);
    for (const p of d.decorations.items) { shape(p, ['id', 'assetId', 'anchor', 'x', 'y', 'width', 'height', 'rotation',
      'layer', 'locked', 'flipX', 'flipY', 'opacity', 'order']); anchor(p.anchor); }
  }
  if (d.memory) {
    shape(d.memory, ['version', 'mood', 'weather', 'favourite', 'bookmarks']);
    for (const b of d.memory.bookmarks ?? []) { shape(b, ['id', 'name', 'color', 'anchor']); anchor(b.anchor); }
  }
  const node = (n: EntryDocument['content']) => {
    shape(n, ['type', 'text', 'attrs', 'marks', 'content']);
    if (n.attrs) {
      if (n.type === 'signature') { shape(n.attrs, ['signature']); shape(n.attrs.signature, ['version', 'colour', 'width', 'strokes']); }
      else shape(n.attrs, ['textAlign']);
    }
    for (const mark of n.marks ?? []) {
      shape(mark, ['type', 'attrs']);
      if (mark.attrs) shape(mark.attrs, ['fontFamily', 'fontSize', 'color']);
    }
    n.content?.forEach(node);
  };
  node(d.content);
}
function imageMagic(bytes: ArrayBuffer, mime: string) {
  const b = new Uint8Array(bytes);
  return mime === 'image/jpeg' ? b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255
    : mime === 'image/png' ? b.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => b[i] === n)
    : mime === 'image/webp' && b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...b.slice(8, 12)) === 'WEBP';
}
function nonce(prefix: Uint8Array<ArrayBuffer>, index: number) {
  const iv = new Uint8Array(12); iv.set(prefix); new DataView(iv.buffer).setUint32(8, index); return iv;
}
function aad(header: Uint8Array<ArrayBuffer>, index: number) {
  const data = new Uint8Array(header.length + 4); data.set(header); data.set(u32(index), header.length); return data;
}
function validateRecord(record: BackupRecord) {
  if (!id(record.diary)) fail();
  if (record.kind === 'diary') {
    if (!validMetadata(record.metadata) || utf8.encode(JSON.stringify(record.metadata)).length > 384 * 1024 - 16) fail();
    strictMetadata(record.metadata); return;
  }
  if (!id(record.entry)) fail();
  if (record.kind === 'entry') {
    if (!validEntry(record.document) || utf8.encode(JSON.stringify(record.document)).length > 512 * 1024 - 16 ||
      !keys(record.document, ['version', 'title', 'date', 'paper', 'content', 'preferences',
      'drawings', 'photos', 'decorations', 'memory', 'paperOverride'])) fail();
    strictEntry(record.document);
    const node = (n: NonNullable<EntryDocument['content']>) => {
      if (!keys(n, ['type', 'text', 'attrs', 'marks', 'content'])) fail();
      for (const m of n.marks ?? []) if (!keys(m, ['type', 'attrs'])) fail();
      n.content?.forEach(node);
    };
    node(record.document.content);
    return;
  }
  if (!id(record.attachment) || record.bytes.byteLength + 1 > (record.kind === 'photo' ? 3 * 1024 * 1024 : 128 * 1024) ||
    !imageMagic(record.bytes, record.mime)) fail();
  try {
    const image = imageHeader(new Uint8Array(record.bytes));
    if (image.type !== record.mime || Math.max(image.width, image.height) > (record.kind === 'photo' ? 1920 : 256)) fail();
  } catch { fail(); }
}
// Each encrypted frame is independently authenticated against the full header and its ordinal.
// The final authenticated frame commits to all record counts, and must be followed by EOF.
export async function createBackup(records: AsyncIterable<BackupRecord>, passphrase: string, signal: AbortSignal, progress?: Progress) {
  if (Array.from(passphrase).length < 15) throw new Error('Use a separate backup passphrase of at least 15 characters.');
  check(signal);
  const salt = randomBytes(16), prefix = randomBytes(8), backupId = crypto.randomUUID();
  const h: Header = { version: 1, kdf: 'argon2id', parameters: KDF_V1, salt: toBase64Url(salt), prefix: toBase64Url(prefix), id: backupId };
  const json = utf8.encode(JSON.stringify(h));
  const header = new Uint8Array(MAGIC.length + 4 + json.length);
  header.set(MAGIC); header.set(u32(json.length), MAGIC.length); header.set(json, MAGIC.length + 4);
  const key = await derivePassphraseKey(passphrase, salt, KDF_V1, signal);
  const parts: BlobPart[] = [header];
  let index = 0, size = header.length;
  const write = async (meta: object, bytes?: ArrayBuffer) => {
    check(signal);
    const encoded = utf8.encode(JSON.stringify(meta));
    const plain = new Uint8Array(4 + encoded.length + (bytes?.byteLength ?? 0));
    if (plain.length > FRAME_LIMIT || index > 45000) fail();
    plain.set(u32(encoded.length)); plain.set(encoded, 4);
    if (bytes) plain.set(new Uint8Array(bytes), 4 + encoded.length);
    try {
      const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(prefix, index), additionalData: aad(header, index) }, key, plain);
      check(signal); size += 4 + encrypted.byteLength;
      if (size > BACKUP_LIMIT) fail();
      parts.push(u32(encrypted.byteLength), encrypted); index++; progress?.(size);
    } finally { plain.fill(0); }
  };
  for await (const record of records) {
    validateJson(record.kind === 'diary' ? record.metadata : record.kind === 'entry' ? record.document : null);
    validateRecord(record);
    if (record.kind === 'photo' || record.kind === 'thumbnail') {
      const { bytes, ...meta } = record;
      await write({ ...meta, hash: await sha(bytes) }, bytes);
    } else await write(record);
  }
  await write({ kind: 'end', count: index });
  return new Blob(parts, { type: 'application/octet-stream' });
}

export async function openBackup(blob: Blob, passphrase: string, signal: AbortSignal): Promise<BackupSession> {
  check(signal);
  if (blob.size < MAGIC.length + 4 || blob.size > BACKUP_LIMIT) fail();
  const start = new Uint8Array(await blob.slice(0, MAGIC.length + 4).arrayBuffer());
  if (!MAGIC.every((v, i) => start[i] === v)) fail();
  const length = numberAt(start.buffer.slice(MAGIC.length) as ArrayBuffer);
  if (length < 32 || length > 1024 || MAGIC.length + 4 + length > blob.size) fail();
  const header = new Uint8Array(await blob.slice(0, MAGIC.length + 4 + length).arrayBuffer());
  let h: Header;
  try { h = JSON.parse(textDecoder.decode(header.slice(MAGIC.length + 4))) as Header; } catch { return fail(); }
  if (!h || !keys(h, ['version', 'kdf', 'parameters', 'salt', 'prefix', 'id']) || h.version !== 1 ||
    h.kdf !== 'argon2id' || !id(h.id)) fail();
  const salt = fromBase64Url(h.salt, 16), prefix = fromBase64Url(h.prefix, 8);
  validateKdf(h.parameters);
  const key = await derivePassphraseKey(passphrase, salt, h.parameters, signal);
  return { header, prefix, key, id: h.id };
}

export async function* readBackup(blob: Blob, session: BackupSession, signal: AbortSignal, progress?: Progress): AsyncGenerator<BackupRecord> {
  let offset = session.header.length, index = 0, diary = '', entry = '';
  let diaries = 0, entries = 0, photos = 0;
  const seenDiaries = new Set<string>(), seenEntries = new Set<string>();
  let expected: { id: string; kind: 'photo' | 'thumbnail' }[] = [];
  while (offset < blob.size) {
    check(signal);
    if (index > 45000 || offset + 4 > blob.size) fail();
    const length = numberAt(await blob.slice(offset, offset + 4).arrayBuffer()); offset += 4;
    if (length < 20 || length > FRAME_LIMIT + 16 || offset + length > blob.size) fail();
    const cipher = await blob.slice(offset, offset + length).arrayBuffer(); offset += length;
    let plain: Uint8Array<ArrayBuffer>;
    try {
      plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(session.prefix, index),
        additionalData: aad(session.header, index) }, session.key, cipher));
    } catch { throw new Error('The passphrase is incorrect or the backup has been altered.'); }
    try {
      if (plain.length < 4) fail();
      const metaLength = new DataView(plain.buffer).getUint32(0);
      if (metaLength < 2 || metaLength > plain.length - 4) fail();
      let meta: Record<string, unknown>;
      try { meta = JSON.parse(textDecoder.decode(plain.subarray(4, 4 + metaLength))) as Record<string, unknown>; } catch { return fail(); }
      validateJson(meta);
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) fail();
      const data = plain.slice(4 + metaLength);
      if (meta.kind === 'end') {
        if (!keys(meta, ['kind', 'count']) || meta.count !== index || expected.length || data.length || offset !== blob.size) fail();
        progress?.(offset); return;
      }
      let record: BackupRecord;
      if (meta.kind === 'diary') {
        if (expected.length || data.length || !keys(meta, ['kind', 'diary', 'metadata']) || !id(meta.diary) ||
          seenDiaries.has(meta.diary) || ++diaries > 100 || !validMetadata(meta.metadata)) fail();
        diary = meta.diary; entry = ''; seenDiaries.add(diary); seenEntries.clear();
        record = { kind: 'diary', diary, metadata: meta.metadata as DiaryMetadata };
      } else if (meta.kind === 'entry') {
        if (!diary || expected.length || data.length || !keys(meta, ['kind', 'diary', 'entry', 'document']) ||
          meta.diary !== diary || !id(meta.entry) || seenEntries.has(meta.entry) || ++entries > 2000 || !validEntry(meta.document)) fail();
        entry = meta.entry; seenEntries.add(entry);
        record = { kind: 'entry', diary, entry, document: meta.document as EntryDocument };
        expected = [...new Set(record.document.photos?.items.map((p) => p.attachmentId) ?? [])]
          .flatMap((attachment) => [{ id: attachment, kind: 'photo' as const }, { id: attachment, kind: 'thumbnail' as const }]);
      } else if (meta.kind === 'photo' || meta.kind === 'thumbnail') {
        const next = expected.shift();
        if (!next || next.kind !== meta.kind || next.id !== meta.attachment || meta.diary !== diary || meta.entry !== entry ||
          !keys(meta, ['kind', 'diary', 'entry', 'attachment', 'mime', 'hash']) || typeof meta.mime !== 'string' ||
          typeof meta.hash !== 'string' || await sha(data.buffer) !== meta.hash || ++photos > 40000) fail();
        record = { kind: meta.kind, diary, entry, attachment: next.id, mime: meta.mime, bytes: data.buffer };
      } else return fail();
      validateRecord(record);
      check(signal); progress?.(offset); yield record;
    } finally { plain.fill(0); }
    index++;
  }
  if (signal.aborted) throw abortError();
  fail();
}
