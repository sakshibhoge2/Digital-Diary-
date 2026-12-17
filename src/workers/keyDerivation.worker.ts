import { deriveArgon2id } from '../crypto/argon2';
import type { KdfParameters } from '../crypto/crypto.types';

self.onmessage = (event: MessageEvent<{ passphrase: string; salt: Uint8Array<ArrayBuffer>; parameters: KdfParameters }>) => {
  try {
    const { passphrase, salt, parameters } = event.data;
    if (typeof passphrase !== 'string' || !(salt instanceof Uint8Array)) throw new Error('Invalid input.');
    const bytes = deriveArgon2id(passphrase, salt, parameters);
    self.postMessage({ bytes }, { transfer: [bytes.buffer] });
  } catch {
    self.postMessage({ error: true });
  }
};
