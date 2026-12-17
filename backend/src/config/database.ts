import { setServers } from "node:dns";
import mongoose from "mongoose";
import { env, isServerless } from "./env.js";

export const DATABASE_NAME = "DearDiary";
let connectionPromise: Promise<void> | undefined;

export async function connectDatabase(): Promise<void> {
  if (!env.MONGODB_URI) return;
  if (mongoose.connection.readyState === 1) return;
  if (connectionPromise) return connectionPromise;

  if (env.NODE_ENV !== "production" && !isServerless && env.MONGODB_DNS_SERVERS) {
    setServers(env.MONGODB_DNS_SERVERS.split(",").map((server) => server.trim()));
  }

  connectionPromise = mongoose.connect(env.MONGODB_URI, {
    dbName: DATABASE_NAME, serverSelectionTimeoutMS: 5000,
    ...(isServerless ? { maxPoolSize: 5, minPoolSize: 0 } : {}),
  }).then(() => {}).finally(() => { connectionPromise = undefined; });
  return connectionPromise;
}

export async function disconnectDatabase(): Promise<void> {
  connectionPromise = undefined;
  await mongoose.disconnect();
}

export async function databaseStatus(): Promise<"not_configured" | "disconnected" | "connected"> {
  if (!env.MONGODB_URI) return "not_configured";
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return "disconnected";

  try {
    await mongoose.connection.db.command({ ping: 1 });
    return "connected";
  } catch {
    return "disconnected";
  }
}
