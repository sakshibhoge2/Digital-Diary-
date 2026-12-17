import { randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";

export function getCsrfToken(req: Request, res: Response): void {
  req.session.csrfToken ??= randomBytes(32).toString("base64url");
  res.setHeader("Cache-Control", "no-store");
  res.json({ csrfToken: req.session.csrfToken });
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) { next(); return; }
  const origin = req.get("Origin");
  const provided = req.get("X-CSRF-Token");
  const expected = req.session.csrfToken;
  if ((origin && origin !== env.CLIENT_URL) || !provided || !expected) {
    res.status(403).json({ error: { code: "CSRF_REJECTED", message: "Please refresh and try again." } });
    return;
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    res.status(403).json({ error: { code: "CSRF_REJECTED", message: "Please refresh and try again." } });
    return;
  }
  next();
}
