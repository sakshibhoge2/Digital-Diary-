import { KDF_V1, validateKdf, type StoredVaultEnvelope, type VaultEnvelope } from './crypto.types';
import { fromBase64Url, randomBytes, toBase64Url, utf8 } from './encoding';
import { decryptBytes, encryptBytes, importAesKey } from './encryption';
import { derivePassphraseKey } from './keyDerivation';
import { estimatePassphraseAsync } from './passphraseStrength';
import { formatRecoveryKey, generateRecoveryKey, parseRecoveryKey } from './recovery';

const VAULT_RECORD = 'vault';

export class WeakPassphraseError extends Error {}

export function validatePassphrase(passphrase: string): boolean {
  return Array.from(passphrase).length >= 15 && utf8.encode(passphrase).length <= 1024;
}

export function validateEnvelope(value: unknown): asserts value is VaultEnvelope {
  if (!value || typeof value !== 'object') throw new Error('Invalid vault envelope.');
  const e = value as Record<string, unknown>;
  const keys = ['encryptionVersion', 'kdfAlgorithm', 'kdfParameters', 'salt', 'encryptedMasterKey',
    'masterKeyIV', 'recoveryEncryptedMasterKey', 'recoveryIV'];
  if (Object.keys(e).some((key) => !keys.includes(key) && key !== 'revision') ||
      e.encryptionVersion !== 1 || e.kdfAlgorithm !== 'argon2id') throw new Error('Unsupported vault envelope.');
  validateKdf(e.kdfParameters);
  for (const [name, length] of [
    ['salt', 16], ['encryptedMasterKey', 48], ['masterKeyIV', 12],
    ['recoveryEncryptedMasterKey', 48], ['recoveryIV', 12],
  ] as const) {
    if (typeof e[name] !== 'string') throw new Error('Invalid vault envelope.');
    fromBase64Url(e[name], length);
  }
  if (e.masterKeyIV === e.recoveryIV) throw new Error('Invalid vault envelope.');
}

export function validateStoredEnvelope(value: unknown): asserts value is StoredVaultEnvelope {
  validateEnvelope(value);
  const revision = (value as StoredVaultEnvelope).revision;
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('Invalid vault revision.');
}

async function wrap(bytes: Uint8Array<ArrayBuffer>, key: CryptoKey, accountId: string, purpose: 'passphrase-wrap' | 'recovery-wrap') {
  const encrypted = await encryptBytes(key, bytes, accountId, VAULT_RECORD, purpose);
  return { data: encrypted.ciphertext, iv: encrypted.iv };
}

async function passphraseWrap(bytes: Uint8Array<ArrayBuffer>, accountId: string, passphrase: string, signal?: AbortSignal) {
  if (!validatePassphrase(passphrase)) throw new WeakPassphraseError('Use at least 15 characters.');
  if (await estimatePassphraseAsync(passphrase, signal) < 3) throw new WeakPassphraseError('Choose a less predictable passphrase.');
  const salt = randomBytes(16);
  const key = await derivePassphraseKey(passphrase, salt, KDF_V1, signal);
  const result = await wrap(bytes, key, accountId, 'passphrase-wrap');
  return { salt: toBase64Url(salt), encryptedMasterKey: result.data, masterKeyIV: result.iv };
}

async function recoveryWrap(bytes: Uint8Array<ArrayBuffer>, accountId: string) {
  const recovery = generateRecoveryKey();
  try {
    const key = await importAesKey(recovery);
    const result = await wrap(bytes, key, accountId, 'recovery-wrap');
    return { recoveryEncryptedMasterKey: result.data, recoveryIV: result.iv, recoveryKey: formatRecoveryKey(recovery) };
  } finally { recovery.fill(0); }
}

export async function createVault(accountId: string, passphrase: string, signal?: AbortSignal) {
  const master = randomBytes(32);
  try {
    const pass = await passphraseWrap(master, accountId, passphrase, signal);
    const { recoveryKey, ...recovery } = await recoveryWrap(master, accountId);
    const key = await importAesKey(master);
    const envelope: VaultEnvelope = {
      encryptionVersion: 1, kdfAlgorithm: 'argon2id', kdfParameters: { ...KDF_V1 }, ...pass, ...recovery,
    };
    return { envelope, recoveryKey, key };
  } finally { master.fill(0); }
}

export async function unlockVault(accountId: string, envelope: VaultEnvelope, passphrase: string, signal?: AbortSignal) {
  validateEnvelope(envelope);
  const key = await derivePassphraseKey(passphrase, fromBase64Url(envelope.salt, 16), envelope.kdfParameters, signal);
  const master = await decryptBytes(key, {
    version: 1, iv: envelope.masterKeyIV, ciphertext: envelope.encryptedMasterKey,
  }, accountId, VAULT_RECORD, 'passphrase-wrap');
  try { return await importAesKey(master); }
  finally { master.fill(0); }
}

async function recoverMaster(accountId: string, envelope: VaultEnvelope, recoveryKey: string) {
  validateEnvelope(envelope);
  const bytes = parseRecoveryKey(recoveryKey);
  try {
    const key = await importAesKey(bytes);
    const master = await decryptBytes(key, {
      version: 1, iv: envelope.recoveryIV, ciphertext: envelope.recoveryEncryptedMasterKey,
    }, accountId, VAULT_RECORD, 'recovery-wrap');
    if (master.length !== 32) { master.fill(0); throw new Error('Invalid vault key.'); }
    return master;
  } finally { bytes.fill(0); }
}

function envelopeFields(envelope: VaultEnvelope): VaultEnvelope {
  const { encryptionVersion, kdfAlgorithm, kdfParameters, salt, encryptedMasterKey,
    masterKeyIV, recoveryEncryptedMasterKey, recoveryIV } = envelope;
  return { encryptionVersion, kdfAlgorithm, kdfParameters, salt, encryptedMasterKey,
    masterKeyIV, recoveryEncryptedMasterKey, recoveryIV };
}

export async function recoverVault(accountId: string, envelope: VaultEnvelope, recoveryKey: string, passphrase: string, signal?: AbortSignal) {
  const master = await recoverMaster(accountId, envelope, recoveryKey);
  try {
    const pass = await passphraseWrap(master, accountId, passphrase, signal);
    return { envelope: { ...envelopeFields(envelope), ...pass }, key: await importAesKey(master) };
  } finally { master.fill(0); }
}

export async function rotateRecoveryKey(accountId: string, envelope: VaultEnvelope, recoveryKey: string) {
  const master = await recoverMaster(accountId, envelope, recoveryKey);
  try {
    const { recoveryKey: newRecoveryKey, ...recovery } = await recoveryWrap(master, accountId);
    return { envelope: { ...envelopeFields(envelope), ...recovery }, recoveryKey: newRecoveryKey, key: await importAesKey(master) };
  } finally { master.fill(0); }
}

// Rewrap the existing master key. Recovery and all encrypted records stay unchanged.
export async function changeVaultPassphrase(accountId: string, envelope: VaultEnvelope, current: string, next: string, signal?: AbortSignal) {
  validateEnvelope(envelope);
  const key = await derivePassphraseKey(current, fromBase64Url(envelope.salt, 16), envelope.kdfParameters, signal);
  const master = await decryptBytes(key, { version: 1, iv: envelope.masterKeyIV, ciphertext: envelope.encryptedMasterKey },
    accountId, VAULT_RECORD, 'passphrase-wrap');
  try {
    if (master.length !== 32) throw new Error('Invalid vault key.');
    return { ...envelopeFields(envelope), ...await passphraseWrap(master, accountId, next, signal) };
  } finally { master.fill(0); }
}
