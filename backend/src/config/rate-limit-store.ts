import { createHmac } from "node:crypto";
import type { Options, Store } from "express-rate-limit";
import mongoose from "mongoose";
import { env, isServerless } from "./env.js";

type Counter = { _id: string; session: string; expires: Date; rateLimitHits: number };

// Use the existing sessions collection and its expiry index across function instances.
// The reserved ID prefix cannot occur in express-session's generated IDs.
export class MongoRateLimitStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;
  private windowMs = 15 * 60 * 1000;

  constructor(scope: string) { this.prefix = `rate:${scope}:`; }

  init(options: Options) { this.windowMs = options.windowMs; }

  private id(key: string) {
    return this.prefix + createHmac("sha256", env.SESSION_SECRET).update(key).digest("hex");
  }

  private collection() {
    if (!mongoose.connection.db) throw new Error("Rate limit store unavailable");
    return mongoose.connection.db.collection<Counter>("sessions");
  }

  async increment(key: string) {
    const id = this.id(key);
    const expired = { $lte: [{ $ifNull: ["$expires", new Date(0)] }, "$$NOW"] };
    const update = [{ $set: {
      expires: { $cond: [expired, { $add: ["$$NOW", this.windowMs] }, "$expires"] },
      rateLimitHits: { $cond: [expired, 1, { $add: [{ $ifNull: ["$rateLimitHits", 0] }, 1] }] },
      session: { $literal: "{}" },
    } }];
    const increment = () => this.collection().findOneAndUpdate({ _id: id }, update, {
      upsert: true, returnDocument: "after",
    });
    let counter: Counter | null;
    try { counter = await increment(); }
    catch (error) {
      // Two first requests may race to insert the same counter.
      if (!(error instanceof Error) || !("code" in error) || error.code !== 11000) throw error;
      counter = await increment();
    }
    if (!counter) throw new Error("Rate limit store unavailable");
    return { totalHits: counter.rateLimitHits, resetTime: counter.expires };
  }

  async decrement(key: string) {
    await this.collection().updateOne({ _id: this.id(key), rateLimitHits: { $gt: 0 } }, { $inc: { rateLimitHits: -1 } });
  }

  async resetKey(key: string) { await this.collection().deleteOne({ _id: this.id(key) }); }
}

export function rateLimitStorage(scope: string): { store?: Store } {
  return isServerless ? { store: new MongoRateLimitStore(scope) } : {};
}
