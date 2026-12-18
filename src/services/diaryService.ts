import { apiRequest, ApiError } from './api';
import type { Ciphertext } from '../crypto/crypto.types';

export type EncryptedDiary = {
  diaryId: string; encryptedMetadata: string; iv: string; encryptionVersion: 1; revision: number;
};
export type DiaryPayload = { encryptedMetadata: string; iv: string; encryptionVersion: 1 };
type DiaryPage = { diaries: EncryptedDiary[]; nextCursor: string | null };

function isDiaryPage(value: unknown): value is DiaryPage {
  if (!value || typeof value !== 'object') return false;
  const page = value as Partial<DiaryPage>;
  return Array.isArray(page.diaries) && (page.nextCursor === null ||
    (typeof page.nextCursor === 'string' && /^[0-9a-f]{24}$/.test(page.nextCursor))) &&
    page.diaries.every((row) => row && typeof row.diaryId === 'string' &&
      typeof row.encryptedMetadata === 'string' && typeof row.iv === 'string' &&
      row.encryptionVersion === 1 && Number.isSafeInteger(row.revision) && row.revision > 0);
}
async function mutate(path: string, method: 'POST' | 'PATCH', accountId: string, body: unknown, signal: AbortSignal) {
  const { csrfToken } = await apiRequest<{ csrfToken: string }>('/auth/csrf', { signal });
  return apiRequest<{ diary: EncryptedDiary }>(path, {
    method, signal, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken, 'X-Expected-Account': accountId },
    body: JSON.stringify(body),
  });
}
export const diaryService = {
  list: async (cursor: string | null, signal: AbortSignal): Promise<DiaryPage> => {
    const page = await apiRequest<unknown>('/diaries' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { signal });
    if (!isDiaryPage(page)) throw new ApiError('INVALID_RESPONSE', 'The server returned an invalid bookshelf response.');
    return page;
  },
  get: (id: string, signal: AbortSignal) => apiRequest<{ diary: EncryptedDiary }>('/diaries/' + encodeURIComponent(id), { signal }),
  create: (accountId: string, diaryId: string, payload: DiaryPayload, signal: AbortSignal) =>
    mutate('/diaries', 'POST', accountId, { diaryId, ...payload }, signal),
  update: (accountId: string, diaryId: string, revision: number, payload: DiaryPayload, signal: AbortSignal) =>
    mutate('/diaries/' + encodeURIComponent(diaryId), 'PATCH', accountId, { ...payload, expectedRevision: revision }, signal),
};
export function toDiaryPayload(cipher: Ciphertext): DiaryPayload {
  return { encryptedMetadata: cipher.ciphertext, iv: cipher.iv, encryptionVersion: cipher.version };
}
