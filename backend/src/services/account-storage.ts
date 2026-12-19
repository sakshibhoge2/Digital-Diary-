import mongoose from "mongoose";
import { Diary } from "../models/diary.model.js";
import { Entry } from "../models/entry.model.js";
import { Attachment } from "../models/attachment.model.js";
import { Vault } from "../models/vault.model.js";
import { User } from "../models/user.model.js";

// Count the actual stored ciphertext and IV bytes, excluding BSON/index overhead.
const stringBytes = (field: string) => ({ $strLenBytes: { $ifNull: ["$" + field, ""] } });
const binaryBytes = (field: string) => ({ $binarySize: { $ifNull: ["$" + field, { $literal: "" }] } });
async function sum(model: typeof Diary | typeof Entry | typeof Attachment | typeof Vault, match: object, expressions: object[]) {
  const rows = await model.aggregate([{ $match: match }, { $group: { _id: null, count: { $sum: 1 },
    bytes: { $sum: { $add: expressions } } } }]) as { count: number; bytes: number }[];
  return rows[0] ?? { count: 0, bytes: 0 };
}
export async function accountStorage(userId: string) {
  const ownerId = new mongoose.Types.ObjectId(userId);
  const [diaries, diaryBytes, entries, photos, vault, user] = await Promise.all([
    Diary.countDocuments({ ownerId, restoreState: { $ne: "staging" } }),
    sum(Diary, { ownerId }, [stringBytes("encryptedMetadata"), stringBytes("iv")]),
    sum(Entry, { ownerId }, [stringBytes("encryptedPayload"), stringBytes("iv")]),
    sum(Attachment, { ownerId }, [binaryBytes("encryptedData"), binaryBytes("encryptedThumbnail"), stringBytes("iv"), stringBytes("thumbnailIv")]),
    sum(Vault, { userId: ownerId }, ["salt", "encryptedMasterKey", "masterKeyIV", "recoveryEncryptedMasterKey", "recoveryIV"].map(stringBytes)),
    User.findById(userId).select("+profileCipher").lean(),
  ]);
  const cipher = user?.profileCipher;
  const profileBytes = cipher ? Buffer.byteLength(cipher.iv) + Buffer.byteLength(cipher.ciphertext) : 0;
  const otherBytes = diaryBytes.bytes + vault.bytes + profileBytes;
  return { diaries, entries: entries.count, photographs: photos.count, entryBytes: entries.bytes,
    attachmentBytes: photos.bytes, otherBytes, totalBytes: entries.bytes + photos.bytes + otherBytes };
}

// Linked uploads are retained across revisions and undo. Only long-quarantined,
// never-linked uploads are eligible, and the link flag is rechecked atomically.
export const QUARANTINE_MS = 30 * 24 * 60 * 60_000;
export const cleanupCutoff = () => new Date(Date.now() - QUARANTINE_MS);
