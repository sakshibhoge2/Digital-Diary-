import { fromBase64Url, randomBytes, textDecoder, toBase64Url, utf8 } from './encoding';
import type { Ciphertext, EncryptionPurpose, RecordPurpose } from './crypto.types';

function additionalData(accountId: string, recordId: string, purpose: EncryptionPurpose): Uint8Array<ArrayBuffer> {
  if (!accountId || !recordId || accountId.length > 256 || recordId.length > 512) {
    throw new Error('Invalid encryption context.');
  }
  return utf8.encode(JSON.stringify(['DearDiary', 1, accountId, recordId, purpose]));
}

export function importAesKey(bytes: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (bytes.byteLength !== 32) throw new Error('Invalid key length.');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptBytes(
  key: CryptoKey, bytes: Uint8Array<ArrayBuffer>, accountId: string, recordId: string, purpose: EncryptionPurpose,
): Promise<Ciphertext> {
  const iv = randomBytes(12);
  const ciphertext = await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: additionalData(accountId, recordId, purpose), tagLength: 128,
  }, key, bytes);
  return { version: 1, iv: toBase64Url(iv), ciphertext: toBase64Url(new Uint8Array(ciphertext)) };
}

export async function decryptBytes(
  key: CryptoKey, value: Ciphertext, accountId: string, recordId: string, purpose: EncryptionPurpose,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!value || value.version !== 1) throw new Error('Unsupported ciphertext.');
  const iv = fromBase64Url(value.iv, 12);
  const ciphertext = fromBase64Url(value.ciphertext);
  if (ciphertext.byteLength < 16) throw new Error('Invalid ciphertext.');
  const result = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv, additionalData: additionalData(accountId, recordId, purpose), tagLength: 128,
  }, key, ciphertext);
  return new Uint8Array(result);
}

export function encryptText(key: CryptoKey, text: string, accountId: string, recordId: string, purpose: RecordPurpose) {
  return encryptBytes(key, utf8.encode(text), accountId, recordId, purpose);
}

export async function decryptText(key: CryptoKey, value: Ciphertext, accountId: string, recordId: string, purpose: RecordPurpose) {
  const bytes = await decryptBytes(key, value, accountId, recordId, purpose);
  try { return textDecoder.decode(bytes); }
  finally { bytes.fill(0); }
}
