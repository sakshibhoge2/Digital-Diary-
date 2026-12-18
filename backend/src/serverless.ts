import { initializeRuntime } from "./runtime.js";
import type { ServerResponse } from "node:http";
import mongoose from "mongoose";
import { DatabaseUnavailableError, ensureDatabaseConnection, trackDatabaseRequest } from "./config/database.js";
import { DatabaseIndexError } from "./config/verify-indexes.js";

let appPromise: ReturnType<typeof initializeRuntime> | undefined;
let appClient: ReturnType<typeof mongoose.connection.getClient> | undefined;

export async function getServerlessApp(response?: ServerResponse) {
  await ensureDatabaseConnection();
  if (response?.destroyed || response?.writableEnded) throw new Error("Response closed");
  if (response) trackDatabaseRequest(response);
  const client = mongoose.connection.getClient();
  if (!appPromise || appClient !== client) {
    appClient = client;
    const pending = initializeRuntime({ existingIndexesOnly: true }).catch((error: unknown) => {
      if (appPromise === pending) { appPromise = undefined; appClient = undefined; }
      if (error instanceof DatabaseIndexError) {
        console.error("Dear Diary API initialization failed. A required database index is missing.");
      } else if (error instanceof mongoose.mongo.MongoError) {
        console.error("Dear Diary API initialization failed. MongoDB is unavailable.");
        throw new DatabaseUnavailableError();
      } else console.error("Dear Diary API initialization failed.");
      throw error;
    });
    appPromise = pending;
  }
  return appPromise;
}
