import { apiRequest, ApiError } from './api';

const path = (diary: string, entry: string, staging = false) => (staging ? '/restores/' : '/diaries/') + encodeURIComponent(diary) + '/entries/' + encodeURIComponent(entry) + '/attachments';
const bounded = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(15000)]);
let csrf: string | undefined;
export type EncryptedPhoto = { id: string; iv: string; thumbnailIv: string; data: ArrayBuffer; thumbnail: ArrayBuffer };
export const attachmentService = {
  async upload(account: string, diary: string, entry: string, photo: EncryptedPhoto, signal: AbortSignal, staging = false) {
    const length = new Uint8Array(4); new DataView(length.buffer).setUint32(0, photo.data.byteLength);
    const body = new Blob([length, photo.data, photo.thumbnail], { type: 'application/octet-stream' });
    const send = async () => {
      csrf ??= (await apiRequest<{ csrfToken: string }>('/auth/csrf', { signal: bounded(signal) })).csrfToken;
      return apiRequest<{ attachmentId: string }>(path(diary, entry, staging), { method: 'POST', signal: bounded(signal), headers: {
        'Content-Type': 'application/octet-stream', 'X-CSRF-Token': csrf, 'X-Expected-Account': account,
        'X-Attachment-Id': photo.id, 'X-Photo-IV': photo.iv, 'X-Thumbnail-IV': photo.thumbnailIv, 'X-Encryption-Version': '1',
      }, body });
    };
    try { return await send(); }
    catch (error) { if (!(error instanceof ApiError) || error.code !== 'CSRF_REJECTED') throw error; csrf = undefined; return send(); }
  },
  get(diary: string, entry: string, id: string, thumbnail: boolean, signal: AbortSignal, staging = false) {
    return apiRequest<{ iv: string; data: ArrayBuffer }>(path(diary, entry, staging) + '/' + encodeURIComponent(id) + (thumbnail ? '/thumbnail' : ''),
      { signal: bounded(signal) }, async (response) => {
        const iv = response.headers.get('X-Photo-IV');
        if (!iv || response.headers.get('X-Encryption-Version') !== '1') throw new Error('Invalid encrypted attachment.');
        return { iv, data: await response.arrayBuffer() };
      });
  },
};
