import { decryptText, encryptText } from '../crypto/encryption';
import { validEntry, type EntryDocument } from './entry';

type Draft = { account: string; diary: string; entry: string; draft: string; iv: string; ciphertext: string; version: 1 };
export type RecoveredDraft = { draft: string; entry: string; revision: number; updatedAt: number; document: EntryDocument };
const DB = 'dear-diary-encrypted-drafts';
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('drafts', { keyPath: ['account', 'diary', 'entry', 'draft'] });
      store.createIndex('scope', ['account', 'diary']);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Local recovery storage is unavailable.'));
    request.onblocked = () => reject(new Error('Local recovery storage is unavailable.'));
  });
}
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('drafts', mode);
      const request = run(tx.objectStore('drafts'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(new Error('Local recovery storage is unavailable.'));
    });
  } finally { db.close(); }
}
export const drafts = {
  async hasPending(account: string, diary: string): Promise<boolean> {
    return (await transaction<number>('readonly', (s) => s.index('scope').count([account, diary]))) > 0;
  },
  async put(key: CryptoKey, account: string, diary: string, entry: string, draft: string, revision: number, document: EntryDocument) {
    const c = await encryptText(key, JSON.stringify({ revision, updatedAt: Date.now(), document }), account, diary + ':' + entry + ':' + draft, 'entry-draft');
    const row: Draft = { account, diary, entry, draft, iv: c.iv, ciphertext: c.ciphertext, version: 1 };
    await transaction('readwrite', (s) => s.put(row));
  },
  async remove(account: string, diary: string, entry: string, draft: string) {
    await transaction('readwrite', (s) => s.delete([account, diary, entry, draft]));
  },
  async list(key: CryptoKey, account: string, diary: string): Promise<RecoveredDraft[]> {
    const rows = await transaction<Draft[]>('readonly', (s) => s.index('scope').getAll([account, diary]));
    const result: RecoveredDraft[] = [];
    for (const row of rows) {
      try {
        const text = await decryptText(key, row, account, diary + ':' + row.entry + ':' + row.draft, 'entry-draft');
        const value = JSON.parse(text) as { revision: number; updatedAt?: number; document: unknown };
        if (Number.isSafeInteger(value.revision) && value.revision >= 0 && validEntry(value.document)) {
          result.push({ draft: row.draft, entry: row.entry, revision: value.revision,
            updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt! : 0, document: value.document });
        }
      } catch { /* Never replace an unreadable draft. */ }
    }
    return result.sort((a, b) => b.updatedAt - a.updatedAt);
  },
};
