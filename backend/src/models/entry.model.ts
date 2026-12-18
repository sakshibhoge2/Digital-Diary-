import mongoose from "mongoose";

const entrySchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  diaryId: { type: String, required: true, immutable: true },
  entryId: { type: String, required: true, immutable: true },
  encryptedPayload: { type: String, required: true },
  iv: { type: String, required: true },
  encryptionVersion: { type: Number, required: true, enum: [1] },
  revision: { type: Number, required: true, min: 1 },
  attachmentIds: { type: [String], default: undefined },
}, { timestamps: true, strict: "throw", autoIndex: false, autoCreate: false, versionKey: false });
entrySchema.index({ ownerId: 1, diaryId: 1, entryId: 1 }, { unique: true });
entrySchema.index({ ownerId: 1, diaryId: 1, _id: -1 });
export const Entry = mongoose.model("Entry", entrySchema, "entries");
export async function ensureEntryIndexes() { await Entry.createIndexes(); }
