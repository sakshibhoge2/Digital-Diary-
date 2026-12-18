import { attachmentService, type EncryptedPhoto } from '../services/attachmentService';
import { decryptPhoto, encryptPhoto, type PhotoContext } from './attachmentCrypto';
import { processPhoto } from './processPhoto';

type Row = EncryptedPhoto & PhotoContext;
const DB = 'dear-diary-encrypted-photo-outbox';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos', { keyPath: ['account', 'diary', 'entry', 'id'] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new Error('Encrypted photo recovery storage is unavailable.'));
  });
}
async function transact<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('photos', mode), request = fn(tx.objectStore('photos'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(new Error('Encrypted photo recovery storage is unavailable.'));
    });
  } finally { db.close(); }
}
// Only ciphertext and routing identifiers are durable. The same encrypted bytes
// are retried after interruption, making uploads idempotent.
export class PhotoStore {
  private controller = new AbortController();
  private cache = new Map<string, Promise<Blob>>();
  constructor(private key: CryptoKey, private context: PhotoContext) {}
  private id(id: string): IDBValidKey { return [this.context.account, this.context.diary, this.context.entry, id]; }
  private row(id: string) { return transact<Row | undefined>('readonly', (s) => s.get(this.id(id))); }
  async add(file: Blob) {
    const signal = this.controller.signal;
    const processed = await processPhoto(file, signal);
    signal.throwIfAborted();
    const id = crypto.randomUUID();
    try {
      const [photo, thumbnail] = await Promise.all([
        encryptPhoto(this.key, processed.photo, this.context, id, 'photo'),
        encryptPhoto(this.key, processed.thumbnail, this.context, id, 'thumbnail'),
      ]);
      signal.throwIfAborted();
      await transact('readwrite', (s) => s.put({ ...this.context, id, iv: photo.iv, data: photo.data,
        thumbnailIv: thumbnail.iv, thumbnail: thumbnail.data } satisfies Row));
      signal.throwIfAborted();
      return { id, reduced: processed.reduced, width: processed.width, height: processed.height };
    } finally { new Uint8Array(processed.photo).fill(0); new Uint8Array(processed.thumbnail).fill(0); }
  }
  async ensureUploaded(ids: string[]) {
    for (const id of new Set(ids)) {
      this.controller.signal.throwIfAborted();
      const row = await this.row(id);
      if (row) await attachmentService.upload(this.context.account, this.context.diary, this.context.entry, row, this.controller.signal);
    }
  }
  async confirmed(ids: string[]) {
    for (const id of new Set(ids)) {
      try { await transact('readwrite', (s) => s.delete(this.id(id))); } catch { /* Ciphertext remains safe to retry. */ }
    }
  }
  load(id: string, thumbnail: boolean): Promise<Blob> {
    const cacheKey = id + (thumbnail ? ':thumb' : ':full');
    let result = this.cache.get(cacheKey);
    if (!result) {
      result = (async () => {
        const row = await this.row(id).catch(() => undefined);
        this.controller.signal.throwIfAborted();
        const remote = row ? { iv: thumbnail ? row.thumbnailIv : row.iv, data: thumbnail ? row.thumbnail : row.data }
          : await attachmentService.get(this.context.diary, this.context.entry, id, thumbnail, this.controller.signal);
        const blob = await decryptPhoto(this.key, remote.data, remote.iv, this.context, id, thumbnail ? 'thumbnail' : 'photo');
        this.controller.signal.throwIfAborted(); return blob;
      })();
      this.cache.set(cacheKey, result);
      result.catch(() => { if (this.cache.get(cacheKey) === result) this.cache.delete(cacheKey); });
      // Bound decoded/plaintext cache lifetime and size.
      if (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value!);
    }
    return result;
  }
  dispose() { this.controller.abort(); this.cache.clear(); }
}
