import { apiRequest, ApiError } from './api';
import type { EncryptedEntry } from '../writing/entry';
import type { Ciphertext } from '../crypto/crypto.types';

const path = (diary: string, staging = false) => (staging ? '/restores/' : '/diaries/') + encodeURIComponent(diary) + '/entries';
const payload = (c: Ciphertext) => ({ encryptedPayload: c.ciphertext, iv: c.iv, encryptionVersion: c.version });
const bounded = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(10000)]);
let csrfToken: string | undefined;
async function mutate(url: string, method: string, account: string, body: unknown, signal: AbortSignal) {
  async function token() {
    csrfToken ??= (await apiRequest<{ csrfToken: string }>('/auth/csrf', { signal: bounded(signal) })).csrfToken;
    return csrfToken;
  }
  const send = async () => apiRequest<{ entry: EncryptedEntry }>(url, { method, signal: bounded(signal), headers: {
    'Content-Type': 'application/json', 'X-CSRF-Token': await token(), 'X-Expected-Account': account,
  }, body: JSON.stringify(body) });
  try { return await send(); }
  catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'CSRF_REJECTED') throw error;
    csrfToken = undefined;
    return send();
  }
}
export const entryService = {
  list: (diary: string, cursor: string | null, signal: AbortSignal) =>
    apiRequest<{ entries: EncryptedEntry[]; nextCursor: string | null }>(path(diary) + (cursor ? '?cursor=' + cursor : ''), { signal: bounded(signal) }),
  get: (diary: string, entry: string, signal: AbortSignal, staging = false) =>
    apiRequest<{ entry: EncryptedEntry }>(path(diary, staging) + '/' + encodeURIComponent(entry), { signal: bounded(signal) }),
  create: (account: string, diary: string, entry: string, c: Ciphertext, signal: AbortSignal, attachmentIds?: string[], staging = false) =>
    mutate(path(diary, staging), 'POST', account, { entryId: entry, ...payload(c), attachmentIds }, signal),
  update: (account: string, diary: string, entry: string, revision: number, c: Ciphertext, signal: AbortSignal, attachmentIds?: string[]) =>
    mutate(path(diary) + '/' + encodeURIComponent(entry), 'PATCH', account, { expectedRevision: revision, ...payload(c), attachmentIds }, signal),
};
