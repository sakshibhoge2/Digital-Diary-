export const KDF_V1 = { memoryKiB: 65536, iterations: 3, parallelism: 1 } as const;
export type KdfParameters = { memoryKiB: number; iterations: number; parallelism: number };
export type VaultEnvelope = {
  encryptionVersion: 1;
  kdfAlgorithm: 'argon2id';
  kdfParameters: KdfParameters;
  salt: string;
  encryptedMasterKey: string;
  masterKeyIV: string;
  recoveryEncryptedMasterKey: string;
  recoveryIV: string;
};
export type StoredVaultEnvelope = VaultEnvelope & { revision: number };
export type Ciphertext = { version: 1; iv: string; ciphertext: string };
export type RecordPurpose = 'diary-entry' | 'entry-draft' | 'diary-title' | 'diary-metadata' | 'personalisation-draft' | 'account-profile';
export type EncryptionPurpose = RecordPurpose | 'passphrase-wrap' | 'recovery-wrap';

export function validateKdf(value: unknown): asserts value is KdfParameters {
  if (!value || typeof value !== 'object') throw new Error('Invalid key parameters.');
  const p = value as Record<string, unknown>;
  if (Object.keys(p).length !== 3 || p.memoryKiB !== KDF_V1.memoryKiB ||
      p.iterations !== KDF_V1.iterations || p.parallelism !== KDF_V1.parallelism) {
    throw new Error('Unsupported key parameters.');
  }
}
