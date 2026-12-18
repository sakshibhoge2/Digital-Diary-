import { Router, type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import mongoose from "mongoose";
import { login, logout, me, register } from "../controllers/auth.controller.js";
import { getCsrfToken } from "../middleware/csrf.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { rateLimitStorage } from "../config/rate-limit-store.js";

const attempts = rateLimit({
  ...rateLimitStorage("auth-ip"),
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: { code: "TOO_MANY_ATTEMPTS", message: "Too many attempts. Please try again later." } });
  },
});

export function requireAuthDatabase(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Cache-Control", "no-store");
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ error: { code: "DATABASE_UNAVAILABLE", message: "The service is temporarily unavailable." } });
    return;
  }
  next();
}

export const authRouter = Router();
authRouter.get("/csrf", getCsrfToken);
authRouter.post("/register", attempts, register);
authRouter.post("/login", attempts, login);
authRouter.post("/logout", logout);
authRouter.get("/me", requireAuth, me);
