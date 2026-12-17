import mongoose from "mongoose";

const parametersSchema = new mongoose.Schema({
  memoryKiB: { type: Number, required: true },
  iterations: { type: Number, required: true },
  parallelism: { type: Number, required: true },
}, { _id: false, strict: "throw" });

const vaultSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true, immutable: true },
  encryptionVersion: { type: Number, required: true },
  kdfAlgorithm: { type: String, required: true },
  kdfParameters: { type: parametersSchema, required: true },
  salt: { type: String, required: true },
  encryptedMasterKey: { type: String, required: true },
  masterKeyIV: { type: String, required: true },
  recoveryEncryptedMasterKey: { type: String, required: true },
  recoveryIV: { type: String, required: true },
  revision: { type: Number, required: true, min: 1 },
}, { timestamps: true, strict: "throw", autoIndex: false, autoCreate: false, versionKey: false });

export const Vault = mongoose.model("Vault", vaultSchema, "vaults");

export async function ensureVaultIndexes(): Promise<void> {
  await Vault.createIndexes();
}
