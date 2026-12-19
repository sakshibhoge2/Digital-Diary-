import { createHash, randomBytes } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { env, isServerless } from "../config/env.js";
import { User } from "../models/user.model.js";

export type EmailKind = "verify" | "change" | "reset";
type Message = { from: string; to: string; subject: string; html: string; text: string };
type Transport = (message: Message) => Promise<void>;
let testTransport: Transport | undefined;
const testTasks = new Set<Promise<void>>();
export function setTestEmailTransport(transport?: Transport) {
  if (env.NODE_ENV !== "test") throw new Error("Test transport is unavailable.");
  testTransport = transport;
}
export async function drainTestEmailTasks() {
  if (env.NODE_ENV !== "test") throw new Error("Test transport is unavailable.");
  await Promise.all(testTasks);
}
const labels = {
  verify: ["Verify your Dear Diary email", "Verify email", "24 hours"],
  change: ["Confirm your new Dear Diary email", "Confirm new email", "1 hour"],
  reset: ["Reset your Dear Diary login password", "Reset login password", "30 minutes"],
} as const;
const fields = { verify: "verificationToken", change: "emailChangeToken", reset: "resetToken" } as const;
const lifetime = { verify: 24 * 60 * 60_000, change: 60 * 60_000, reset: 30 * 60_000 };
const digest = (kind: EmailKind, value: string) => createHash("sha256").update(kind + ":" + value).digest("hex");
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function accountEmailTemplate(kind: EmailKind, link: string, to: string): Message {
  const [subject, action, expires] = labels[kind];
  const note = kind === "reset" ? "Your vault passphrase or recovery key is still required to access encrypted memories." :
    "If you did not request this, you can safely ignore this message.";
  const text = `Dear Diary\n\n${subject}\n${action}: ${link}\nThis link expires in ${expires}.\n${note}\n`;
  const html = `<!doctype html><html><body style="margin:0;background:#382016;color:#41271b;font-family:Georgia,serif"><div style="max-width:520px;margin:32px auto;padding:32px;background:#f5e6c8;border:2px solid #ad8542"><p style="letter-spacing:4px;color:#775035">DEAR DIARY</p><h1 style="font-weight:normal">${escape(subject)}</h1><p><a style="display:inline-block;padding:12px 20px;background:#56301e;color:#fff4dc" href="${escape(link)}">${escape(action)}</a></p><p>This link expires in ${expires}.</p><p>${escape(note)}</p><p>With care,<br>Dear Diary</p></div></body></html>`;
  return { from: env.EMAIL_FROM, to, subject, html, text };
}
async function deliver(message: Message) {
  if (testTransport) return testTransport(message);
  if (env.NODE_ENV === "test") throw new Error("External email is disabled in tests.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ ...message, to: [message.to] }), signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Email delivery failed.");
}
export function emailConfigured() { return !!testTransport || !!(env.RESEND_API_KEY && env.EMAIL_FROM && env.NODE_ENV !== "test"); }
// Keep account lookup and delivery off the response path so an address's
// existence cannot be inferred from the provider's response time.
export function queuePasswordReset(email: string): void {
  const task = (async () => {
    if (!emailConfigured()) return;
    const user = await User.findOne({ email, accountState: { $ne: "deleting" } }).select("_id").lean();
    if (user) await sendAccountMessage(String(user._id), "reset");
  })().catch(() => { /* The public response is identical for every address. */ });
  if (env.NODE_ENV === "test") {
    testTasks.add(task);
    void task.then(() => testTasks.delete(task));
    return;
  }
  if (isServerless) waitUntil(task);
}
export async function sendAccountMessage(userId: string, kind: EmailKind, newEmail?: string, verifiedPasswordHash?: string): Promise<"sent" | "unconfigured" | "failed"> {
  if (!emailConfigured()) return "unconfigured";
  const user = await User.findById(userId).select("+passwordHash").lean();
  if (!user || user.accountState === "deleting") return "failed";
  const to = newEmail ?? user.email;
  const raw = randomBytes(32).toString("base64url");
  const field = fields[kind];
  const token = { hash: digest(kind, raw), expiresAt: new Date(Date.now() + lifetime[kind]), ...(kind === "change" ? { email: to } : {}) };
  if (verifiedPasswordHash && verifiedPasswordHash !== user.passwordHash) return "failed";
  const saved = await User.updateOne({ _id: userId, email: user.email, passwordHash: user.passwordHash,
    accountState: { $ne: "deleting" } }, { $set: { [field]: token } });
  if (!saved.matchedCount) return "failed";
  // Fragments are never sent to the web server or included in referrers.
  const link = env.CLIENT_URL + "/account/action#type=" + kind + "&token=" + encodeURIComponent(userId + "." + raw);
  try { await deliver(accountEmailTemplate(kind, link, to)); return "sent"; }
  catch {
    await User.updateOne({ _id: userId, [field + ".hash"]: token.hash }, { $unset: { [field]: 1 } });
    return "failed";
  }
}
export function parseAccountToken(kind: EmailKind, token: string) {
  const match = /^([a-f\d]{24})\.([A-Za-z0-9_-]{43})$/i.exec(token);
  return match ? { userId: match[1]!, hash: digest(kind, match[2]!), field: fields[kind] } : null;
}
