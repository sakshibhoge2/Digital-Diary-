import cors from "cors";
import express, { type ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import session from "express-session";
import helmet from "helmet";
import { MongoError } from "mongodb";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { rateLimitStorage } from "./config/rate-limit-store.js";
import { enforceSessionLifetime, sessionMiddleware } from "./config/session.js";
import { authRouter, requireAuthDatabase } from "./routes/auth.routes.js";
import { requireCsrf } from "./middleware/csrf.js";
import { healthRouter } from "./routes/health.js";
import { vaultRouter } from "./routes/vault.routes.js";
import { diaryRouter } from "./routes/diary.routes.js";

export function createApp(sessionStore?: session.Store) {
  if (env.NODE_ENV === "production" && !sessionStore) {
    throw new Error("A persistent session store is required in production");
  }

  const app = express();
  if (env.TRUST_PROXY_HOPS > 0) app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(["/health", "/api/health"], healthRouter);
  app.use(["/api/vault", "/api/diaries"], (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
  const entryPath = /^\/diaries\/[^/]+\/entries(?:\/|$)/;
  // Autosave has its own IP and account limits so regular writing does not exhaust the general API quota.
  app.use(/^\/api\/diaries\/[^/]+\/entries(?:\/|$)/, rateLimit({
    ...rateLimitStorage("entry-ip"),
    windowMs: 15 * 60 * 1000, limit: 1200, standardHeaders: "draft-7", legacyHeaders: false,
  }));
  app.use("/api", rateLimit({
    ...rateLimitStorage("api-ip"),
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req) => entryPath.test(req.path),
  }));
  const entryJson = express.json({ limit: "720kb" });
  const diaryJson = express.json({ limit: "720kb" });
  const smallJson = express.json({ limit: "8kb" });
  const defaultJson = express.json({ limit: "100kb" });
  app.use((req, res, next) => {
    // Select exactly one parser. Subsequent parsers can reject a consumed large PATCH body.
    if (/^\/api\/diaries\/[^/]+\/entries(?:\/|$)/.test(req.path)) return entryJson(req, res, next);
    if (/^\/api\/diaries(?:\/|$)/.test(req.path)) return diaryJson(req, res, next);
    if (/^\/api\/(?:diaries|vault)(?:\/|$)/.test(req.path)) return smallJson(req, res, next);
    return defaultJson(req, res, next);
  });
  app.use(["/api/auth", "/api/vault", "/api/diaries"], requireAuthDatabase);
  app.use(sessionMiddleware(sessionStore));
  app.use(enforceSessionLifetime);
  app.use("/api", requireCsrf);
  app.use("/api/auth", authRouter);
  app.use("/api/vault", vaultRouter);
  app.use("/api/diaries", diaryRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof SyntaxError && "body" in error) {
      res.status(400).json({ error: "Invalid JSON" });
      return;
    }
    if (error?.type === "entity.too.large") {
      res.status(413).json({ error: "Request too large" });
      return;
    }
    if (error instanceof MongoError || error instanceof mongoose.mongo.MongoError) {
      res.status(503).json({ error: { code: "DATABASE_UNAVAILABLE", message: "The service is temporarily unavailable." } });
      return;
    }
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(errorHandler);
  return app;
}
