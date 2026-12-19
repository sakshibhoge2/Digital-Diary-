import type { NextFunction, Request, Response } from "express";
import { validateAccountSession } from "../services/account-sessions.js";

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.session.auth || !await validateAccountSession(req)) {
    res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "Please sign in." } });
    return;
  }
  next();
}
