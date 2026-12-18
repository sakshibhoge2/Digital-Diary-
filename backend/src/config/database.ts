import { setServers } from "node:dns";
import type { ServerResponse } from "node:http";
import mongoose from "mongoose";
import { env, isServerless } from "./env.js";

export const DATABASE_NAME = "DearDiary";
let connectionPromise: Promise<void> | undefined;
let readinessPromise: Promise<void> | undefined;
let activeRequests = 0;
const idleWaiters = new Set<() => void>();

export class DatabaseUnavailableError extends Error {
  readonly code = "DATABASE_UNAVAILABLE";
  constructor() { super("The database is temporarily unavailable."); }
}

function isTransientConnectionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return ["MongoNetworkError", "MongoNetworkTimeoutError", "MongoServerSelectionError",
    "MongooseServerSelectionError", "MongoNotConnectedError", "MongoTopologyClosedError",
    "MongoClientClosedError", "MongoPoolClosedError", "MongoConnectionClosedError",
    "MongoOperationTimeoutError", "MongoPoolClearedError", "MongoStalePrimaryError"].includes(error.name) ||
    ("code" in error && [6, 7, 89, 91, 189, 9001, 10107, 11600, 11602, 13435, 13436].includes(Number(error.code)));
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Keep the shared client alive until requests, including session saves, finish.
export function trackDatabaseRequest(response: ServerResponse): void {
  activeRequests++;
  const release = () => {
    response.off("finish", release);
    response.off("close", release);
    if (--activeRequests === 0) for (const resolve of idleWaiters) resolve();
  };
  response.once("finish", release);
  response.once("close", release);
}

export function waitForIdleRequests(): Promise<void> {
  if (!activeRequests) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); idleWaiters.delete(done); resolve(); };
    const timer = setTimeout(() => { idleWaiters.delete(done); reject(new DatabaseUnavailableError()); }, 5000);
    idleWaiters.add(done);
  });
}

export async function connectDatabase(): Promise<void> {
  if (!env.MONGODB_URI) return;
  if (mongoose.connection.readyState === 1) return;
  if (connectionPromise) return connectionPromise;

  if (env.NODE_ENV !== "production" && !isServerless && env.MONGODB_DNS_SERVERS) {
    setServers(env.MONGODB_DNS_SERVERS.split(",").map((server) => server.trim()));
  }

  connectionPromise = mongoose.connect(env.MONGODB_URI, {
    dbName: DATABASE_NAME, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
    ...(isServerless ? { maxPoolSize: 5, minPoolSize: 0, maxIdleTimeMS: 60_000 } : {}),
  }).then(() => {}).finally(() => { connectionPromise = undefined; });
  return connectionPromise;
}

// A cached Express app can outlive a usable driver connection after a function
// is frozen. Share the probe/recovery across requests and clear it on failure.
export function ensureDatabaseConnection(): Promise<void> {
  if (readinessPromise) return readinessPromise;
  readinessPromise = (async () => {
    if (!env.MONGODB_URI) throw new DatabaseUnavailableError();
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (mongoose.connection.readyState !== 1) await waitForIdleRequests();
        await connectDatabase();
        if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
          throw Object.assign(new Error("Connection is not ready"), { name: "MongoNotConnectedError" });
        }
        await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 5000 });
        return;
      } catch (error) {
        if (attempt === 2 || !isTransientConnectionError(error)) throw new DatabaseUnavailableError();
        // First let the driver recover its pool. If the next probe still fails,
        // replace the client; the serverless app will also replace its session store.
        if (attempt === 1 || mongoose.connection.readyState !== 1) {
          await waitForIdleRequests();
          await mongoose.disconnect();
        }
        await pause(150 * (attempt + 1));
      }
    }
  })().catch(() => { throw new DatabaseUnavailableError(); })
    .finally(() => { readinessPromise = undefined; });
  return readinessPromise;
}

export async function disconnectDatabase(): Promise<void> {
  connectionPromise = undefined;
  readinessPromise = undefined;
  await mongoose.disconnect();
}

export async function databaseStatus(): Promise<"not_configured" | "disconnected" | "connected"> {
  if (!env.MONGODB_URI) return "not_configured";
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return "disconnected";

  try {
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 5000 });
    return "connected";
  } catch {
    return "disconnected";
  }
}
