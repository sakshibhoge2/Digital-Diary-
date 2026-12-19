import session from "express-session";
import { randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "./env.js";
import { createAccountSession } from "../services/account-sessions.js";

declare module "express-session" {
  interface SessionData {
    auth?: { userId: string; authenticatedAt: number; version?: number; reauthenticatedAt?: number };
    csrfToken?: string;
  }
}

export const SESSION_COOKIE = "deardiary.sid";
export const SESSION_IDLE_MS = 30 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
export const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: env.NODE_ENV === "production",
  path: "/",
};

export function sessionMiddleware(store?: session.Store) {
  return session({
    name: SESSION_COOKIE,
    secret: env.SESSION_SECRET,
    ...(store ? { store } : {}),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { ...cookieOptions, maxAge: SESSION_IDLE_MS },
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieOptions);
}

export function enforceSessionLifetime(req: Request, res: Response, next: NextFunction): void {
  const auth = req.session.auth;
  if (!auth) { next(); return; }
  const now = Date.now();
  if (now - auth.authenticatedAt >= SESSION_ABSOLUTE_MS) {
    req.session.regenerate((error) => {
      if (error) { next(error); return; }
      clearSessionCookie(res);
      next();
    });
    return;
  }
  // The rolling cookie and the store's expiry/touch enforce the idle timeout.
  // Avoid rewriting the session on every request after a concurrent logout.
  next();
}

export function establishSession(req: Request, userId: string, passwordHash?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => {
      if (error) { reject(error); return; }
      const now = Date.now();
      void createAccountSession(req, userId, now, passwordHash).then((version) => {
        req.session.auth = { userId, authenticatedAt: now, version };
        req.session.csrfToken = randomBytes(32).toString("base64url");
        req.session.save((saveError) => saveError ? reject(saveError) : resolve());
      }).catch(reject);
    });
  });
}
