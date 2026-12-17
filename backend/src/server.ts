import { disconnectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import { initializeRuntime } from "./runtime.js";

async function main() {
  if (!env.MONGODB_URI) {
    console.info("MongoDB is not configured. Database readiness will be unavailable.");
  }
  const app = await initializeRuntime();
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

main().catch(async () => {
  console.error("Unable to start the Dear Diary backend. Check the server configuration and database access.");
  await disconnectDatabase().catch(() => {});
  process.exitCode = 1;
});
