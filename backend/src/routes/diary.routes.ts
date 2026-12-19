import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { Diary } from "../models/diary.model.js";
import { User } from "../models/user.model.js";
import { clearSessionCookie } from "../config/session.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { createDiarySchema, diaryIdSchema, listDiariesSchema, updateDiarySchema } from "../validation/diary.schema.js";
import { entryRouter } from "./entry.routes.js";
import { rateLimitStorage } from "../config/rate-limit-store.js";

const fail = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ error: { code, message } });
function publicDiary(doc: { diaryId: string; encryptedMetadata: string; iv: string; encryptionVersion: number; revision: number }) {
  return { diaryId: doc.diaryId, encryptedMetadata: doc.encryptedMetadata, iv: doc.iv,
    encryptionVersion: doc.encryptionVersion, revision: doc.revision };
}

export const diaryRouter = Router();
diaryRouter.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
diaryRouter.use(requireAuth);
diaryRouter.use(rateLimit({
  ...rateLimitStorage("diary-user"),
  windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: "draft-7", legacyHeaders: false,
  skip: (req) => /^\/[^/]+\/entries(?:\/|$)/.test(req.path),
  keyGenerator: (req) => req.session.auth!.userId,
  handler: (_req, res) => { fail(res, 429, "TOO_MANY_ATTEMPTS", "Please try again later."); },
}));
diaryRouter.use(async (req, res, next) => {
  // The header is only a session-change precondition. Ownership comes from the session.
  if (["POST", "PATCH"].includes(req.method) && req.get("X-Expected-Account") !== req.session.auth!.userId) {
    fail(res, 409, "ACCOUNT_CHANGED", "Your account session changed. Sign in again."); return;
  }
  if (await User.exists({ _id: req.session.auth!.userId })) { next(); return; }
  req.session.destroy((error) => {
    if (error) { next(error); return; }
    clearSessionCookie(res);
    fail(res, 401, "UNAUTHENTICATED", "Please sign in.");
  });
});

diaryRouter.use("/:diaryId/entries", entryRouter);
diaryRouter.get("/", async (req, res) => {
  const query = listDiariesSchema.safeParse(req.query);
  if (!query.success) return fail(res, 400, "INVALID_QUERY", "Invalid shelf request.");
  const { cursor, limit } = query.data;
  const rows = await Diary.find({
    ownerId: req.session.auth!.userId, restoreState: { $ne: "staging" }, ...(cursor ? { _id: { $gt: cursor } } : {}),
  }).sort({ _id: 1 }).limit(limit + 1).lean();
  const hasMore = rows.length > limit;
  if (hasMore) rows.pop();
  res.json({ diaries: rows.map(publicDiary), nextCursor: hasMore ? String(rows[rows.length - 1]._id) : null });
});
diaryRouter.post("/", async (req, res) => {
  const body = createDiarySchema.safeParse(req.body);
  if (!body.success) return fail(res, 400, "INVALID_DIARY", "Invalid encrypted diary.");
  try {
    const diary = await Diary.create({ ...body.data, ownerId: req.session.auth!.userId, revision: 1 });
    return res.status(201).json({ diary: publicDiary(diary) });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return fail(res, 409, "DIARY_EXISTS", "This diary identifier already exists.");
    }
    throw error;
  }
});
diaryRouter.get("/:diaryId", async (req, res) => {
  const id = diaryIdSchema.safeParse(req.params.diaryId);
  if (!id.success) return fail(res, 400, "INVALID_DIARY", "Invalid diary identifier.");
  const diary = await Diary.findOne({ diaryId: id.data, ownerId: req.session.auth!.userId, restoreState: { $ne: "staging" } }).lean();
  if (!diary) return fail(res, 404, "DIARY_NOT_FOUND", "Diary not found.");
  res.json({ diary: publicDiary(diary) });
});
diaryRouter.patch("/:diaryId", async (req, res) => {
  const id = diaryIdSchema.safeParse(req.params.diaryId);
  const body = updateDiarySchema.safeParse(req.body);
  if (!id.success || !body.success) return fail(res, 400, "INVALID_DIARY", "Invalid encrypted diary.");
  const { expectedRevision, ...fields } = body.data;
  const diary = await Diary.findOneAndUpdate(
    { diaryId: id.data, ownerId: req.session.auth!.userId, revision: expectedRevision, restoreState: { $ne: "staging" } },
    { $set: fields, $inc: { revision: 1 } }, { returnDocument: "after", runValidators: true },
  ).lean();
  if (!diary) {
    const exists = await Diary.exists({ diaryId: id.data, ownerId: req.session.auth!.userId, restoreState: { $ne: "staging" } });
    return exists ? fail(res, 409, "REVISION_CONFLICT", "This diary changed. Reload and try again.")
      : fail(res, 404, "DIARY_NOT_FOUND", "Diary not found.");
  }
  res.json({ diary: publicDiary(diary) });
});
