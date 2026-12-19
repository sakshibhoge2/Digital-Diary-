import { createHmac } from "node:crypto";
import type { Request } from "express";
import { env } from "../config/env.js";
import { User } from "../models/user.model.js";

export const ACCOUNT_SESSION_LIFETIME = 12 * 60 * 60 * 1000;
type SessionRecord = {
  handle: string; browser: string; os: string; device: string;
  createdAt: Date; lastSeenAt: Date; expiresAt: Date; revokedAt?: Date;
};
type SessionUser = { sessionVersion?: number; accountSessions?: SessionRecord[]; accountState?: string };

export function sessionHandle(id: string): string {
  return createHmac("sha256", env.SESSION_SECRET).update("account-session:" + id).digest("hex");
}
export function deviceInfo(agent: string) {
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" :
    /(?:Chrome|CriOS)\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Unknown browser";
  const os = /Android/.test(agent) ? "Android" : /(?:iPhone|iPad|iPod)/.test(agent) ? "iOS" :
    /Windows/.test(agent) ? "Windows" : /Mac OS X|Macintosh/.test(agent) ? "macOS" :
      /Linux/.test(agent) ? "Linux" : "Unknown OS";
  const device = /iPad|Tablet/.test(agent) ? "Tablet" : /Mobile|iPhone|iPod|Android/.test(agent) ? "Mobile" : "Computer";
  return { browser, os, device };
}
const versionFilter = (version: number) => version === 0
  ? { $or: [{ sessionVersion: 0 }, { sessionVersion: { $exists: false } }] }
  : { sessionVersion: version };

export async function createAccountSession(req: Request, userId: string, started: number, passwordHash?: string): Promise<number> {
  const user = await User.findById(userId).select("+sessionVersion +accountSessions accountState").lean();
  if (!user) throw new Error("Account unavailable.");
  const version = user.sessionVersion ?? 0;
  const handle = sessionHandle(req.sessionID);
  const record: SessionRecord = { handle, ...deviceInfo(req.get("user-agent") ?? ""),
    createdAt: new Date(started), lastSeenAt: new Date(), expiresAt: new Date(started + ACCOUNT_SESSION_LIFETIME) };
  // Drop only expired records. A revoked record stays until its cookie expires.
  const result = await User.updateOne({ _id: userId, ...versionFilter(version), ...(passwordHash ? { passwordHash } : {}),
    $expr: { $lt: [{ $size: { $filter: { input: { $ifNull: ["$accountSessions", []] },
      as: "s", cond: { $gt: ["$$s.expiresAt", "$$NOW"] } } } }, 50] } },
  [{ $set: { accountSessions: { $concatArrays: [
    { $filter: { input: { $ifNull: ["$accountSessions", []] }, as: "s", cond: { $gt: ["$$s.expiresAt", "$$NOW"] } } },
    [record],
  ] } } }], { updatePipeline: true });
  if (result.modifiedCount !== 1) throw new Error("Unable to establish session.");
  return version;
}

export async function validateAccountSession(req: Request): Promise<boolean> {
  const auth = req.session.auth;
  if (!auth || !/^[a-f\d]{24}$/i.test(auth.userId)) return false;
  let user = await User.findById(auth.userId).select("+sessionVersion +accountSessions accountState").lean() as SessionUser | null;
  if (!user || (auth.version ?? 0) !== (user.sessionVersion ?? 0)) return false;
  const handle = sessionHandle(req.sessionID);
  // Register pre-Phase-20 sessions once, while their original version remains valid.
  if (auth.version === undefined && !(user.accountSessions ?? []).some((s) => s.handle === handle)) {
    try { await createAccountSession(req, auth.userId, auth.authenticatedAt); } catch { return false; }
    user = await User.findById(auth.userId).select("+sessionVersion +accountSessions accountState").lean() as SessionUser | null;
    if (!user || (user.sessionVersion ?? 0) !== 0) return false;
  }
  if (auth.version === undefined) auth.version = 0;
  const record = user.accountSessions?.find((s) => s.handle === handle);
  if (!record || record.revokedAt || new Date(record.expiresAt).getTime() <= Date.now()) return false;
  if (Date.now() - new Date(record.lastSeenAt).getTime() >= 60_000) {
    await User.updateOne({ _id: auth.userId, "accountSessions.handle": handle },
      { $set: { "accountSessions.$.lastSeenAt": new Date() } });
  }
  if (user.accountState === "deleting" && !/^\/api\/(?:account\/(?:reauth|delete)|auth\/(?:me|logout))$/.test(req.originalUrl.split("?")[0] ?? "")) return false;
  return true;
}

export async function revokeSession(userId: string, handle: string) {
  return User.updateOne({ _id: userId, "accountSessions.handle": handle },
    { $set: { "accountSessions.$.revokedAt": new Date() } });
}
export async function revokeAllSessions(userId: string) {
  const user = await User.findByIdAndUpdate(userId, { $inc: { sessionVersion: 1 }, $set: { accountSessions: [] } },
    { returnDocument: "after" }).select("+sessionVersion").lean();
  if (!user) throw new Error("Account unavailable.");
  return user.sessionVersion ?? 1;
}
