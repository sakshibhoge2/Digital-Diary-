import mongoose from "mongoose";

// The scoped _id provides uniqueness without requiring an index migration.
const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  attachmentId: { type: String, required: true, immutable: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  diaryId: { type: String, required: true, immutable: true },
  entryId: { type: String, required: true, immutable: true },
  encryptedData: { type: Buffer, required: true },
  iv: { type: String, required: true },
  encryptedThumbnail: { type: Buffer, required: true },
  thumbnailIv: { type: String, required: true },
  encryptionVersion: { type: Number, required: true, enum: [1] },
  revision: { type: Number, required: true, default: 1 },
  linked: { type: Boolean, required: true, default: false },
  abandonedAt: { type: Date },
}, { timestamps: true, strict: "throw", autoIndex: false, autoCreate: false, versionKey: false });

export const Attachment = mongoose.model("Attachment", schema, "attachments");
export const attachmentKey = (owner: string, diary: string, entry: string, id: string) =>
  [owner, diary, entry, id].join(":");
