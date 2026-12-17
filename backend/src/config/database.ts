import { setServers } from "node:dns";
import mongoose from "mongoose";
import { env } from "./env.js";

export const DATABASE_NAME = "DearDiary";

export async function connectDatabase(): Promise<void> {
  if (!env.MONGODB_URI) return;

  if (env.MONGODB_DNS_SERVERS) {
    setServers(env.MONGODB_DNS_SERVERS.split(",").map((server) => server.trim()));
  }

  await mongoose.connect(env.MONGODB_URI, {
    dbName: DATABASE_NAME,
    serverSelectionTimeoutMS: 5000,
  });
}

export async function disconnectDatabase(): Promise<void> {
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
