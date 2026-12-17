export const utf8 = new TextEncoder();
export const textDecoder = new TextDecoder('utf-8', { fatal: true });

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  if (!globalThis.crypto?.subtle) throw new Error('Secure browser cryptography is unavailable. Use HTTPS or localhost.');
  return crypto.getRandomValues(new Uint8Array(length));
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '');
}

export function fromBase64Url(value: string, expectedLength?: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || (expectedLength !== undefined && value.length !== Math.ceil(expectedLength * 4 / 3)) ||
      !/^[A-Za-z0-9_-]*$/u.test(value) || value.length % 4 === 1) {
    throw new Error('Invalid encoded data.');
  }
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  if ((expectedLength !== undefined && bytes.length !== expectedLength) || toBase64Url(bytes) !== value) {
    throw new Error('Invalid encoded data.');
  }
  return bytes;
}
