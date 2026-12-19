import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { Diary } from "../models/diary.model.js";
import { Entry } from "../models/entry.model.js";
import { diaryIdSchema } from "../validation/diary.schema.js";
import { createEntrySchema, entryIdSchema, listEntriesSchema, updateEntrySchema } from "../validation/entry.schema.js";
import { rateLimitStorage } from "../config/rate-limit-store.js";
import { Attachment, attachmentKey } from "../models/attachment.model.js";
import { attachmentRouter } from "./attachment.routes.js";

const fail = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message } });
const diaryIdOf = (req: Request) => (req.params as Record<string, string>).diaryId;
function publicEntry(row: { entryId: string; encryptedPayload: string; iv: string; encryptionVersion: number; revision: number }) {
  return { entryId: row.entryId, encryptedPayload: row.encryptedPayload, iv: row.iv,
    encryptionVersion: row.encryptionVersion, revision: row.revision };
}
// Mounted after the authenticated diary router and the global CSRF middleware.
export function createEntryRouter(staging = false) {
const entryRouter = Router({ mergeParams: true });
entryRouter.use(rateLimit({
  ...rateLimitStorage("entry-user"),
  windowMs: 15 * 60 * 1000, limit: 900, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => req.session.auth!.userId,
  handler: (_req, res) => { fail(res, 429, "TOO_MANY_ATTEMPTS", "Please try again later."); },
}));
entryRouter.use(async (req, res, next) => {
  const diary = diaryIdSchema.safeParse(diaryIdOf(req));
  if (!diary.success) return fail(res, 400, "INVALID_DIARY", "Invalid diary identifier.");
  const ownerId = req.session.auth!.userId;
  if (["POST", "PATCH"].includes(req.method) && req.get("X-Expected-Account") !== ownerId) {
    return fail(res, 409, "ACCOUNT_CHANGED", "Your account session changed. Sign in again.");
  }
  if (!await Diary.exists({ diaryId: diary.data, ownerId, restoreState: staging ? "staging" : { $ne: "staging" } })) {
    return fail(res, 404, "DIARY_NOT_FOUND", "Diary not found.");
  }
  next();
});
entryRouter.use("/:entryId/attachments", attachmentRouter);
// Once an upload is linked, retain it across revisions and undo. Linking before
// the entry write also makes an interrupted write safe from concurrent cleanup.
async function linkAttachments(owner: string, diary: string, entry: string, ids?: string[]) {
  if (!ids?.length) return true;
  const keys = ids.map((id) => attachmentKey(owner, diary, entry, id));
  const result = await Attachment.updateMany({ _id: { $in: keys } }, { $set: { linked: true }, $unset: { abandonedAt: 1 } });
  return result.matchedCount === keys.length;
}
entryRouter.get("/", async (req, res) => {
  const query = listEntriesSchema.safeParse(req.query);
  if (!query.success) return fail(res, 400, "INVALID_QUERY", "Invalid entry request.");
  const { cursor, limit } = query.data;
  const rows = await Entry.find({ ownerId: req.session.auth!.userId, diaryId: diaryIdOf(req),
    ...(cursor ? { _id: { $lt: cursor } } : {}) }).sort({ _id: -1 }).limit(limit + 1).lean();
  const more = rows.length > limit;
  if (more) rows.pop();
  res.json({ entries: rows.map(publicEntry), nextCursor: more ? String(rows[rows.length - 1]._id) : null });
});
entryRouter.post("/", async (req, res) => {
  const body = createEntrySchema.safeParse(req.body);
  if (!body.success) return fail(res, 400, "INVALID_ENTRY", "Invalid encrypted entry.");
  if (!await linkAttachments(req.session.auth!.userId, diaryIdOf(req), body.data.entryId, body.data.attachmentIds)) {
    return fail(res, 409, "ATTACHMENT_MISSING", "An attachment has not finished uploading.");
  }
  try {
    const entry = await Entry.create({ ...body.data, ownerId: req.session.auth!.userId, diaryId: diaryIdOf(req), revision: 1 });
    return res.status(201).json({ entry: publicEntry(entry) });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return fail(res, 409, "ENTRY_EXISTS", "This entry already exists.");
    }
    throw error;
  }
});
entryRouter.get("/:entryId", async (req, res) => {
  const id = entryIdSchema.safeParse(req.params.entryId);
  if (!id.success) return fail(res, 400, "INVALID_ENTRY", "Invalid entry identifier.");
  const entry = await Entry.findOne({ ownerId: req.session.auth!.userId, diaryId: diaryIdOf(req), entryId: id.data }).lean();
  if (!entry) return fail(res, 404, "ENTRY_NOT_FOUND", "Entry not found.");
  res.json({ entry: publicEntry(entry) });
});
entryRouter.patch("/:entryId", async (req, res) => {
  const id = entryIdSchema.safeParse(req.params.entryId);
  const body = updateEntrySchema.safeParse(req.body);
  if (!id.success || !body.success) return fail(res, 400, "INVALID_ENTRY", "Invalid encrypted entry.");
  const scope = { ownerId: req.session.auth!.userId, diaryId: diaryIdOf(req), entryId: id.data };
  const { expectedRevision, ...fields } = body.data;
  if (!await linkAttachments(scope.ownerId, scope.diaryId, scope.entryId, fields.attachmentIds)) {
    return fail(res, 409, "ATTACHMENT_MISSING", "An attachment has not finished uploading.");
  }
  const entry = await Entry.findOneAndUpdate({ ...scope, revision: expectedRevision },
    { $set: fields, $inc: { revision: 1 } }, { returnDocument: "after", runValidators: true }).lean();
  if (!entry) {
    return await Entry.exists(scope) ? fail(res, 409, "REVISION_CONFLICT", "This entry changed elsewhere.")
      : fail(res, 404, "ENTRY_NOT_FOUND", "Entry not found.");
  }
  res.json({ entry: publicEntry(entry) });
});
return entryRouter;
}
export const entryRouter = createEntryRouter();
