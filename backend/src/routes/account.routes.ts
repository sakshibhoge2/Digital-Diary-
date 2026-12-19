import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { User } from "../models/user.model.js";
import { Entry } from "../models/entry.model.js";
import { Attachment, attachmentKey } from "../models/attachment.model.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { clearSessionCookie } from "../config/session.js";
import { rateLimitStorage } from "../config/rate-limit-store.js";
import { hashPassword, verifyPassword } from "../services/auth.service.js";
import { emailConfigured, parseAccountToken, queuePasswordReset, sendAccountMessage, type EmailKind } from "../services/account-email.js";
import { revokeAllSessions, revokeSession, sessionHandle } from "../services/account-sessions.js";
import { accountStorage, cleanupCutoff } from "../services/account-storage.js";
import { deleteAccountData } from "../services/account-deletion.js";
import { currentPassword, defaultPreferences, emailAddress, newPassword, preferencesSchema, profileSchema } from "../validation/account.schema.js";
import { diaryIdSchema } from "../validation/diary.schema.js";

export const accountRouter = Router();
const fail = (res: Response, status: number, code: string, message: string) =>
  res.status(status).json({ error: { code, message } });
const invalid = (res: Response) => fail(res, 400, "VALIDATION_ERROR", "Check your entries and try again.");
const owner = (req: Request) => req.session.auth!.userId;
const limit = (name: string, count: number) => rateLimit({
  ...rateLimitStorage("account-" + name), windowMs: 15 * 60_000, limit: count, standardHeaders: "draft-7", legacyHeaders: false,
  handler: (_req, res) => { fail(res, 429, "TOO_MANY_ATTEMPTS", "Too many attempts. Please try again later."); },
});
const publicLimit = limit("email-ip", 10);
const passwordLimit = limit("password-ip", 15);
const emailInput = z.object({ email: emailAddress }).strict();
const tokenInput = z.object({ token: z.string().max(100) }).strict();
const active = { accountState: { $ne: "deleting" as const } };
const reauthWindow = 5 * 60_000;
const emailUnavailable = (res: Response) => fail(res, 503, "EMAIL_DELIVERY_UNAVAILABLE",
  "Email delivery is not configured. Email recovery is unavailable.");

// This public capability contains no account information or provider credentials.
accountRouter.get("/email-status", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ emailConfigured: emailConfigured() });
});

// Public endpoints deliberately return the same response for unknown accounts.
accountRouter.post("/forgot-password", publicLimit, async (req, res) => {
  const input = emailInput.safeParse(req.body);
  if (!input.success) return invalid(res);
  if (!emailConfigured()) return emailUnavailable(res);
  queuePasswordReset(input.data.email);
  res.json({ message: "If the address belongs to an account, a reset link will be sent when email is configured." });
});
accountRouter.post("/verify-email", publicLimit, async (req, res) => {
  const input = tokenInput.safeParse(req.body);
  if (!input.success) return invalid(res);
  const kind: EmailKind = req.query.change === "1" ? "change" : "verify";
  const token = parseAccountToken(kind, input.data.token);
  if (!token) return fail(res, 400, "INVALID_LINK", "This link is invalid or expired.");
  try {
    const update = kind === "change"
      ? [{ $set: { email: "$emailChangeToken.email", isEmailVerified: true } },
        { $unset: ["emailChangeToken", "verificationToken", "resetToken"] }]
      : { $set: { isEmailVerified: true }, $unset: { verificationToken: 1 } };
    const user = await User.findOneAndUpdate({ _id: token.userId, ...active,
      [token.field + ".hash"]: token.hash, [token.field + ".expiresAt"]: { $gt: new Date() } }, update,
      { updatePipeline: Array.isArray(update) });
    if (!user) return fail(res, 400, "INVALID_LINK", "This link is invalid or expired.");
    res.json({ verified: true });
  } catch (error) {
    if (typeof error === "object" && error && "code" in error && error.code === 11000)
      return fail(res, 409, "EMAIL_UNAVAILABLE", "This email address is unavailable.");
    throw error;
  }
});
accountRouter.post("/reset-password", passwordLimit, async (req, res) => {
  const input = newPassword.safeParse({ password: req.body?.password, confirmPassword: req.body?.confirmPassword });
  const token = typeof req.body?.token === "string" ? parseAccountToken("reset", req.body.token) : null;
  if (!input.success || !token || Object.keys(req.body ?? {}).some((k) => !["token", "password", "confirmPassword"].includes(k))) return invalid(res);
  const filter = { _id: token.userId, ...active, "resetToken.hash": token.hash, "resetToken.expiresAt": { $gt: new Date() } };
  if (!await User.exists(filter)) return fail(res, 400, "INVALID_LINK", "This link is invalid or expired.");
  const passwordHash = await hashPassword(input.data.password);
  const result = await User.updateOne(filter, { $set: { passwordHash, accountSessions: [] },
    $inc: { sessionVersion: 1 }, $unset: { resetToken: 1, emailChangeToken: 1 } });
  if (!result.modifiedCount) return fail(res, 400, "INVALID_LINK", "This link is invalid or expired.");
  res.json({ reset: true });
});

