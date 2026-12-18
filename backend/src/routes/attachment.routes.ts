import express, { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { Attachment, attachmentKey } from "../models/attachment.model.js";
import { Entry } from "../models/entry.model.js";
import { entryIdSchema } from "../validation/entry.schema.js";
import { rateLimitStorage } from "../config/rate-limit-store.js";

const fail = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ error: { code, message } });
const validIv = (v: string | undefined): v is string => !!v && /^[A-Za-z0-9_-]{16}$/.test(v);
const binary = (v: Uint8Array | { buffer: Uint8Array }) => Buffer.from(v instanceof Uint8Array ? v : v.buffer);
export const PHOTO_LIMIT = 3 * 1024 * 1024 + 17;
export const THUMB_LIMIT = 128 * 1024 + 17;

// Mounted after the diary ownership check, session authentication and CSRF.
export const attachmentRouter = Router({ mergeParams: true });
attachmentRouter.use(rateLimit({ ...rateLimitStorage("attachment-user"), windowMs: 15 * 60 * 1000,
  limit: 300, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => req.session.auth!.userId,
  handler: (_req, res) => { fail(res, 429, "TOO_MANY_ATTEMPTS", "Please try again later."); },
}));
attachmentRouter.use((req, res, next) => {
  const p = req.params as Record<string, string>;
  if (!entryIdSchema.safeParse(p.entryId).success || (p.attachmentId && !entryIdSchema.safeParse(p.attachmentId).success)) {
    fail(res, 400, "INVALID_ATTACHMENT", "Invalid attachment identifier."); return;
  }
  next();
});
attachmentRouter.post("/", express.raw({ type: "application/octet-stream", limit: PHOTO_LIMIT + THUMB_LIMIT + 4 }), async (req, res) => {
  // The identifier is supplied in a header for the collection POST.
  const id = entryIdSchema.safeParse(req.get("X-Attachment-Id"));
  const iv = req.get("X-Photo-IV"), thumbnailIv = req.get("X-Thumbnail-IV");
  if (!id.success || !validIv(iv) || !validIv(thumbnailIv) || req.get("X-Encryption-Version") !== "1" ||
    !Buffer.isBuffer(req.body) || req.body.length < 4 + 32) return fail(res, 400, "INVALID_ATTACHMENT", "Invalid encrypted attachment.");
  const length = req.body.readUInt32BE(0);
  const thumbnailLength = req.body.length - 4 - length;
  if (length < 16 || length > PHOTO_LIMIT || thumbnailLength < 16 || thumbnailLength > THUMB_LIMIT) {
    return fail(res, 400, "INVALID_ATTACHMENT", "Invalid encrypted attachment size.");
  }
  const p = req.params as Record<string, string>, owner = req.session.auth!.userId;
  const _id = attachmentKey(owner, p.diaryId, p.entryId, id.data);
  const data = req.body.subarray(4, 4 + length), thumbnail = req.body.subarray(4 + length);
  try {
    await Attachment.create({ _id, attachmentId: id.data, ownerId: owner, diaryId: p.diaryId, entryId: p.entryId,
      encryptedData: data, iv, encryptedThumbnail: thumbnail, thumbnailIv, encryptionVersion: 1 });
    return res.status(201).json({ attachmentId: id.data });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
    const old = await Attachment.findById(_id).lean();
    if (old && old.iv === iv && old.thumbnailIv === thumbnailIv && binary(old.encryptedData).equals(data) &&
      binary(old.encryptedThumbnail).equals(thumbnail)) {
      await Attachment.updateOne({ _id, linked: false }, { $unset: { abandonedAt: 1 } });
      return res.json({ attachmentId: id.data });
    }
    return fail(res, 409, "ATTACHMENT_EXISTS", "This attachment identifier is already in use.");
  }
});
async function deliver(req: express.Request, res: Response, thumbnail: boolean) {
  const p = req.params as Record<string, string>;
  const row = await Attachment.findOne({
    _id: attachmentKey(req.session.auth!.userId, p.diaryId, p.entryId, p.attachmentId), abandonedAt: { $exists: false },
  }).lean();
  if (!row) return fail(res, 404, "ATTACHMENT_NOT_FOUND", "Attachment not found.");
  res.setHeader("X-Photo-IV", thumbnail ? row.thumbnailIv : row.iv);
  res.setHeader("X-Encryption-Version", "1");
  res.type("application/octet-stream");
  return res.send(binary(thumbnail ? row.encryptedThumbnail : row.encryptedData));
}
attachmentRouter.get("/:attachmentId/thumbnail", (req, res) => deliver(req, res, true));
attachmentRouter.get("/:attachmentId", (req, res) => deliver(req, res, false));
attachmentRouter.delete("/:attachmentId", async (req, res) => {
  if (req.get("X-Confirm-Abandon") !== "true") return fail(res, 400, "CONFIRM_REQUIRED", "Confirm abandonment first.");
  const p = req.params as Record<string, string>, ownerId = req.session.auth!.userId;
  if (req.get("X-Expected-Account") !== ownerId) return fail(res, 409, "ACCOUNT_CHANGED", "Sign in again.");
  if (await Entry.exists({ ownerId, diaryId: p.diaryId, entryId: p.entryId, attachmentIds: p.attachmentId })) {
    return fail(res, 409, "ATTACHMENT_REFERENCED", "Attachment is still referenced.");
  }
  // A client may still hold an encrypted offline revision. Quarantine the
  // unlinked upload instead of destroying bytes that revision may need.
  const deleted = await Attachment.findOneAndUpdate(
    { _id: attachmentKey(ownerId, p.diaryId, p.entryId, p.attachmentId), linked: false },
    { $set: { abandonedAt: new Date() } });
  if (!deleted) return fail(res, 409, "ATTACHMENT_REFERENCED", "Attachment is unavailable or has been linked.");
  return res.sendStatus(204);
});
