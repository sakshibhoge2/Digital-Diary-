import { z } from "zod";

// Version 1 accepts only the reviewed, bounded KDF configuration.
function encodedBytes(length: number) {
  return z.string().refine((value) => {
    if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length !== Math.ceil(length * 4 / 3)) return false;
    const bytes = Buffer.from(value, "base64url");
    return bytes.length === length && bytes.toString("base64url") === value;
  });
}

export const envelopeSchema = z.object({
  encryptionVersion: z.literal(1),
  kdfAlgorithm: z.literal("argon2id"),
  kdfParameters: z.object({
    memoryKiB: z.literal(65536),
    iterations: z.literal(3),
    parallelism: z.literal(1),
  }).strict(),
  salt: encodedBytes(16),
  encryptedMasterKey: encodedBytes(48),
  masterKeyIV: encodedBytes(12),
  recoveryEncryptedMasterKey: encodedBytes(48),
  recoveryIV: encodedBytes(12),
}).strict().refine((value) => value.masterKeyIV !== value.recoveryIV);

export const updateEnvelopeSchema = z.object({
  expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1),
  envelope: envelopeSchema,
}).strict();
