import { createHash } from "node:crypto";
import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Diary } from "../models/diary.model.js";
import { Entry } from "../models/entry.model.js";
import { Attachment } from "../models/attachment.model.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { User } from "../models/user.model.js";
import { clearSessionCookie } from "../config/session.js";
import { diaryIdSchema } from "../validation/diary.schema.js";
import { createEntryRouter } from "./entry.routes.js";
import { rateLimitStorage } from "../config/rate-limit-store.js";

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } });
const stageSchema = z.object({
  restoreId: z.string().regex(/^[0-9a-f]{64}$/),
  encryptedMetadata: z.string().regex(/^[A-Za-z0-9_-]{22,524288}$/),
  iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/), encryptionVersion: z.literal(1),
  entryCount: z.number().int().min(0).max(2000), attachmentCount: z.number().int().min(0).max(20000),
}).strict();

// Stable only within this destination account. The input is a hash of random backup identifiers.
export function restoreDiaryId(owner: string, restoreId: string): string {
  const bytes = createHash("sha256").update(JSON.stringify(["DearDiary restore v1", owner, restoreId])).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const restoreRouter = Router();
restoreRouter.use(requireAuth);
restoreRouter.use(rateLimit({ ...rateLimitStorage("restore-user"), windowMs: 15 * 60 * 1000, limit: 3000,
  standardHeaders: "draft-7", legacyHeaders: false, keyGenerator: (req) => req.session.auth!.userId,
  handler: (_req, res) => { fail(res, 429, "TOO_MANY_ATTEMPTS", "Please try again later."); },
}));
restoreRouter.use(async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (["POST", "PATCH", "DELETE"].includes(req.method) && req.get("X-Expected-Account") !== req.session.auth!.userId) {
    fail(res, 409, "ACCOUNT_CHANGED", "Your account session changed. Sign in again."); return;
  }
  if (await User.exists({ _id: req.session.auth!.userId })) { next(); return; }
  req.session.destroy((error) => {
    if (error) { next(error); return; }
    clearSessionCookie(res);
    fail(res, 401, "UNAUTHENTICATED", "Please sign in.");
  });
});
restoreRouter.post("/", async (req, res) => {
  const body = stageSchema.safeParse(req.body);
  if (!body.success) return fail(res, 400, "INVALID_RESTORE", "Invalid restore request.");
  const { restoreId, entryCount, attachmentCount, ...metadata } = body.data;
  const ownerId = req.session.auth!.userId;
  const diaryId = restoreDiaryId(ownerId, restoreId);
  let row = await Diary.findOne({ diaryId }).lean();
  if (!row) {
    try {
      await Diary.create({ diaryId, ownerId, ...metadata, revision: 1, restoreId,
        restoreState: "staging", restoreEntryCount: entryCount, restoreAttachmentCount: attachmentCount });
      row = await Diary.findOne({ diaryId }).lean();
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) throw error;
      row = await Diary.findOne({ diaryId }).lean();
    }
  }
  if (!row || String(row.ownerId) !== ownerId || row.restoreId !== restoreId || !row.restoreState ||
    row.restoreEntryCount !== entryCount || row.restoreAttachmentCount !== attachmentCount) {
    return fail(res, 409, "RESTORE_CONFLICT", "This restore conflicts with an existing diary.");
  }
  return res.json({ diaryId, state: row.restoreState });
});
restoreRouter.use("/:diaryId/entries", createEntryRouter(true));
restoreRouter.post("/:diaryId/complete", async (req, res) => {
  const id = diaryIdSchema.safeParse(req.params.diaryId);
  if (!id.success) return fail(res, 400, "INVALID_RESTORE", "Invalid restore identifier.");
  const ownerId = req.session.auth!.userId;
  const scope = { diaryId: id.data, ownerId };
  const diary = await Diary.findOne(scope).lean();
  if (!diary?.restoreState) return fail(res, 404, "RESTORE_NOT_FOUND", "Restore not found.");
  if (diary.restoreState === "complete") return res.json({ state: "complete" });
  const [entries, attachments] = await Promise.all([
    Entry.countDocuments(scope), Attachment.countDocuments({ ...scope, linked: true, abandonedAt: { $exists: false } }),
  ]);
  if (entries !== diary.restoreEntryCount || attachments !== diary.restoreAttachmentCount) {
    return fail(res, 409, "RESTORE_INCOMPLETE", "The restore is incomplete. Resume it before finishing.");
  }
  await Diary.updateOne({ ...scope, restoreState: "staging" }, { $set: { restoreState: "complete" } });
  return res.json({ state: "complete" });
});
