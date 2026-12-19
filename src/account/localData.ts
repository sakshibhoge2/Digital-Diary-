// Remove only this account's rows. Drafts and photo outboxes are retained
// during ordinary privacy cache clearing.
async function clearDatabase(name: string, stores: string[], account: string) {
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => { request.transaction?.abort(); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => request.error?.name === 'AbortError' ? resolve(null) : reject(request.error);
    request.onblocked = () => reject(new Error('Local storage is in use.'));
  });
  if (!db) return;
  try {
    for (const name of stores.filter((s) => db.objectStoreNames.contains(s))) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(name, 'readwrite'), request = tx.objectStore(name).openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const key = cursor.primaryKey;
          if (Array.isArray(key) && key[0] === account) cursor.delete();
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(new Error('Local storage is unavailable.'));
      });
    }
  } finally { db.close(); }
}
export async function clearLocalAccountData(account: string, includeDrafts: boolean) {
  await clearDatabase('dear-diary-personalisation', includeDrafts ? ['cache', 'drafts'] : ['cache'], account);
  if (includeDrafts) {
    await clearDatabase('dear-diary-encrypted-drafts', ['drafts'], account);
    await clearDatabase('dear-diary-encrypted-photo-outbox', ['photos'], account);
  }
}
export async function hasLocalPhoto(account: string, diary: string, entry: string, id: string): Promise<boolean> {
  const db = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const r = indexedDB.open('dear-diary-encrypted-photo-outbox');
    r.onupgradeneeded = () => r.transaction?.abort();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => r.error?.name === 'AbortError' ? resolve(null) : reject(r.error);
    r.onblocked = () => reject(new Error('Local storage is in use.'));
  });
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('photos', 'readonly'), r = tx.objectStore('photos').count([account, diary, entry, id]);
      tx.oncomplete = () => resolve(r.result > 0);
      tx.onerror = tx.onabort = () => reject(new Error('Local storage is unavailable.'));
    });
  } finally { db.close(); }
}
