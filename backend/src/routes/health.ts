import { Router } from "express";
import { databaseStatus } from "../config/database.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok", service: "dear-diary-backend" });
});

healthRouter.get("/ready", async (_req, res, next) => {
  try {
    const database = await databaseStatus();
    res.status(database === "connected" ? 200 : 503).json({
      status: database === "connected" ? "ready" : "not_ready",
      database,
    });
  } catch (error) {
    next(error);
  }
});
