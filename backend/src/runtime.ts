import MongoStore from "connect-mongo";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { connectDatabase, DATABASE_NAME } from "./config/database.js";
import { env } from "./config/env.js";
import { SESSION_IDLE_MS } from "./config/session.js";
import { verifyExistingIndexes } from "./config/verify-indexes.js";
import { ensureUserIndexes } from "./models/user.model.js";
import { ensureVaultIndexes } from "./models/vault.model.js";
import { ensureDiaryIndexes } from "./models/diary.model.js";
import { ensureEntryIndexes } from "./models/entry.model.js";
import { initializeAuth } from "./services/auth.service.js";

export async function initializeRuntime(options: { existingIndexesOnly?: boolean } = {}) {
  if (env.MONGODB_URI) {
    await connectDatabase();
    if (options.existingIndexesOnly) {
      await verifyExistingIndexes();
    } else {
      await ensureUserIndexes();
      await ensureVaultIndexes();
      await ensureDiaryIndexes();
      await ensureEntryIndexes();
    }
  }
  await initializeAuth();
  const sessionStore = env.MONGODB_URI
    ? MongoStore.create({
        client: mongoose.connection.getClient(),
        dbName: DATABASE_NAME,
        collectionName: "sessions",
        ttl: SESSION_IDLE_MS / 1000,
        autoRemove: options.existingIndexesOnly ? "disabled" : "native",
      })
    : undefined;
  sessionStore?.on("error", () => console.error("MongoDB session store error."));
  return createApp(sessionStore);
}
