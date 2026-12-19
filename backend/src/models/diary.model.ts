import mongoose from "mongoose";

const diarySchema = new mongoose.Schema({
  diaryId: { type: String, required: true, unique: true, immutable: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  encryptedMetadata: { type: String, required: true },
  iv: { type: String, required: true },
  encryptionVersion: { type: Number, required: true, enum: [1] },
  revision: { type: Number, required: true, min: 1 },
  restoreState: { type: String, enum: ["staging", "complete"], immutable: false },
  restoreId: { type: String, immutable: true },
  restoreEntryCount: { type: Number, min: 0, immutable: true },
  restoreAttachmentCount: { type: Number, min: 0, immutable: true },
}, { timestamps: true, strict: "throw", autoIndex: false, autoCreate: false, versionKey: false });
diarySchema.index({ ownerId: 1, _id: 1 });
export const Diary = mongoose.model("Diary", diarySchema, "diaries");
export async function ensureDiaryIndexes() { await Diary.createIndexes(); }
