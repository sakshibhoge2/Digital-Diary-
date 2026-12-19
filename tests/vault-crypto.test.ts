// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveArgon2id } from '../src/crypto/argon2';
import { KDF_V1 } from '../src/crypto/crypto.types';
import { decryptText, encryptText } from '../src/crypto/encryption';
import { fromBase64Url, toBase64Url } from '../src/crypto/encoding';
import { changeVaultPassphrase, createVault, recoverVault, rotateRecoveryKey, unlockVault, validateEnvelope } from '../src/crypto/keyManagement';
import { formatRecoveryKey, parseRecoveryKey } from '../src/crypto/recovery';
import { estimatePassphrase } from '../src/crypto/passphraseEstimator';

// Exercise the real Argon2id implementation with a worker stand-in in Node.
class TestWorker {
  onmessage?: (event: { data: { bytes?: Uint8Array; score?: number; error?: boolean } }) => void;
  onerror?: () => void;
  terminate() {}
  postMessage(input: string | { passphrase: string; salt: Uint8Array<ArrayBuffer>; parameters: typeof KDF_V1 }) {
    queueMicrotask(() => {
      try {
        this.onmessage?.({ data: typeof input === 'string' ? { score: estimatePassphrase(input) }
          : { bytes: deriveArgon2id(input.passphrase, input.salt, input.parameters) } });
      }
      catch { this.onmessage?.({ data: { error: true } }); }
    });
  }
}

beforeEach(() => vi.stubGlobal('Worker', TestWorker));
afterEach(() => vi.unstubAllGlobals());

const testPhrase1 = crypto.randomUUID() + crypto.randomUUID();
const testPhrase2 = crypto.randomUUID() + crypto.randomUUID();
const testPhrase3 = crypto.randomUUID() + crypto.randomUUID();
const testPhrase4 = crypto.randomUUID() + crypto.randomUUID();
const testPhrase5 = crypto.randomUUID() + crypto.randomUUID();
describe('vault cryptography', () => {
  it('changes the vault passphrase without changing the master or recovery key', async () => {
    const vault = await createVault('account-a', testPhrase1);
    const data = await encryptText(vault.key, 'fictional profile', 'account-a', 'profile', 'account-profile');
    const envelope = await changeVaultPassphrase('account-a', vault.envelope, testPhrase1, testPhrase2);
    const unlocked = await unlockVault('account-a', envelope, testPhrase2);
    expect(await decryptText(unlocked, data, 'account-a', 'profile', 'account-profile')).toBe('fictional profile');
    await expect(unlockVault('account-a', envelope, testPhrase1)).rejects.toThrow();
    const recovered = await recoverVault('account-a', envelope, vault.recoveryKey, testPhrase3);
    expect(await decryptText(recovered.key, data, 'account-a', 'profile', 'account-profile')).toBe('fictional profile');
  }, 60000);
  it('round-trips, binds ciphertext to its context, and rejects tampering', async () => {
    const vault = await createVault('account-a', testPhrase1);
    expect(vault.key.extractable).toBe(false);
    const one = await encryptText(vault.key, 'synthetic entry', 'account-a', 'record-1', 'diary-entry');
    const two = await encryptText(vault.key, 'synthetic entry', 'account-a', 'record-1', 'diary-entry');
    expect(one.iv).not.toBe(two.iv);
    expect(await decryptText(vault.key, one, 'account-a', 'record-1', 'diary-entry')).toBe('synthetic entry');
    await expect(decryptText(vault.key, one, 'account-b', 'record-1', 'diary-entry')).rejects.toThrow();
    await expect(decryptText(vault.key, one, 'account-a', 'record-2', 'diary-entry')).rejects.toThrow();
    await expect(decryptText(vault.key, one, 'account-a', 'record-1', 'diary-title')).rejects.toThrow();
    for (const index of [0, -1]) {
      const bytes = fromBase64Url(one.ciphertext);
      bytes[index < 0 ? bytes.length - 1 : index] ^= 1;
      await expect(decryptText(vault.key, { ...one, ciphertext: toBase64Url(bytes) }, 'account-a', 'record-1', 'diary-entry')).rejects.toThrow();
    }
  }, 30000);

  it('rejects wrong credentials, recovers and rewraps the same key, and rotates recovery', async () => {
    const vault = await createVault('account-a', testPhrase2);
    const entry = await encryptText(vault.key, 'test title', 'account-a', 'record-9', 'diary-title');
    await expect(unlockVault('account-a', vault.envelope, testPhrase3)).rejects.toThrow();
    await expect(unlockVault('account-b', vault.envelope, testPhrase2)).rejects.toThrow();
    const badRecovery = formatRecoveryKey(crypto.getRandomValues(new Uint8Array(32)));
    await expect(recoverVault('account-a', vault.envelope, badRecovery, testPhrase4)).rejects.toThrow();
    const recovered = await recoverVault('account-a', vault.envelope, vault.recoveryKey, testPhrase4);
    const unlocked = await unlockVault('account-a', recovered.envelope, testPhrase4);
    expect(await decryptText(unlocked, entry, 'account-a', 'record-9', 'diary-title')).toBe('test title');
    await expect(unlockVault('account-a', recovered.envelope, testPhrase2)).rejects.toThrow();
    const rotated = await rotateRecoveryKey('account-a', recovered.envelope, vault.recoveryKey);
    await expect(rotateRecoveryKey('account-a', rotated.envelope, vault.recoveryKey)).rejects.toThrow();
    const again = await recoverVault('account-a', rotated.envelope, rotated.recoveryKey, testPhrase5);
    expect(await decryptText(again.key, entry, 'account-a', 'record-9', 'diary-title')).toBe('test title');
    expect(vault.envelope.salt).not.toBe(recovered.envelope.salt);
    expect(vault.envelope.masterKeyIV).not.toBe(recovered.envelope.masterKeyIV);
  }, 60000);

  it('rejects unsupported KDF parameters and malformed recovery keys before derivation', async () => {
    const vault = await createVault('account-a', testPhrase1);
    expect(() => validateEnvelope({ ...vault.envelope, kdfParameters: { ...KDF_V1, memoryKiB: 2 ** 30 } })).toThrow();
    expect(() => validateEnvelope({ ...vault.envelope, salt: 'invalid' })).toThrow();
    expect(() => parseRecoveryKey('not a key')).toThrow();
    const bytes = parseRecoveryKey(vault.recoveryKey);
    expect(formatRecoveryKey(bytes)).toBe(vault.recoveryKey);
    bytes.fill(0);
  }, 30000);

  it('rejects long but predictable passphrases before deriving a key', async () => {
    await expect(createVault('account-a', 'a'.repeat(24))).rejects.toThrow();
  }, 30000);
});
