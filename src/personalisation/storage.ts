import { decryptText, encryptText } from '../crypto/encryption';
import { validMetadata, type DiaryMetadata } from '../bookshelf/covers';
import type { EncryptedDiary } from '../services/diaryService';

type Draft = { account: string; diary: string; token: string; iv: string; ciphertext: string; version: 1 };
type Cache = { account: string; diary: string; envelope: EncryptedDiary };
export type PersonalisationDraft = { revision: number; metadata: DiaryMetadata; token?: string };
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('dear-diary-personalisation', 1);
    request.onupgradeneeded = () => {
      for (const name of ['drafts', 'cache']) {
        const store = request.result.createObjectStore(name, { keyPath: ['account', 'diary'] });
        store.createIndex('account', 'account');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => reject(new Error('Local storage is unavailable.'));
  });
}
async function transact<T>(store: 'drafts' | 'cache', mode: IDBTransactionMode,
  action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode), request = action(tx.objectStore(store));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(new Error('Local storage is unavailable.'));
    });
  } finally { db.close(); }
}
export const personalisationStore = {
  async put(key: CryptoKey, account: string, diary: string, value: PersonalisationDraft) {
    if (!validMetadata(value.metadata)) throw new Error('Invalid personalisation.');
    const c = await encryptText(key, JSON.stringify(value), account, diary, 'personalisation-draft');
    const token = crypto.randomUUID();
    await transact('drafts', 'readwrite', (s) => s.put({ account, diary, token, ...c }));
    return token;
  },
  async get(key: CryptoKey, account: string, diary: string): Promise<PersonalisationDraft | null> {
    const row = await transact<Draft | undefined>('drafts', 'readonly', (s) => s.get([account, diary]));
    if (!row) return null;
    const value = JSON.parse(await decryptText(key, row, account, diary, 'personalisation-draft')) as PersonalisationDraft;
    if (!Number.isSafeInteger(value.revision) || value.revision < 1 || !validMetadata(value.metadata)) throw new Error('Unreadable recovery draft.');
    return { ...value, token: row.token };
  },
  remove: (account: string, diary: string, token?: string) => transact('drafts', 'readwrite', (s) => {
    const request = s.get([account, diary]) as IDBRequest<Draft | undefined>;
    request.onsuccess = () => { if (request.result && (!token || request.result.token === token)) s.delete([account, diary]); };
    return request;
  }),
  async cache(account: string, row: EncryptedDiary) {
    await transact('cache', 'readwrite', (s) => s.put({ account, diary: row.diaryId, envelope: row } satisfies Cache));
  },
  async cached(account: string) {
    const rows = await transact<Cache[]>('cache', 'readonly', (s) => s.index('account').getAll(account));
    return rows.map((r) => r.envelope);
  },
};
