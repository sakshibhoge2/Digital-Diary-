import mongoose from "mongoose";

const tokenSchema = new mongoose.Schema({
  hash: { type: String, required: true },
  expiresAt: { type: Date, required: true },
  email: { type: String },
}, { _id: false });
const sessionRecordSchema = new mongoose.Schema({
  handle: { type: String, required: true },
  browser: { type: String, required: true },
  os: { type: String, required: true },
  device: { type: String, required: true },
  createdAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date },
}, { _id: false });
const cipherSchema = new mongoose.Schema({
  version: { type: Number, required: true, enum: [1] },
  iv: { type: String, required: true },
  ciphertext: { type: String, required: true },
}, { _id: false });

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true },
    passwordHash: { type: String, required: true, select: false },
    isEmailVerified: { type: Boolean, default: false, required: true },
    lastLoginAt: { type: Date, default: null },
    sessionVersion: { type: Number, default: 0, select: false },
    accountSessions: { type: [sessionRecordSchema], default: undefined, select: false },
    verificationToken: { type: tokenSchema, select: false },
    emailChangeToken: { type: tokenSchema, select: false },
    resetToken: { type: tokenSchema, select: false },
    profileCipher: { type: cipherSchema, select: false },
    accountPreferences: { type: mongoose.Schema.Types.Mixed },
    lastBackupAt: { type: Date },
    accountState: { type: String, enum: ["active", "deleting"], default: "active" },
    writeLeases: { type: [{ _id: false, id: String, expiresAt: Date }], default: undefined, select: false },
  },
  { timestamps: true, autoIndex: false, autoCreate: false },
);

export const User = mongoose.model("User", userSchema, "Humans");

export async function ensureUserIndexes(): Promise<void> {
  await User.createIndexes();
}
