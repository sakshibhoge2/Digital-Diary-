import { apiRequest } from './api';
import type { Ciphertext } from '../crypto/crypto.types';

export type EncryptedDiary = {
  diaryId: string; encryptedMetadata: string; iv: string; encryptionVersion: 1; revision: number;
};
export type DiaryPayload = { encryptedMetadata: string; iv: string; encryptionVersion: 1 };
async function mutate(path: string, method: 'POST' | 'PATCH', accountId: string, body: unknown, signal: AbortSignal) {
  const { csrfToken } = await apiRequest<{ csrfToken: string }>('/auth/csrf', { signal });
  return apiRequest<{ diary: EncryptedDiary }>(path, {
    method, signal, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, 'X-Expected-Account': accountId },
    body: JSON.stringify(body),
  });
}
export const diaryService = {
  list: (cursor: string | null, signal: AbortSignal) => apiRequest<{ diaries: EncryptedDiary[]; nextCursor: string | null }>(
    '/diaries' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { signal }),
  get: (id: string, signal: AbortSignal) => apiRequest<{ diary: EncryptedDiary }>('/diaries/' + encodeURIComponent(id), { signal }),
  create: (accountId: string, diaryId: string, payload: DiaryPayload, signal: AbortSignal) =>
    mutate('/diaries', 'POST', accountId, { diaryId, ...payload }, signal),
  update: (accountId: string, diaryId: string, revision: number, payload: DiaryPayload, signal: AbortSignal) =>
    mutate('/diaries/' + encodeURIComponent(diaryId), 'PATCH', accountId, { ...payload, expectedRevision: revision }, signal),
};
export function toDiaryPayload(cipher: Ciphertext): DiaryPayload {
  return { encryptedMetadata: cipher.ciphertext, iv: cipher.iv, encryptionVersion: cipher.version };
}