accountRouter.use(requireAuth);
accountRouter.use((req, res, next) => {
  const expected = req.get("X-Expected-Account");
  if ((expected && expected !== owner(req)) || (!["GET", "HEAD"].includes(req.method) && expected !== owner(req)))
    return fail(res, 409, "ACCOUNT_CHANGED", "Your account session changed. Sign in again.");
  next();
});
accountRouter.get("/", async (req, res) => {
  const user = await User.findById(owner(req)).select("+profileCipher").lean();
  if (!user) return fail(res, 401, "UNAUTHENTICATED", "Please sign in.");
  res.json({ profile: { fullName: user.fullName, email: user.email, verified: user.isEmailVerified,
    createdAt: user.createdAt, cipher: user.profileCipher ?? null, lastBackupAt: user.lastBackupAt ?? null },
    preferences: { ...defaultPreferences, ...user.accountPreferences }, emailConfigured: emailConfigured() });
});
accountRouter.patch("/profile", async (req, res) => {
  const input = profileSchema.safeParse(req.body);
  if (!input.success) return invalid(res);
  const update: Record<string, unknown> = { fullName: input.data.fullName };
  if (input.data.profileCipher !== undefined) update.profileCipher = input.data.profileCipher;
  await User.updateOne({ _id: owner(req), ...active }, { $set: update });
  res.json({ saved: true });
});
accountRouter.put("/preferences", async (req, res) => {
  const input = preferencesSchema.safeParse(req.body);
  if (!input.success) return invalid(res);
  await User.updateOne({ _id: owner(req), ...active }, { $set: { accountPreferences: input.data } });
  res.json({ preferences: input.data });
});
accountRouter.post("/resend-verification", publicLimit, async (req, res) => {
  if (!emailConfigured()) return emailUnavailable(res);
  const user = await User.findById(owner(req)).lean();
  if (user?.isEmailVerified) return res.json({ delivery: "already-verified" });
  const delivery = await sendAccountMessage(owner(req), "verify");
  res.json({ delivery });
});
accountRouter.post("/change-email", publicLimit, async (req, res) => {
  if (!emailConfigured()) return emailUnavailable(res);
  const input = z.object({ email: emailAddress, currentPassword: z.string().min(1).max(1024) }).strict().safeParse(req.body);
  if (!input.success) return invalid(res);
  const user = await User.findById(owner(req)).select("+passwordHash");
  if (!user || !await verifyPassword(user.passwordHash, input.data.currentPassword))
    return fail(res, 403, "INVALID_PASSWORD", "The current password is incorrect.");
  if (await User.exists({ email: input.data.email })) return fail(res, 409, "EMAIL_UNAVAILABLE", "This email address is unavailable.");
  const delivery = await sendAccountMessage(owner(req), "change", input.data.email, user.passwordHash);
  res.json({ delivery });
});
accountRouter.post("/change-password", passwordLimit, async (req, res) => {
  const input = z.object({ currentPassword: z.string().min(1).max(1024), password: z.string(), confirmPassword: z.string() }).strict().safeParse(req.body);
  if (!input.success || !newPassword.safeParse({ password: input.data.password, confirmPassword: input.data.confirmPassword }).success) return invalid(res);
  const user = await User.findById(owner(req)).select("+passwordHash +sessionVersion +accountSessions");
  if (!user || !await verifyPassword(user.passwordHash, input.data.currentPassword))
    return fail(res, 403, "INVALID_PASSWORD", "The current password is incorrect.");
  const handle = sessionHandle(req.sessionID);
  const current = user.accountSessions?.find((s) => s.handle === handle && !s.revokedAt);
  if (!current) return fail(res, 401, "UNAUTHENTICATED", "Please sign in.");
  const passwordHash = await hashPassword(input.data.password);
  const updated = await User.findOneAndUpdate({ _id: owner(req), ...active, passwordHash: user.passwordHash,
    "accountSessions": { $elemMatch: { handle, revokedAt: { $exists: false } } } },
  { $set: { passwordHash, accountSessions: [current.toObject()] }, $inc: { sessionVersion: 1 },
    $unset: { resetToken: 1, emailChangeToken: 1 } },
  { returnDocument: "after" }).select("+sessionVersion");
  if (!updated) return fail(res, 409, "ACCOUNT_CHANGED", "Your account changed. Sign in again.");
  req.session.auth!.version = updated.sessionVersion ?? 1;
  req.session.auth!.reauthenticatedAt = Date.now();
  await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
  res.json({ changed: true });
});
accountRouter.get("/sessions", async (req, res) => {
  const user = await User.findById(owner(req)).select("+accountSessions").lean();
  const current = sessionHandle(req.sessionID);
  res.json({ sessions: (user?.accountSessions ?? []).filter((s) => !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now())
    .map((s) => ({ ...s, current: s.handle === current })).map(({ handle, browser, os, device, createdAt, lastSeenAt, current: isCurrent }) =>
      ({ handle, browser, os, device, createdAt, lastSeenAt, current: isCurrent })) });
});
accountRouter.post("/sessions/revoke", async (req, res) => {
  const input = z.object({ scope: z.enum(["one", "others", "all"]), handle: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict().safeParse(req.body);
  if (!input.success || (input.data.scope === "one" && !input.data.handle)) return invalid(res);
  const current = sessionHandle(req.sessionID);
  if (input.data.scope === "one") {
    const result = await revokeSession(owner(req), input.data.handle!);
    if (!result.matchedCount) return fail(res, 404, "SESSION_NOT_FOUND", "Session not found.");
    if (input.data.handle !== current) return res.json({ signedOut: false });
  } else if (input.data.scope === "others") {
    const user = await User.findOne({ _id: owner(req), "accountSessions.handle": current }).select("+accountSessions");
    const record = user?.accountSessions?.find((s) => s.handle === current && !s.revokedAt);
    if (!record) return fail(res, 401, "UNAUTHENTICATED", "Please sign in.");
    const updated = await User.findOneAndUpdate({ _id: owner(req), ...active,
      accountSessions: { $elemMatch: { handle: current, revokedAt: { $exists: false } } } },
    { $set: { accountSessions: [record.toObject()] }, $inc: { sessionVersion: 1 } },
    { returnDocument: "after" }).select("+sessionVersion");
    if (!updated) return fail(res, 409, "ACCOUNT_CHANGED", "Your account changed. Sign in again.");
    req.session.auth!.version = updated.sessionVersion ?? 1;
    await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
    return res.json({ signedOut: false });
  } else await revokeAllSessions(owner(req));
  await new Promise<void>((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
  clearSessionCookie(res);
  res.json({ signedOut: true });
});
accountRouter.get("/storage", async (req, res) => res.json(await accountStorage(owner(req))));
accountRouter.get("/unused-attachments", async (req, res) => {
  const rows = await Attachment.find({ ownerId: owner(req), linked: false, abandonedAt: { $lt: cleanupCutoff() } })
    .select("attachmentId diaryId entryId abandonedAt").sort({ _id: 1 }).limit(100).lean();
  res.json({ attachments: rows.map(({ attachmentId, diaryId, entryId, abandonedAt }) => ({ attachmentId, diaryId, entryId, abandonedAt })), limit: 100 });
});
accountRouter.post("/cleanup-attachment", async (req, res) => {
  const input = z.object({ diaryId: diaryIdSchema, entryId: diaryIdSchema, attachmentId: diaryIdSchema, confirmed: z.literal(true) }).strict().safeParse(req.body);
  if (!input.success) return invalid(res);
  const { diaryId, entryId, attachmentId } = input.data, ownerId = owner(req);
  if (await Entry.exists({ ownerId, diaryId, entryId, attachmentIds: attachmentId }))
    return fail(res, 409, "ATTACHMENT_REFERENCED", "This attachment is still referenced.");
  const result = await Attachment.deleteOne({ _id: attachmentKey(ownerId, diaryId, entryId, attachmentId), ownerId,
    linked: false, abandonedAt: { $lt: cleanupCutoff() } });
  if (!result.deletedCount) return fail(res, 409, "ATTACHMENT_REFERENCED", "This attachment cannot be removed.");
  res.json({ removed: true });
});
accountRouter.post("/backup-completed", async (req, res) => {
  await User.updateOne({ _id: owner(req), ...active }, { $set: { lastBackupAt: new Date() } });
  res.json({ recorded: true });
});
accountRouter.post("/reauth", passwordLimit, async (req, res) => {
  const input = currentPassword.safeParse(req.body);
  if (!input.success) return invalid(res);
  const user = await User.findById(owner(req)).select("+passwordHash");
  if (!user || !await verifyPassword(user.passwordHash, input.data.currentPassword))
    return fail(res, 403, "INVALID_PASSWORD", "The current password is incorrect.");
  req.session.auth!.reauthenticatedAt = Date.now();
  await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
  res.json({ reauthenticated: true });
});
accountRouter.post("/delete", passwordLimit, async (req, res) => {
  if (req.body?.confirmation !== "DELETE MY ACCOUNT" || Object.keys(req.body ?? {}).length !== 1) return invalid(res);
  if (!req.session.auth?.reauthenticatedAt || Date.now() - req.session.auth.reauthenticatedAt > reauthWindow)
    return fail(res, 403, "REAUTH_REQUIRED", "Confirm your password again before deleting.");
  const result = await deleteAccountData(owner(req));
  if (result === "busy") return fail(res, 409, "ACCOUNT_BUSY", "An existing save is finishing. Retry deletion shortly.");
  await new Promise<void>((resolve, reject) => req.session.destroy((error) => error ? reject(error) : resolve()));
  clearSessionCookie(res);
  res.json({ deleted: true });
});
