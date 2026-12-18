import { fromBase64Url, randomBytes, toBase64Url, utf8 } from '../crypto/encoding';

type Purpose = 'photo' | 'thumbnail';
export type PhotoContext = { account: string; diary: string; entry: string };
function aad(c: PhotoContext, id: string, purpose: Purpose) {
  if (!c.account || !c.diary || !c.entry || !id) throw new Error('Invalid attachment context.');
  return utf8.encode(JSON.stringify(['DearDiary', 1, c.account, c.diary, c.entry, id, purpose]));
}
export async function encryptPhoto(key: CryptoKey, bytes: ArrayBuffer, context: PhotoContext, id: string, purpose: Purpose) {
  const iv = randomBytes(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(context, id, purpose), tagLength: 128 }, key, bytes);
  return { iv: toBase64Url(iv), data };
}
export async function decryptPhoto(key: CryptoKey, data: ArrayBuffer, iv: string, context: PhotoContext, id: string, purpose: Purpose) {
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64Url(iv, 12),
    additionalData: aad(context, id, purpose), tagLength: 128 }, key, data));
  try {
    const type = ({ 1: 'image/webp', 2: 'image/png', 3: 'image/jpeg' } as Record<number, string>)[plain[0]];
    if (!type || plain.length < 2) throw new Error('Invalid image payload.');
    return new Blob([plain.slice(1)], { type });
  } finally { plain.fill(0); }
}
