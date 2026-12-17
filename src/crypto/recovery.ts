import { randomBytes } from './encoding';

export function formatRecoveryKey(bytes: Uint8Array): string {
  if (bytes.length !== 32) throw new Error('Invalid recovery key.');
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0').toUpperCase())
    .join('').match(/.{1,4}/gu)!.join('-');
}

export function parseRecoveryKey(value: string): Uint8Array<ArrayBuffer> {
  const hex = value.replace(/[\s-]/gu, '');
  if (!/^[0-9a-f]{64}$/iu.test(hex)) throw new Error('Invalid recovery key.');
  return Uint8Array.from(hex.match(/.{2}/gu)!, (pair) => Number.parseInt(pair, 16));
}

export function generateRecoveryKey() { return randomBytes(32); }

export function downloadRecoveryKey(value: string) {
  const url = URL.createObjectURL(new Blob(['Dear Diary recovery key\n\n' + value + '\n'], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'dear-diary-recovery-key.txt';
  link.click();
  URL.revokeObjectURL(url);
}
