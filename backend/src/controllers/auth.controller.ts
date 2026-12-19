import type { Request, Response } from "express";
import { clearSessionCookie, establishSession, SESSION_ABSOLUTE_MS, SESSION_IDLE_MS } from "../config/session.js";
import { findSafeUser, loginUser, registerUser, safeUser } from "../services/auth.service.js";
import { loginSchema, registerSchema } from "../validators/auth.validator.js";
import { sendAccountMessage } from "../services/account-email.js";
import { revokeSession, sessionHandle } from "../services/account-sessions.js";

function unavailable(res: Response): void {
  res.status(503).json({ error: { code: "SERVICE_UNAVAILABLE", message: "The service is temporarily unavailable." } });
}

function validationError(res: Response, issues: { path: PropertyKey[] }[]): void {
  const messages: Record<string, string> = {
    fullName: "Enter your full name.",
    email: "Enter a valid email address.",
    password: "Use at least 15 characters.",
    confirmPassword: "Passwords do not match.",
  };
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "");
    if (messages[key]) fields[key] = messages[key];
  }
  res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Check the highlighted fields.", fields } });
}

export async function register(req: Request, res: Response): Promise<void> {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) { validationError(res, parsed.error.issues); return; }
  try {
    const user = await registerUser(parsed.data);
    await establishSession(req, user._id.toString(), user.passwordHash);
    const emailDelivery = await sendAccountMessage(user._id.toString(), "verify").catch(() => "failed" as const);
    res.status(201).json({ user: safeUser(user), emailDelivery });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      res.status(409).json({ error: { code: "EMAIL_UNAVAILABLE", message: "Unable to create an account with this email." } });
      return;
    }
    unavailable(res);
  }
}

export async function login(req: Request, res: Response): Promise<void> {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) { validationError(res, parsed.error.issues); return; }
  try {
    const user = await loginUser(parsed.data);
    if (!user) {
      res.status(401).json({ error: { code: "INVALID_CREDENTIALS", message: "Invalid login credentials." } });
      return;
    }
    await establishSession(req, user._id.toString(), user.passwordHash);
    res.json({ user: safeUser(user) });
  } catch { unavailable(res); }
}

export async function me(req: Request, res: Response): Promise<void> {
  try {
    const user = await findSafeUser(req.session.auth!.userId);
    if (!user) {
      req.session.destroy(() => {});
      clearSessionCookie(res);
      res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "Please sign in." } });
      return;
    }
    res.json({
      user: safeUser(user),
      sessionExpiresAt: Math.min(req.session.auth!.authenticatedAt + SESSION_ABSOLUTE_MS, Date.now() + SESSION_IDLE_MS),
    });
  } catch { unavailable(res); }
}

export async function logout(req: Request, res: Response): Promise<void> {
  if (req.session.auth) await revokeSession(req.session.auth.userId, sessionHandle(req.sessionID));
  req.session.destroy((error) => {
    if (error) { unavailable(res); return; }
    clearSessionCookie(res);
    res.status(204).end();
  });
}
