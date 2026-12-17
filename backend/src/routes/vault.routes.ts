import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { Vault } from "../models/vault.model.js";
import { User } from "../models/user.model.js";
import { clearSessionCookie } from "../config/session.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { envelopeSchema, updateEnvelopeSchema } from "../validation/vault.schema.js";
import { rateLimitStorage } from "../config/rate-limit-store.js";

function failure(res: Response, status: number, code: string, message: string) {
  return res.status(status).json({ error: { code, message } });
}

function publicEnvelope(doc: {
  encryptionVersion: number; kdfAlgorithm: string; kdfParameters: {
    memoryKiB: number; iterations: number; parallelism: number;
  }; salt: string; encryptedMasterKey: string; masterKeyIV: string;
  recoveryEncryptedMasterKey: string; recoveryIV: string; revision: number;
}) {
  return {
    encryptionVersion: doc.encryptionVersion, kdfAlgorithm: doc.kdfAlgorithm,
    kdfParameters: {
      memoryKiB: doc.kdfParameters.memoryKiB, iterations: doc.kdfParameters.iterations,
      parallelism: doc.kdfParameters.parallelism,
    },
    salt: doc.salt, encryptedMasterKey: doc.encryptedMasterKey, masterKeyIV: doc.masterKeyIV,
    recoveryEncryptedMasterKey: doc.recoveryEncryptedMasterKey, recoveryIV: doc.recoveryIV,
    revision: doc.revision,
  };
}

export const vaultRouter = Router();
vaultRouter.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
vaultRouter.use(requireAuth);
// This precondition detects a changed browser session. Ownership always comes from the session.
vaultRouter.use((req, res, next) => {
  if (["POST", "PUT"].includes(req.method) && req.get("X-Expected-Account") !== req.session.auth!.userId) {
    failure(res, 409, "ACCOUNT_CHANGED", "Your account session changed. Sign in again.");
    return;
  }
  next();
});
vaultRouter.use(rateLimit({
  ...rateLimitStorage("vault-user"),
  windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: (req) => req.session.auth!.userId,
  handler: (_req, res) => { failure(res, 429, "TOO_MANY_ATTEMPTS", "Please try again later."); },
}));
vaultRouter.use(async (req, res, next) => {
  if (await User.exists({ _id: req.session.auth!.userId })) { next(); return; }
  req.session.destroy((error) => {
    if (error) { next(error); return; }
    clearSessionCookie(res);
    failure(res, 401, "UNAUTHENTICATED", "Please sign in.");
  });
});

vaultRouter.get("/status", async (req, res) => {
  const vault = await Vault.findOne({ userId: req.session.auth!.userId }).select("revision").lean();
  res.json(vault ? { exists: true, revision: vault.revision } : { exists: false });
});

vaultRouter.post("/setup", async (req, res) => {
  const parsed = envelopeSchema.safeParse(req.body);
  if (!parsed.success) return failure(res, 400, "INVALID_ENVELOPE", "Invalid vault envelope.");
  try {
    const vault = await Vault.create({ userId: req.session.auth!.userId, ...parsed.data, revision: 1 });
    return res.status(201).json({ envelope: publicEnvelope(vault) });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return failure(res, 409, "VAULT_EXISTS", "A diary key already exists for this account.");
    }
    throw error;
  }
});

vaultRouter.get("/envelope", async (req, res) => {
  const vault = await Vault.findOne({ userId: req.session.auth!.userId }).lean();
  if (!vault) return failure(res, 404, "VAULT_NOT_FOUND", "Create your diary key first.");
  res.json({ envelope: publicEnvelope(vault) });
});

vaultRouter.put("/envelope", async (req, res) => {
  const parsed = updateEnvelopeSchema.safeParse(req.body);
  if (!parsed.success) return failure(res, 400, "INVALID_ENVELOPE", "Invalid vault envelope.");
  const { expectedRevision, envelope } = parsed.data;
  const vault = await Vault.findOneAndUpdate(
    { userId: req.session.auth!.userId, revision: expectedRevision },
    { $set: envelope, $inc: { revision: 1 } },
    { returnDocument: "after", runValidators: true },
  ).lean();
  if (!vault) return failure(res, 409, "REVISION_CONFLICT", "The diary key changed. Reload and try again.");
  res.json({ envelope: publicEnvelope(vault) });
});
