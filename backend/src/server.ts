import MongoStore from "connect-mongo";
import mongoose from "mongoose";
import { createApp } from "./app.js";
import { connectDatabase, DATABASE_NAME, disconnectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import { ensureUserIndexes } from "./models/user.model.js";
import { ensureVaultIndexes } from "./models/vault.model.js";
import { ensureDiaryIndexes } from "./models/diary.model.js";
import { ensureEntryIndexes } from "./models/entry.model.js";
import { initializeAuth } from "./services/auth.service.js";
import { SESSION_IDLE_MS } from "./config/session.js";

async function main() {
  if (env.MONGODB_URI) {
    try {
      await connectDatabase();
    } catch {
      console.error("Unable to connect to MongoDB. Check MONGODB_URI and Atlas access.");
      await disconnectDatabase().catch(() => {});
      process.exitCode = 1;
      return;
    }
    try {
      await ensureUserIndexes();
      await ensureVaultIndexes();
      await ensureDiaryIndexes();
      await ensureEntryIndexes();
    } catch {
      console.error("Unable to ensure the user, vault, diary and entry indexes. Check database permissions and existing duplicates.");
      await disconnectDatabase().catch(() => {});
      process.exitCode = 1;
      return;
    }
  } else {
    console.info("MongoDB is not configured. Database readiness will be unavailable.");
  }

  await initializeAuth();

  const sessionStore = env.MONGODB_URI
    ? MongoStore.create({
        client: mongoose.connection.getClient(),
        dbName: DATABASE_NAME,
        collectionName: "sessions",
        ttl: SESSION_IDLE_MS / 1000,
      })
    : undefined;
  sessionStore?.on("error", () => console.error("MongoDB session store error."));

  const app = createApp(sessionStore);
  const server = app.listen(env.PORT, () => {
    console.info(`Dear Diary backend listening on http://localhost:${env.PORT}`);
  });

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(async () => {
      try {
        await disconnectDatabase();
      } catch {
        console.error("Unable to disconnect from MongoDB cleanly.");
        process.exitCode = 1;
      }
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

main().catch(() => {
  console.error("Unable to start the Dear Diary backend.");
  process.exitCode = 1;
});
