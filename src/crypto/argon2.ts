import { argon2id } from '@noble/hashes/argon2.js';
import { KDF_V1, validateKdf, type KdfParameters } from './crypto.types';
import { utf8 } from './encoding';

export function deriveArgon2id(passphrase: string, salt: Uint8Array<ArrayBuffer>, parameters: KdfParameters) {
  validateKdf(parameters);
  const password = utf8.encode(passphrase);
  if (password.length < 1 || password.length > 1024 || salt.length !== 16) {
    password.fill(0);
    throw new Error('Invalid key derivation input.');
  }
  try {
    return argon2id(password, salt, {
      m: KDF_V1.memoryKiB, t: KDF_V1.iterations, p: KDF_V1.parallelism,
      version: 0x13, dkLen: 32, maxmem: 128 * 1024 * 1024,
    });
  } finally { password.fill(0); }
}
